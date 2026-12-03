import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const CLI = path.resolve(import.meta.dirname, "..", "bin", "hive.js");

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hive-cli-"));
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin, { recursive: true });

  const log = path.join(dir, "calls.log");
  const shim = (name) => {
    const file = path.join(bin, name);
    fs.writeFileSync(file, "#!/bin/sh\necho \"" + name + " $*\" >> " + JSON.stringify(log) + "\nexit 0\n");
    fs.chmodSync(file, 0o755);
    return file;
  };

  const env = {
    ...process.env,
    HIVE_TASKS_BIN: shim("hive-tasks"),
    HIVE_BIN: shim("hive-core"),
    MOC_BIN: shim("moc"),
    HIVE_RUN_BIN: shim("hive-run"),
  };

  spawnSync("git", ["init", "-q", "."], { cwd: dir });
  spawnSync("git", ["config", "user.email", "t@example.com"], { cwd: dir });
  spawnSync("git", ["config", "user.name", "T"], { cwd: dir });
  fs.writeFileSync(path.join(dir, "a.txt"), "a\n");
  spawnSync("git", ["add", "-A"], { cwd: dir });
  spawnSync("git", ["commit", "-qm", "base"], { cwd: dir });

  return { dir, env, log };
}

function hive(dir, env, args) {
  const result = spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: "utf8", env });
  return { status: result.status, stdout: result.stdout || "", stderr: result.stderr || "" };
}

test("init chains the three tools and writes role files", () => {
  const { dir, env, log } = fixture();
  const result = hive(dir, env, ["init"]);
  assert.equal(result.status, 0, result.stderr);

  const calls = fs.readFileSync(log, "utf8").trim().split("\n");
  assert.equal(calls.length, 3);
  // merge-on-commit goes last so its hook chains the consensus hook instead of
  // being overwritten by it.
  assert.match(calls[0], /^hive-core init/);
  assert.match(calls[1], /^hive-tasks init/);
  assert.match(calls[2], /^moc init/);

  assert.ok(fs.existsSync(path.join(dir, ".hive", "roles.yaml")));
  for (const role of ["queen", "coder", "tester"]) {
    assert.ok(fs.existsSync(path.join(dir, ".hive", "roles", role + ".md")), role);
  }
});

test("init keeps existing role files unless --force", () => {
  const { dir, env } = fixture();
  hive(dir, env, ["init"]);
  const roles = path.join(dir, ".hive", "roles.yaml");
  fs.writeFileSync(roles, "# mine\n");
  hive(dir, env, ["init"]);
  assert.equal(fs.readFileSync(roles, "utf8"), "# mine\n");
  hive(dir, env, ["init", "--force"]);
  assert.match(fs.readFileSync(roles, "utf8"), /Hive roles/);
});

test("subcommands route to the right core binary", () => {
  const { dir, env, log } = fixture();
  hive(dir, env, ["tasks", "add", "--title", "x"]);
  hive(dir, env, ["board"]);
  hive(dir, env, ["plan", "--goal", "g"]);
  hive(dir, env, ["commit", "-m", "m"]);
  hive(dir, env, ["stats", "--json"]);

  const calls = fs.readFileSync(log, "utf8").trim().split("\n");
  assert.equal(calls[0], "hive-tasks add --title x");
  assert.equal(calls[1], "hive-core board");
  assert.equal(calls[2], "hive-run plan --goal g");
  assert.equal(calls[3], "moc commit -m m");
  assert.equal(calls[4], "hive-tasks stats --json");
});

test("doctor reports the wiring", () => {
  const { dir, env } = fixture();
  hive(dir, env, ["init"]);
  const result = hive(dir, env, ["doctor"]);
  assert.match(result.stdout, /git repository/);
  assert.match(result.stdout, /roles\.yaml/);
});

test("an unknown command exits 2", () => {
  const { dir, env } = fixture();
  assert.equal(hive(dir, env, ["wibble"]).status, 2);
});
test("init installs a hive guard PreToolUse hook, once", () => {
  const { dir, env } = fixture();
  hive(dir, env, ["init"]);
  const file = path.join(dir, ".claude", "settings.json");
  const first = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(first.hooks.PreToolUse.length, 1);
  assert.equal(first.hooks.PreToolUse[0].matcher, "Write|Edit|MultiEdit");
  assert.equal(first.hooks.PreToolUse[0].hooks[0].command, "hive guard --from-stdin");

  hive(dir, env, ["init"]);
  const second = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(second.hooks.PreToolUse.length, 1);
});

test("the guard hook merges into settings an owner already wrote", () => {
  const { dir, env } = fixture();
  fs.mkdirSync(path.join(dir, ".claude"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".claude", "settings.json"), JSON.stringify({
    permissions: { allow: ["Bash(git status)"] },
    hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "echo bash" }] }] },
  }, null, 2) + "\n");

  hive(dir, env, ["init"]);
  const settings = JSON.parse(fs.readFileSync(path.join(dir, ".claude", "settings.json"), "utf8"));
  assert.deepEqual(settings.permissions.allow, ["Bash(git status)"]);
  assert.equal(settings.hooks.PreToolUse.length, 2);
  assert.equal(settings.hooks.PreToolUse[0].matcher, "Bash");
  assert.equal(settings.hooks.PreToolUse[1].matcher, "Write|Edit|MultiEdit");
});

test("doctor reports the guard hook, and warns without it", () => {
  const { dir, env } = fixture();
  const before = hive(dir, env, ["doctor"]);
  assert.match(before.stdout, /warn guard hook/);
  hive(dir, env, ["init"]);
  const after = hive(dir, env, ["doctor"]);
  assert.match(after.stdout, /ok   guard hook/);
});
