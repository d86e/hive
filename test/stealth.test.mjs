import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { COMMAND } from "../src/hooks.js";

const CLI = path.resolve(import.meta.dirname, "..", "bin", "hive.js");
const EXCLUDE_BEGIN = "# hive stealth begin";

function shims() {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), "hive-stealth-bin-"));
  const env = { ...process.env };
  for (const [name, variable] of [
    ["hive-tasks", "HIVE_TASKS_BIN"],
    ["hive-core", "HIVE_BIN"],
    ["moc", "MOC_BIN"],
    ["hive-run", "HIVE_RUN_BIN"],
  ]) {
    const file = path.join(bin, name);
    fs.writeFileSync(file, "#!/bin/sh\nexit 0\n");
    fs.chmodSync(file, 0o755);
    env[variable] = file;
  }
  return env;
}

function fixture({ tracked = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hive-stealth-"));
  spawnSync("git", ["init", "-q", "."], { cwd: dir });
  spawnSync("git", ["config", "user.email", "t@example.com"], { cwd: dir });
  spawnSync("git", ["config", "user.name", "T"], { cwd: dir });
  fs.writeFileSync(path.join(dir, "a.txt"), "a\n");
  if (tracked) {
    fs.mkdirSync(path.join(dir, ".claude"), { recursive: true });
    fs.writeFileSync(path.join(dir, "AGENTS.md"), "# owner agents\n\nkept exactly\n");
    fs.writeFileSync(path.join(dir, ".claude", "settings.json"), '{"permissions":{"allow":["Bash(git status)"]}}\n');
  }
  spawnSync("git", ["add", "-A"], { cwd: dir });
  spawnSync("git", ["commit", "-qm", "base"], { cwd: dir });
  return { dir, env: shims() };
}

function hive(dir, env, args) {
  const result = spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: "utf8", env });
  return { status: result.status, stdout: result.stdout || "", stderr: result.stderr || "" };
}

function git(dir, args) {
  return spawnSync("git", args, { cwd: dir, encoding: "utf8" });
}

function status(dir) {
  return git(dir, ["status", "--porcelain"]).stdout.trim();
}

function excludeText(dir) {
  return fs.readFileSync(path.join(dir, ".git", "info", "exclude"), "utf8");
}

test("stealth init installs locally and leaves git status clean", () => {
  const { dir, env } = fixture();
  const result = hive(dir, env, ["init", "--stealth"]);
  assert.equal(result.status, 0, result.stderr);

  // Full functionality: roles, contracts, the queen skill and the guard hook are local.
  assert.ok(fs.existsSync(path.join(dir, ".hive", "roles.yaml")));
  assert.ok(fs.existsSync(path.join(dir, ".hive", "roles", "queen.md")));
  assert.ok(fs.existsSync(path.join(dir, ".hive", "roles", "worker.md")));
  assert.ok(fs.existsSync(path.join(dir, ".hive", "skills", "hive-queen", "SKILL.md")));
  assert.ok(!fs.existsSync(path.join(dir, ".dsh")), "the skill stays inside .hive in stealth mode");
  assert.ok(!fs.existsSync(path.join(dir, ".claude", "settings.json")), "stealth never creates the tracked settings file");

  const local = JSON.parse(fs.readFileSync(path.join(dir, ".claude", "settings.local.json"), "utf8"));
  assert.equal(local.hooks.PreToolUse[0].hooks[0].command, COMMAND);
  assert.ok(fs.existsSync(path.join(dir, "AGENTS.md")));

  // .git/info/exclude lists exactly the local-only paths (not .gitignore).
  assert.ok(!fs.existsSync(path.join(dir, ".gitignore")), ".gitignore is not created or edited");
  const exclude = excludeText(dir);
  const lines = exclude.split("\n");
  assert.ok(lines.some((line) => line.startsWith(EXCLUDE_BEGIN)));
  for (const entry of [".hive/", ".claude/settings.local.json", "AGENTS.md"]) {
    assert.ok(lines.includes(entry), "exclude lists " + entry);
  }
  assert.doesNotMatch(result.stdout, /\.gitignore/);

  // New files are ignored: status is clean and check-ignore agrees.
  assert.equal(status(dir), "");
  for (const rel of [".hive/roles.yaml", ".claude/settings.local.json", "AGENTS.md"]) {
    assert.equal(git(dir, ["check-ignore", "-q", rel]).status, 0, rel + " is ignored");
  }

  // The output prints the excluded/skipped lists.
  assert.match(result.stdout, /excluded\s+\.hive\//);
  assert.match(result.stdout, /excluded\s+\.claude\/settings\.local\.json/);
});

test("stealth init never modifies tracked AGENTS.md or .claude/settings.json", () => {
  const { dir, env } = fixture({ tracked: true });
  const agents = path.join(dir, "AGENTS.md");
  const settings = path.join(dir, ".claude", "settings.json");
  const agentsBefore = fs.readFileSync(agents, "utf8");
  const settingsBefore = fs.readFileSync(settings, "utf8");

  const result = hive(dir, env, ["init", "--stealth"]);
  assert.equal(result.status, 0, result.stderr);

  assert.equal(fs.readFileSync(agents, "utf8"), agentsBefore, "tracked AGENTS.md is untouched");
  assert.equal(fs.readFileSync(settings, "utf8"), settingsBefore, "tracked .claude/settings.json is untouched");
  assert.match(result.stdout, /skipped\s+AGENTS\.md \(tracked\)/);
  assert.match(result.stdout, /skipped\s+\.claude\/settings\.json \(tracked\)/);

  // The hook still runs, from the untracked local settings file.
  const local = JSON.parse(fs.readFileSync(path.join(dir, ".claude", "settings.local.json"), "utf8"));
  assert.equal(local.hooks.PreToolUse[0].matcher, "Write|Edit|MultiEdit");

  // The exclude block does not mention tracked files, and the tree stays clean.
  const lines = excludeText(dir).split("\n");
  assert.ok(lines.includes(".hive/"));
  assert.ok(lines.includes(".claude/settings.local.json"));
  assert.ok(!lines.includes("AGENTS.md"));
  assert.equal(status(dir), "");
});

test("stealth init is idempotent and preserves user exclude lines", () => {
  const { dir, env } = fixture();
  const exclude = path.join(dir, ".git", "info", "exclude");
  fs.appendFileSync(exclude, "\nuser-local.log\n");

  const first = hive(dir, env, ["init", "--stealth"]);
  assert.equal(first.status, 0, first.stderr);
  assert.ok(excludeText(dir).includes("user-local.log"), "user exclude lines are preserved");
  const before = excludeText(dir);
  const agents = fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8");

  const second = hive(dir, env, ["init", "--stealth"]);
  assert.equal(second.status, 0, second.stderr);
  assert.equal(excludeText(dir), before, "the exclude block is rewritten in place, not duplicated");
  assert.equal(excludeText(dir).split(EXCLUDE_BEGIN).length - 1, 1);
  assert.equal(fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8"), agents);
  assert.equal(status(dir), "");
});

test("stealth init fails clearly outside a git repository", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hive-stealth-plain-"));
  const result = hive(dir, { ...process.env }, ["init", "--stealth"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /--stealth needs a git repository/);
  assert.ok(!fs.existsSync(path.join(dir, ".hive")), "nothing is written when --stealth cannot work");
  assert.ok(!fs.existsSync(path.join(dir, "AGENTS.md")));
});
