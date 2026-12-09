import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const CLI = path.resolve(import.meta.dirname, "..", "bin", "hive.js");
const CORE_ENV = ["HIVE_TASKS_BIN", "HIVE_BIN", "HIVE_RUN_BIN", "MOC_BIN", "HIVE_PANEL_BIN"];

function tempRepo() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "hive-mcp-"));
}

/** Write an executable shell script and return its path. */
function shim(dir, name, body) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, "#!/bin/sh\n" + body + "\n");
  fs.chmodSync(file, 0o755);
  return file;
}

function cleanEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  for (const key of CORE_ENV) if (!(key in extra)) delete env[key];
  return env;
}

function hive(dir, args, env) {
  const result = spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: "utf8", env });
  return { status: result.status, stdout: result.stdout || "", stderr: result.stderr || "" };
}

/**
 * Minimal MCP client: writes one JSON-RPC message per line and resolves replies
 * in arrival order. The test keeps one request in flight at a time, so arrival
 * order is the request order.
 */
function startClient(child) {
  const queue = [];
  const waiters = [];
  let buffer = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    for (;;) {
      const newline = buffer.indexOf("\n");
      if (newline === -1) break;
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line === "") continue;
      const message = JSON.parse(line);
      const waiter = waiters.shift();
      if (waiter) waiter(message);
      else queue.push(message);
    }
  });

  return {
    async request(message) {
      const reply = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("timed out waiting for " + message.method)), 5000);
        waiters.push((value) => {
          clearTimeout(timer);
          resolve(value);
        });
      });
      child.stdin.write(JSON.stringify(message) + "\n");
      return reply;
    },
    send(message) {
      child.stdin.write(JSON.stringify(message) + "\n");
    },
    close() {
      const exited = child.exitCode !== null || child.signalCode !== null;
      if (!exited) child.stdin.end();
      return new Promise((resolve) => {
        if (exited) {
          resolve(child.exitCode === null ? 0 : child.exitCode);
          return;
        }
        child.once("close", (code) => resolve(code === null ? 0 : code));
      });
    },
  };
}

