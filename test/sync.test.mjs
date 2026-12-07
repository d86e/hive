import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const CLI = path.resolve(import.meta.dirname, "..", "bin", "hive.js");

function tmp(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function git(cwd, args, options = {}) {
  return spawnSync("git", args, { cwd, encoding: "utf8", input: options.input });
}

function okGit(cwd, args, options = {}) {
  const result = git(cwd, args, options);
  assert.equal(result.status, 0, "git " + args.join(" ") + ": " + result.stderr);
  return result.stdout.trim();
}

function baseRepo() {
  const dir = tmp("hive-sync-repo-");
  okGit(dir, ["init", "-q", "."]);
  okGit(dir, ["config", "user.email", "t@example.com"]);
  okGit(dir, ["config", "user.name", "T"]);
  fs.writeFileSync(path.join(dir, "a.txt"), "a\n");
  okGit(dir, ["add", "-A"]);
  okGit(dir, ["commit", "-qm", "base"]);
  return dir;
}

function bareRemote() {
  const dir = tmp("hive-sync-remote-");
  okGit(dir, ["init", "-q", "--bare", "."]);
  return dir;
}

function hive(dir, args) {
  const result = spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout || "", stderr: result.stderr || "" };
}

function seedRef(repo, ref, value) {
  const blob = okGit(repo, ["hash-object", "-w", "--stdin"], { input: JSON.stringify(value) + "\n" });
  okGit(repo, ["update-ref", ref, blob]);
  return blob;
}

function seedTasks(repo, tasks) {
  const lines = tasks.map((task, index) => {
    const blob = okGit(repo, ["hash-object", "-w", "--stdin"], { input: JSON.stringify(task) + "\n" });
    return "100644 blob " + blob + "\ttask-" + index + ".json";
  });
  okGit(repo, ["update-ref", "refs/hive/v1/tasks", okGit(repo, ["mktree"], { input: lines.join("\n") + "\n" })]);
}

function lease(agent, overrides = {}) {
  const now = Date.now();
  return {
    v: 1,
    agent,
    instance: agent,
    task: "",
    key: "src/a.ts",
    startedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 10 * 60 * 1000).toISOString(),
    ...overrides,
  };
}

test("sync init writes a valid config and validates its inputs", () => {
  const remote = bareRemote();
  const hub = baseRepo();

  const result = hive(hub, ["sync", "init", "--role", "hub", "--remote", remote, "--name", "m1"]);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(hub, ".hive", "sync.json"), "utf8")), {
    v: 1,
    role: "hub",
    remote,
    name: "m1",
  });

  assert.equal(hive(hub, ["sync", "init", "--role", "queen", "--remote", remote]).status, 2);
  assert.equal(hive(hub, ["sync", "init", "--role", "hub"]).status, 2);
  assert.equal(hive(hub, ["sync", "init", "--role", "hub", "--remote", remote, "--name", "bad/name"]).status, 2);

  const missingRemote = path.join(tmp("hive-sync-missing-"), "nope.git");
  const unreachable = hive(hub, ["sync", "init", "--role", "hub", "--remote", missingRemote]);
  assert.equal(unreachable.status, 1);
  assert.match(unreachable.stderr, /cannot reach remote/);

  const plain = tmp("hive-sync-plain-");
  const outside = hive(plain, ["sync", "init", "--role", "hub", "--remote", remote]);
  assert.equal(outside.status, 1);
  assert.match(outside.stderr, /not inside a git repository/);

  assert.equal(hive(hub, ["sync", "once"]).status, 0);
  assert.equal(hive(plain, ["sync", "once"]).status, 1);
  assert.equal(hive(plain, ["nodes", "list"]).status, 1);
});

