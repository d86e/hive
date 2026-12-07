import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const CLI = path.resolve(import.meta.dirname, "..", "bin", "hive.js");

function tmp(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function git(dir, args) {
  const result = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  assert.equal(result.status, 0, "git " + args.join(" ") + ": " + result.stderr);
  return result.stdout.trim();
}

function repo() {
  const dir = tmp("hive-watch-repo-");
  git(dir, ["init", "-q", "."]);
  git(dir, ["config", "user.email", "t@example.com"]);
  git(dir, ["config", "user.name", "T"]);
  fs.writeFileSync(path.join(dir, "a.txt"), "a\n");
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-qm", "base"]);
  return dir;
}

function hive(dir, args) {
  const result = spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout || "", stderr: result.stderr || "" };
}

function watchFile(dir) {
  return path.join(dir, ".hive", "watch.json");
}

function readWatch(dir) {
  return JSON.parse(fs.readFileSync(watchFile(dir), "utf8"));
}

test("watch add/list/rm round trip", () => {
  const root = repo();
  const target = repo();

  const empty = hive(root, ["watch", "list", "--json"]);
  assert.equal(empty.status, 0, empty.stderr);
  assert.deepEqual(JSON.parse(empty.stdout), { watches: [] });

  const added = hive(root, ["watch", "add", "--name", "api", "--repo", target, "--ref", "main",
    "--paths", "docs/a.md,src", "--create-tasks"]);
  assert.equal(added.status, 0, added.stderr);
  assert.match(added.stdout, /added watch "api"/);
  assert.deepEqual(readWatch(root), {
    watches: [{ name: "api", repo: target, ref: "main", paths: ["docs/a.md", "src"], createTasks: true }],
  });

  const listed = hive(root, ["watch", "list"]);
  assert.equal(listed.status, 0, listed.stderr);
  assert.match(listed.stdout, /^NAME\s+TARGET\s+REF\s+PATHS\s+CREATE TASKS/m);
  assert.match(listed.stdout, /api/);
  assert.match(listed.stdout, /docs\/a\.md, src/);
  assert.match(listed.stdout, /yes$/m);

  const json = hive(root, ["watch", "list", "--json"]);
  assert.deepEqual(JSON.parse(json.stdout), readWatch(root));

  const removed = hive(root, ["watch", "rm", "--name", "api"]);
  assert.equal(removed.status, 0, removed.stderr);
  assert.match(removed.stdout, /removed watch "api"/);
  assert.deepEqual(readWatch(root), { watches: [] });

  const missing = hive(root, ["watch", "rm", "--name", "api"]);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /not found/);
});

test("watch add validates the target repo, paths and duplicate names", () => {
  const root = repo();
  const target = repo();
  const plain = tmp("hive-watch-plain-");

  const notRepo = hive(root, ["watch", "add", "--name", "x", "--repo", plain, "--ref", "main", "--paths", "a"]);
  assert.equal(notRepo.status, 2);
  assert.match(notRepo.stderr, /not a git repository/);

  const notDir = hive(root, ["watch", "add", "--name", "x", "--repo", path.join(plain, "missing"), "--ref", "main", "--paths", "a"]);
  assert.equal(notDir.status, 2);
  assert.match(notDir.stderr, /not a directory/);

  const noPaths = hive(root, ["watch", "add", "--name", "x", "--repo", target, "--ref", "main", "--paths", " , "]);
  assert.equal(noPaths.status, 2);
  assert.match(noPaths.stderr, /at least one path/);

  assert.equal(hive(root, ["watch", "add", "--name", "x", "--repo", target, "--ref", "main"]).status, 2);
  assert.equal(hive(root, ["watch", "add", "--name", "x", "--repo", target]).status, 2);
  assert.equal(hive(root, ["watch", "add", "--repo", target, "--ref", "main", "--paths", "a"]).status, 2);

  const ok = hive(root, ["watch", "add", "--name", "api", "--repo", target, "--ref", "main", "--paths", "a"]);
  assert.equal(ok.status, 0, ok.stderr);
  const duplicate = hive(root, ["watch", "add", "--name", "api", "--repo", target, "--ref", "main", "--paths", "b"]);
  assert.equal(duplicate.status, 2);
  assert.match(duplicate.stderr, /already exists/);
  assert.deepEqual(readWatch(root).watches[0].paths, ["a"]);

  const forced = hive(root, ["watch", "add", "--name", "api", "--repo", target, "--ref", "dev",
    "--paths", "b,c", "--force", "--create-tasks"]);
  assert.equal(forced.status, 0, forced.stderr);
  assert.match(forced.stdout, /updated watch "api"/);
  assert.equal(readWatch(root).watches.length, 1);
  assert.deepEqual(readWatch(root).watches[0], {
    name: "api",
    repo: target,
    ref: "dev",
    paths: ["b", "c"],
    createTasks: true,
  });
});

test("watch commands require the local repository to be git", () => {
  const plain = tmp("hive-watch-nogit-");
  const target = repo();

  const listed = hive(plain, ["watch", "list"]);
  assert.equal(listed.status, 1);
  assert.match(listed.stderr, /not inside a git repository/);

  const added = hive(plain, ["watch", "add", "--name", "x", "--repo", target, "--ref", "main", "--paths", "a"]);
  assert.equal(added.status, 1);
  assert.match(added.stderr, /not inside a git repository/);

  const removed = hive(plain, ["watch", "rm", "--name", "x"]);
  assert.equal(removed.status, 1);
  assert.match(removed.stderr, /not inside a git repository/);
});

test("watch add preserves unknown fields in watch.json", () => {
  const root = repo();
  const target = repo();
  fs.mkdirSync(path.join(root, ".hive"), { recursive: true });
  fs.writeFileSync(watchFile(root), JSON.stringify({
    v: 1,
    owner: "ops",
    watches: [{
      name: "api",
      repo: target,
      ref: "main",
      paths: ["a"],
      createTasks: false,
      labels: ["contract"],
      note: "keep me",
    }],
  }, null, 2) + "\n");

  const forced = hive(root, ["watch", "add", "--name", "api", "--repo", target, "--ref", "main",
    "--paths", "b", "--create-tasks", "--force"]);
  assert.equal(forced.status, 0, forced.stderr);

  const data = readWatch(root);
  assert.equal(data.v, 1);
  assert.equal(data.owner, "ops");
  assert.equal(data.watches.length, 1);
  assert.deepEqual(data.watches[0].labels, ["contract"]);
  assert.equal(data.watches[0].note, "keep me");
  assert.deepEqual(data.watches[0].paths, ["b"]);
  assert.equal(data.watches[0].createTasks, true);

  const json = hive(root, ["watch", "list", "--json"]);
  assert.deepEqual(JSON.parse(json.stdout), data);

  const bad = hive(root, ["watch", "list"]);
  assert.equal(bad.status, 0, bad.stderr);
  assert.match(bad.stdout, /api/);
});
