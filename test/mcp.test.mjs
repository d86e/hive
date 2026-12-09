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
      child.stdin.end();
      return new Promise((resolve) => child.on("close", (code) => resolve(code)));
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
      "intervene", "review", "anomalies_list", "anomalies_ack",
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

test("intervene routes task mutations through hive-tasks and review fails explicitly", () => {
  const dir = tempRepo();
  try {
    const log = path.join(dir, "calls.log");
    const tasks = shim(dir, "fake-tasks", "echo \"$*\" >> " + JSON.stringify(log) + "\nexit 0");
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

    const abort = hive(dir, ["intervene", "--action", "abort", "--card", "t1", "--reason", "stop"], env);
    assert.equal(abort.status, 2);
    assert.match(abort.stderr, /live worker session/);

    const review = hive(dir, ["review", "--card", "t1", "--verdict", "pass"], env);
    assert.equal(review.status, 2);
    assert.match(review.stderr, /arch review is not available/);
    assert.match(review.stderr, /events append/);

    const badFlag = hive(dir, ["intervene", "--action", "reopen", "--card", "t1", "--reason", "x", "--nope", "1"], env);
    assert.equal(badFlag.status, 0, "unknown flags currently fall through as values; see test note");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