test("sync init refuses a node name that is already active on the remote", () => {
  const remote = bareRemote();
  const seeder = baseRepo();
  seedRef(seeder, "refs/hive/v1/lease/src%2Fa.ts/__key__", lease("m2", { task: "t1" }));
  okGit(seeder, ["push", "-q", remote, "refs/hive/v1/lease/src%2Fa.ts/__key__:refs/hive/v1/lease/src%2Fa.ts/__key__"]);

  const worker = baseRepo();
  const duplicate = hive(worker, ["sync", "init", "--role", "worker", "--remote", remote, "--name", "m2"]);
  assert.equal(duplicate.status, 2);
  assert.match(duplicate.stderr, /already active/);

  const fresh = hive(worker, ["sync", "init", "--role", "worker", "--remote", remote, "--name", "m3"]);
  assert.equal(fresh.status, 0, fresh.stderr);
});

test("sync once pushes local refs and a worker adopts the hub's task definitions", () => {
  const remote = bareRemote();
  const hub = baseRepo();
  assert.equal(hive(hub, ["sync", "init", "--role", "hub", "--remote", remote, "--name", "m1"]).status, 0);
  seedTasks(hub, [{ id: "t1", state: "pending", role: "coder", owner: "", title: "x" }]);
  seedRef(hub, "refs/hive/v1/mode", { v: 1, mode: "free" });
  seedRef(hub, "refs/hive/v1/lease/src%2Fa.ts/__key__", lease("m1", { task: "t1" }));

  const pushed = hive(hub, ["sync", "once"]);
  assert.equal(pushed.status, 0, pushed.stderr);
  assert.match(pushed.stdout, /fetched:/);
  assert.match(pushed.stdout, /pushed:.*refs\/hive\/v1\/tasks/);
  assert.match(pushed.stdout, /pushed:.*refs\/hive\/v1\/mode/);
  assert.match(pushed.stdout, /skipped:/);
  const remoteRefs = okGit(remote, ["for-each-ref", "--format=%(refname)"]);
  for (const ref of ["refs/hive/v1/tasks", "refs/hive/v1/mode", "refs/hive/v1/lease/src%2Fa.ts/__key__"]) {
    assert.ok(remoteRefs.includes(ref), "remote has " + ref);
  }
  assert.equal(okGit(remote, ["rev-parse", "refs/hive/v1/tasks"]), okGit(hub, ["rev-parse", "refs/hive/v1/tasks"]));

  const worker = baseRepo();
  assert.equal(hive(worker, ["sync", "init", "--role", "worker", "--remote", remote, "--name", "m2"]).status, 0);
  seedRef(worker, "refs/hive/v1/lease/src%2Fb.ts/__key__", lease("m2", { task: "t2", key: "src/b.ts" }));
  const workerOnce = hive(worker, ["sync", "once"]);
  assert.equal(workerOnce.status, 0, workerOnce.stderr);
  assert.equal(okGit(worker, ["rev-parse", "refs/hive/v1/tasks"]), okGit(hub, ["rev-parse", "refs/hive/v1/tasks"]));
  assert.equal(okGit(worker, ["rev-parse", "refs/hive/v1/mode"]), okGit(hub, ["rev-parse", "refs/hive/v1/mode"]));
  assert.match(workerOnce.stdout, /pushed:.*refs\/hive\/v1\/lease\/src%2Fb\.ts/);
  assert.doesNotMatch(workerOnce.stdout, /pushed:.*refs\/hive\/v1\/tasks/);

  const followUp = hive(hub, ["sync", "once"]);
  assert.equal(followUp.status, 0, followUp.stderr);
  const nodes = JSON.parse(hive(hub, ["nodes", "list", "--json"]).stdout);
  const byName = new Map(nodes.map((node) => [node.name, node]));
  assert.equal(byName.get("m1").online, true);
  assert.equal(byName.get("m2").online, true);
  assert.equal(byName.get("m2").currentTask, "t2");
  assert.ok(byName.get("m2").lastActivity);
});