function spawnMcp(dir, env) {
  const child = spawn(process.execPath, [CLI, "mcp"], {
    cwd: dir,
    env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  return { child, client: startClient(child) };
}

test("mcp serves initialize, tools/list and a read-only tools/call", async () => {
  const dir = tempRepo();
  try {
    const tasks = shim(dir, "fake-tasks", "printf '%s' '{\"total\":2,\"byState\":{\"pending\":2}}'");
    const board = shim(dir, "fake-board", "printf '%s' '[{\"id\":\"t1\",\"agent\":\"coder\",\"files\":[\"src/a.js\"]}]'");
    const env = cleanEnv({ HIVE_TASKS_BIN: tasks, HIVE_BIN: board });
    const { child, client } = spawnMcp(dir, env);

    const init = await client.request({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2024-11-05", clientInfo: { name: "test", version: "1" } },
    });
    assert.equal(init.jsonrpc, "2.0");
    assert.equal(init.id, 1);
    assert.equal(init.result.protocolVersion, "2024-11-05");
    assert.equal(init.result.serverInfo.name, "hive");
    assert.ok(init.result.capabilities.tools);

    // A notification must never produce a reply: the next line is the tools/list result.
    client.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    const list = await client.request({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    const names = list.result.tools.map((tool) => tool.name);
    for (const name of [
      "board", "status", "tasks_list", "tasks_show", "tasks_add", "tasks_edit",
      "tasks_split", "tasks_supersede", "tasks_reopen", "tasks_retry", "tasks_rm",
      "intervene", "intervene_abort", "intervene_guide", "review",
      "anomalies_list", "anomalies_ack",
      "supervise_status", "supervise_pause", "supervise_resume",
    ]) {
      assert.ok(names.includes(name), "tools/list is missing " + name);
    }
    for (const tool of list.result.tools) {
      assert.equal(tool.inputSchema.type, "object", tool.name + " has no object schema");
    }

    const boardCall = await client.request({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "board", arguments: {} },
    });
    assert.equal(boardCall.result.isError, false);
    assert.deepEqual(JSON.parse(boardCall.result.content[0].text), [
      { id: "t1", agent: "coder", files: ["src/a.js"] },
    ]);

    const statusCall = await client.request({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "status", arguments: {} },
    });
    assert.equal(statusCall.result.isError, false);
    const status = JSON.parse(statusCall.result.content[0].text);
    assert.equal(status.state, "idle");
    assert.equal(status.paused, false);
    assert.deepEqual(status.tasks.byState, { pending: 2 });

    const ping = await client.request({ jsonrpc: "2.0", id: 5, method: "ping" });
    assert.deepEqual(ping.result, {});

    assert.equal(await client.close(), 0, "the server must exit cleanly when stdin closes");
    void child;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("mcp rejects an unknown method and an unknown tool as JSON-RPC errors", async () => {
  const dir = tempRepo();
  try {
    const tasks = shim(dir, "fake-tasks", "printf '%s' '{\"total\":0,\"byState\":{}}'");
    const env = cleanEnv({ HIVE_TASKS_BIN: tasks });
    const { client } = spawnMcp(dir, env);

    await client.request({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    const unknownMethod = await client.request({ jsonrpc: "2.0", id: 2, method: "does/not/exist" });
    assert.equal(unknownMethod.id, 2);
    assert.equal(unknownMethod.result, undefined);
    assert.equal(unknownMethod.error.code, -32601);
    assert.match(unknownMethod.error.message, /method not found/);

    const unknownTool = await client.request({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "nope", arguments: {} },
    });
    assert.equal(unknownTool.result, undefined);
    assert.equal(unknownTool.error.code, -32602);
    assert.match(unknownTool.error.message, /unknown tool: nope/);

    assert.equal(await client.close(), 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("anomalies list and ack read and append .hive/anomalies.jsonl", () => {
  const dir = tempRepo();
  try {
    const tasks = shim(dir, "fake-tasks", "printf '%s' '{\"total\":0,\"byState\":{}}'");
    const env = cleanEnv({ HIVE_TASKS_BIN: tasks });
    const file = path.join(dir, ".hive", "anomalies.jsonl");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, [
      JSON.stringify({ id: "a1", kind: "stalled", repo: dir, task: "t1", detail: "no heartbeat", at: "2026-12-01T00:00:00Z", delivered: false }),
      JSON.stringify({ id: "a2", kind: "review", repo: dir, task: "t2", detail: "missing arch_review", at: "2026-12-01T00:01:00Z", delivered: false }),
      "",
    ].join("\n"));

    const listed = hive(dir, ["anomalies", "list", "--json"], env);
    assert.equal(listed.status, 0, listed.stderr);
    const payload = JSON.parse(listed.stdout);
    assert.equal(payload.total, 2);
    assert.equal(payload.pending, 2);
    assert.deepEqual(payload.items.map((item) => item.id).sort(), ["a1", "a2"]);

    const acked = hive(dir, ["anomalies", "ack", "--ids", "a1"], env);
    assert.equal(acked.status, 0, acked.stderr);
    assert.deepEqual(JSON.parse(acked.stdout).acked, ["a1"]);

    const all = JSON.parse(hive(dir, ["anomalies", "list", "--json", "--all"], env).stdout);
    assert.equal(all.total, 2);
    assert.equal(all.pending, 1);
    const a1 = all.items.find((item) => item.id === "a1");
    assert.equal(a1.delivered, true);
    assert.equal(fs.readFileSync(file, "utf8").trim().split("\n").length, 3, "ack must append, not rewrite");

    const pending = JSON.parse(hive(dir, ["anomalies", "list", "--json"], env).stdout);
    assert.deepEqual(pending.items.map((item) => item.id), ["a2"]);

    const missing = hive(dir, ["anomalies", "ack"], env);
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /--ids/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("supervise pause and resume use the .hive/supervise/paused.json marker", () => {
  const dir = tempRepo();
  try {
    const tasks = shim(dir, "fake-tasks", "printf '%s' '{\"total\":1,\"byState\":{\"pending\":1}}'");
    const env = cleanEnv({ HIVE_TASKS_BIN: tasks });
    const marker = path.join(dir, ".hive", "supervise", "paused.json");

    const idle = hive(dir, ["supervise", "status"], env);
    assert.equal(idle.status, 0, idle.stderr);
    assert.equal(JSON.parse(idle.stdout).state, "idle");
    assert.equal(fs.existsSync(marker), false);

    const pause = hive(dir, ["supervise", "pause", "--reason", "maintenance"], env);
    assert.equal(pause.status, 0, pause.stderr);
    assert.equal(JSON.parse(pause.stdout).paused, true);
    assert.equal(JSON.parse(fs.readFileSync(marker, "utf8")).reason, "maintenance");

    const paused = hive(dir, ["supervise", "status"], env);
    const pausedBody = JSON.parse(paused.stdout);
    assert.equal(pausedBody.state, "paused");
    assert.equal(pausedBody.paused, true);
    assert.equal(pausedBody.pause.reason, "maintenance");
    assert.deepEqual(pausedBody.tasks.byState, { pending: 1 });

    const resume = hive(dir, ["supervise", "resume"], env);
    assert.equal(resume.status, 0, resume.stderr);
    assert.equal(fs.existsSync(marker), false);
    assert.equal(JSON.parse(hive(dir, ["supervise", "status"], env).stdout).state, "idle");

    const unknown = hive(dir, ["supervise", "bogus"], env);
    assert.equal(unknown.status, 2);
    assert.match(unknown.stderr, /unknown supervise action/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * A fake hive-tasks that answers show for every id except "missing", fails reopen
 * for "broken", and records every invocation so argv can be asserted exactly.
 */
function taskShim(dir, log) {
  return shim(dir, "fake-tasks", [
    "echo \"$*\" >> " + JSON.stringify(log),
    "case \"$1\" in",
    "  show)",
    "    if [ \"$2\" = \"missing\" ]; then echo \"task not found: $2\" >&2; exit 1; fi",
    "    echo \"{\\\"id\\\":\\\"$2\\\"}\"",
    "    exit 0",
    "    ;;",
    "  reopen)",
    "    if [ \"$2\" = \"broken\" ]; then echo \"cannot reopen $2\" >&2; exit 1; fi",
    "    exit 0",
    "    ;;",
    "esac",
    "exit 0",
  ].join("\n"));
}

test("intervene routes task mutations through hive-tasks", () => {
  const dir = tempRepo();
  try {
    const log = path.join(dir, "calls.log");
    const tasks = taskShim(dir, log);
    const env = cleanEnv({ HIVE_TASKS_BIN: tasks });

    const reopened = hive(dir, ["intervene", "--action", "reopen", "--card", "t1", "--reason", "add guidance"], env);
    assert.equal(reopened.status, 0, reopened.stderr);
    assert.match(fs.readFileSync(log, "utf8"), /^reopen t1 --reason add guidance --json$/m);

    const retried = hive(dir, ["intervene", "retry", "--card", "t2", "--reason", "flaky"], env);
    assert.equal(retried.status, 0, retried.stderr);
    assert.match(fs.readFileSync(log, "utf8"), /^retry t2 --json$/m);

    const paused = hive(dir, ["intervene", "--action", "pause", "--reason", "environment down"], env);
    assert.equal(paused.status, 0, paused.stderr);
    assert.equal(fs.existsSync(path.join(dir, ".hive", "supervise", "paused.json")), true);
    const resumed = hive(dir, ["intervene", "--action", "resume"], env);
    assert.equal(resumed.status, 0, resumed.stderr);

    const split = hive(dir, [
      "intervene", "--action", "split", "--card", "t3", "--reason", "scope mixed",
      "--cards", JSON.stringify([{ title: "api", acceptance: "true" }, { title: "ui", acceptance: "true" }]),
    ], env);
    assert.equal(split.status, 0, split.stderr);
    assert.match(fs.readFileSync(log, "utf8"), /^split t3 --into /m);

    const noReason = hive(dir, ["intervene", "--action", "reopen", "--card", "t1"], env);
    assert.equal(noReason.status, 2);
    assert.match(noReason.stderr, /needs --reason/);

    const badFlag = hive(dir, ["intervene", "--action", "reopen", "--card", "t1", "--reason", "x", "--nope", "1"], env);
    assert.equal(badFlag.status, 2);
    assert.match(badFlag.stderr, /unknown option: --nope/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("review appends one arch_review event and validates verdict and findings", () => {
  const dir = tempRepo();
  try {
    const log = path.join(dir, "calls.log");
    const tasks = taskShim(dir, log);
    const env = cleanEnv({ HIVE_TASKS_BIN: tasks, HIVE_AGENT: "reviewer-1" });
    const events = path.join(dir, ".hive", "events.jsonl");

    const passed = hive(dir, ["review", "--task", "t1", "--verdict", "pass", "--summary", "looks good"], env);
    assert.equal(passed.status, 0, passed.stderr);
    assert.deepEqual(JSON.parse(passed.stdout), { task: "t1", verdict: "pass" });
    const lines = fs.readFileSync(events, "utf8").trim().split("\n");
    assert.equal(lines.length, 1, "review appends exactly one line");
    const event = JSON.parse(lines[0]);
    assert.equal(event.kind, "arch_review");
    assert.equal(event.task, "t1");
    assert.equal(event.verdict, "pass");
    assert.deepEqual(event.findings, []);
    assert.equal(event.summary, "looks good");
    assert.equal(event.actor, "reviewer-1");
    assert.match(event.ts, /^\d{4}-\d{2}-\d{2}T/);
    assert.match(fs.readFileSync(log, "utf8"), /^show t1 --json$/m, "review verifies the task through show");

    const noFindings = hive(dir, ["review", "--task", "t1", "--verdict", "fail"], env);
    assert.equal(noFindings.status, 2);
    assert.match(noFindings.stderr, /needs at least one finding/);

    const failed = hive(dir, ["review", "--task", "t1", "--verdict", "fail", "--findings", "no test;deep import"], env);
    assert.equal(failed.status, 0, failed.stderr);
    assert.deepEqual(JSON.parse(failed.stdout), { task: "t1", verdict: "fail" });
    const failedEvent = JSON.parse(fs.readFileSync(events, "utf8").trim().split("\n")[1]);
    assert.deepEqual(failedEvent.findings, ["no test", "deep import"]);
    assert.equal(failedEvent.summary, "");
    assert.equal(failedEvent.actor, "reviewer-1");

    const blankFindings = hive(dir, ["review", "--task", "t1", "--verdict", "fail", "--findings", " ; "], env);
    assert.equal(blankFindings.status, 2);
    assert.match(blankFindings.stderr, /needs at least one finding/);

    const jsonFindings = hive(dir, ["review", "--task", "t1", "--verdict", "fail", "--findings", '["json finding"]'], env);
    assert.equal(jsonFindings.status, 0, jsonFindings.stderr);
    const jsonEvent = JSON.parse(fs.readFileSync(events, "utf8").trim().split("\n")[2]);
    assert.deepEqual(jsonEvent.findings, ["json finding"]);

    const rejected = hive(dir, ["review", "--task", "t1", "--verdict", "reject"], env);
    assert.equal(rejected.status, 2);
    assert.match(rejected.stderr, /must be pass or fail/);

    const noVerdict = hive(dir, ["review", "--task", "t1"], env);
    assert.equal(noVerdict.status, 2);
    assert.match(noVerdict.stderr, /needs --verdict/);

    const noTask = hive(dir, ["review", "--verdict", "pass"], env);
    assert.equal(noTask.status, 2);
    assert.match(noTask.stderr, /needs --task/);

    const notFound = hive(dir, ["review", "--task", "missing", "--verdict", "pass"], env);
    assert.equal(notFound.status, 2);
    assert.match(notFound.stderr, /review task not found: missing/);
    assert.equal(fs.readFileSync(events, "utf8").trim().split("\n").length, 3, "a rejected review must not append a line");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("intervene guide reopens the task and abort only appends the event", () => {
  const dir = tempRepo();
  try {
    const log = path.join(dir, "calls.log");
    const tasks = taskShim(dir, log);
    const env = cleanEnv({ HIVE_TASKS_BIN: tasks, HIVE_AGENT: "queen-x" });
    const events = path.join(dir, ".hive", "events.jsonl");

    const guide = hive(dir, ["intervene", "--action", "guide", "--task", "t1", "--reason", "use the config module"], env);
    assert.equal(guide.status, 0, guide.stderr);
    assert.equal(JSON.parse(guide.stdout).reopened, true);
    const guideEvent = JSON.parse(fs.readFileSync(events, "utf8").trim().split("\n")[0]);
    assert.equal(guideEvent.kind, "queen_intervention");
    assert.equal(guideEvent.action, "guide");
    assert.equal(guideEvent.task, "t1");
    assert.equal(guideEvent.reason, "use the config module");
    assert.equal(guideEvent.actor, "queen-x");
    assert.match(guideEvent.ts, /^\d{4}-\d{2}-\d{2}T/);
    assert.match(fs.readFileSync(log, "utf8"), /^reopen t1 --reason use the config module --json$/m,
      "guide must reopen so the reason reaches the next worker prompt");

    const abort = hive(dir, ["intervene", "--action", "abort", "--card", "t2", "--reason", "worker wedged"], env);
    assert.equal(abort.status, 0, abort.stderr);
    assert.match(JSON.parse(abort.stdout).note, /live host worker session/);
    const abortEvent = JSON.parse(fs.readFileSync(events, "utf8").trim().split("\n")[1]);
    assert.equal(abortEvent.action, "abort");
    assert.equal(abortEvent.task, "t2");
    assert.equal(abortEvent.reason, "worker wedged");
    assert.doesNotMatch(fs.readFileSync(log, "utf8"), /^abort /m, "abort must not call hive-tasks");

    const guideNoReason = hive(dir, ["intervene", "--action", "guide", "--task", "t1"], env);
    assert.equal(guideNoReason.status, 2);
    assert.match(guideNoReason.stderr, /needs --reason/);

    const abortNoReason = hive(dir, ["intervene", "--action", "abort", "--card", "t1"], env);
    assert.equal(abortNoReason.status, 2);
    assert.match(abortNoReason.stderr, /needs --reason/);

    const broken = hive(dir, ["intervene", "--action", "guide", "--task", "broken", "--reason", "retry"], env);
    assert.notEqual(broken.status, 0);
    assert.equal(JSON.parse(broken.stdout).reopened, false);
    assert.match(broken.stderr, /cannot reopen broken/);
    assert.equal(fs.readFileSync(events, "utf8").trim().split("\n").length, 3,
      "the decision is audited even when reopen fails");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("mcp tools/call review and intervene_abort succeed", async () => {
  const dir = tempRepo();
  let child = null;
  try {
    const log = path.join(dir, "calls.log");
    const tasks = taskShim(dir, log);
    const env = cleanEnv({ HIVE_TASKS_BIN: tasks, HIVE_AGENT: "mcp-agent" });
    const spawned = spawnMcp(dir, env);
    child = spawned.child;
    const client = spawned.client;
    const events = path.join(dir, ".hive", "events.jsonl");

    await client.request({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    const list = await client.request({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    const names = list.result.tools.map((tool) => tool.name);
    for (const name of ["review", "intervene_abort", "intervene_guide"]) {
      assert.ok(names.includes(name), "tools/list is missing " + name);
    }

    const reviewed = await client.request({
      jsonrpc: "2.0", id: 3, method: "tools/call",
      params: { name: "review", arguments: { task: "t1", verdict: "pass", summary: "fine", findings: [] } },
    });
    assert.equal(reviewed.result.isError, false, reviewed.result.content[0].text);
    assert.deepEqual(JSON.parse(reviewed.result.content[0].text), { task: "t1", verdict: "pass" });

    const noFindings = await client.request({
      jsonrpc: "2.0", id: 4, method: "tools/call",
      params: { name: "review", arguments: { task: "t1", verdict: "fail" } },
    });
    assert.equal(noFindings.result.isError, true);
    assert.match(noFindings.result.content[0].text, /needs at least one finding/);

    const notFound = await client.request({
      jsonrpc: "2.0", id: 5, method: "tools/call",
      params: { name: "review", arguments: { task: "missing", verdict: "pass" } },
    });
    assert.equal(notFound.result.isError, true);
    assert.match(notFound.result.content[0].text, /review task not found: missing/);

    const aborted = await client.request({
      jsonrpc: "2.0", id: 6, method: "tools/call",
      params: { name: "intervene_abort", arguments: { task: "t2", reason: "stuck" } },
    });
    assert.equal(aborted.result.isError, false, aborted.result.content[0].text);
    assert.equal(JSON.parse(aborted.result.content[0].text).action, "abort");

    const abortNoReason = await client.request({
      jsonrpc: "2.0", id: 7, method: "tools/call",
      params: { name: "intervene_abort", arguments: { task: "t2" } },
    });
    assert.equal(abortNoReason.result.isError, true);
    assert.match(abortNoReason.result.content[0].text, /needs --reason/);

    const guided = await client.request({
      jsonrpc: "2.0", id: 8, method: "tools/call",
      params: { name: "intervene_guide", arguments: { task: "t3", reason: "please use config" } },
    });
    assert.equal(guided.result.isError, false, guided.result.content[0].text);
    assert.match(fs.readFileSync(log, "utf8"), /^reopen t3 --reason please use config --json$/m);

    const written = fs.readFileSync(events, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    assert.deepEqual(written.map((entry) => entry.kind), ["arch_review", "queen_intervention", "queen_intervention"]);
    assert.equal(written[0].actor, "mcp-agent");
    assert.equal(written[1].action, "abort");
    assert.equal(await client.close(), 0);
  } finally {
    // Kill a leaked child so a failed assertion cannot hang the test runner.
    if (child !== null && child.exitCode === null && child.signalCode === null) child.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