test("nodes list derives online, current task and running tasks from leases and board", () => {
  const repo = baseRepo();
  const now = Date.now();
  seedRef(repo, "refs/hive/v1/lease/live/__key__", lease("m2", { task: "t1", startedAt: new Date(now - 5000).toISOString() }));
  seedRef(repo, "refs/hive/v1/lease/stale/__key__", lease("m3", { task: "t3", expiresAt: new Date(now - 60000).toISOString() }));
  seedRef(repo, "refs/hive/v1/board/m4/__key__", {
    v: 1,
    agent: "m4",
    task: "t4",
    state: "working",
    updatedAt: new Date(now - 1000).toISOString(),
  });
  seedTasks(repo, [{ id: "t1", state: "claimed", role: "coder", owner: "m2", title: "x" }]);

  const listed = hive(repo, ["nodes", "list", "--json"]);
  assert.equal(listed.status, 0, listed.stderr);
  const byName = new Map(JSON.parse(listed.stdout).map((node) => [node.name, node]));
  assert.equal(byName.get("m2").online, true);
  assert.equal(byName.get("m2").currentTask, "t1");
  assert.equal(byName.get("m2").role, "coder");
  assert.equal(byName.get("m2").runningTasks, 1);
  assert.equal(byName.get("m3").online, false);
  assert.equal(byName.get("m4").online, false, "a board entry without a lease is not online");
  assert.equal(byName.get("m4").currentTask, "t4");
  assert.ok(byName.get("m4").lastActivity);

  const text = hive(repo, ["nodes", "list"]);
  assert.match(text.stdout, /NAME\s+ROLE\s+ONLINE\s+CURRENT TASK\s+LAST ACTIVITY\s+RUNNING/);
  assert.match(text.stdout, /m2\s+coder\s+yes\s+t1/);
});

test("a worker push rejected by the remote exits 2 with a re-read hint", () => {
  const remote = bareRemote();
  const worker = baseRepo();
  assert.equal(hive(worker, ["sync", "init", "--role", "worker", "--remote", remote, "--name", "m2"]).status, 0);
  seedRef(worker, "refs/hive/v1/lease/src%2Fa.ts/__key__", lease("m2", { task: "t1" }));
  fs.writeFileSync(path.join(remote, "hooks", "pre-receive"), "#!/bin/sh\necho no-writes >&2\nexit 1\n");
  fs.chmodSync(path.join(remote, "hooks", "pre-receive"), 0o755);

  const result = hive(worker, ["sync", "once"]);
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /push rejected/);
  assert.match(result.stderr, /re-read it with hive sync once/);
});

test("sync reports a missing config and an unreachable remote", () => {
  const repo = baseRepo();
  const noConfig = hive(repo, ["sync", "once"]);
  assert.equal(noConfig.status, 1);
  assert.match(noConfig.stderr, /hive sync init/);

  const remote = bareRemote();
  assert.equal(hive(repo, ["sync", "init", "--role", "hub", "--remote", remote, "--name", "m1"]).status, 0);
  fs.rmSync(remote, { recursive: true, force: true });
  const unreachable = hive(repo, ["sync", "once"]);
  assert.equal(unreachable.status, 1);
  assert.match(unreachable.stderr, /cannot reach remote/);
});

test("sync loop syncs in the foreground", async () => {
  const remote = bareRemote();
  const hub = baseRepo();
  assert.equal(hive(hub, ["sync", "init", "--role", "hub", "--remote", remote, "--name", "m1"]).status, 0);
  seedRef(hub, "refs/hive/v1/lease/src%2Fa.ts/__key__", lease("m1", { task: "t1" }));

  const child = spawn(process.execPath, [CLI, "sync", "loop", "--interval", "1"], { cwd: hub, encoding: "utf8" });
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += chunk;
  });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("sync loop produced no output: " + output)), 10000);
      const poll = () => {
        if (output.includes("fetched:") && output.includes("pushed:")) {
          clearTimeout(timer);
          resolve();
          return;
        }
        setTimeout(poll, 50);
      };
      poll();
    });
  } finally {
    child.kill("SIGKILL");
  }
  assert.match(output, /sync loop: role=hub name=m1/);
  assert.match(output, /no daemon/);
  assert.match(output, /fetched:/);
});
