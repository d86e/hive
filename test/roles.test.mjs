import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const CLI = path.resolve(import.meta.dirname, "..", "bin", "hive.js");

function repoFixture({ hive = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hive-roles-"));
  spawnSync("git", ["init", "-q", "."], { cwd: dir });
  spawnSync("git", ["config", "user.email", "t@example.com"], { cwd: dir });
  spawnSync("git", ["config", "user.name", "T"], { cwd: dir });
  fs.writeFileSync(path.join(dir, "a.txt"), "a\n");
  spawnSync("git", ["add", "-A"], { cwd: dir });
  spawnSync("git", ["commit", "-qm", "base"], { cwd: dir });
  if (hive) fs.mkdirSync(path.join(dir, ".hive"), { recursive: true });
  return dir;
}

function hive(dir, args) {
  const result = spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout || "", stderr: result.stderr || "" };
}

function seedRoles(dir, text) {
  fs.writeFileSync(path.join(dir, ".hive", "roles.yaml"), text);
}

function rolesText(dir) {
  return fs.readFileSync(path.join(dir, ".hive", "roles.yaml"), "utf8");
}

function roleMd(dir, name) {
  return path.join(dir, ".hive", "roles", name + ".md");
}

test("roles add writes a yaml entry and a contract", () => {
  const dir = repoFixture();
  const result = hive(dir, ["roles", "add", "reviewer", "--model", "deepseek-flash"]);
  assert.equal(result.status, 0, result.stderr);

  const text = rolesText(dir);
  assert.match(text, /^# Hive roles:/m);
  assert.match(text, /^reviewer:$/m);
  assert.match(text, /^  adapter: dsh$/m);
  assert.match(text, /^  model: deepseek-flash$/m);
  assert.match(text, /^  prompt: \.hive\/roles\/reviewer\.md$/m);

  assert.ok(fs.existsSync(roleMd(dir, "reviewer")));
  const contract = fs.readFileSync(roleMd(dir, "reviewer"), "utf8");
  assert.match(contract, /^# Reviewer$/m);
  assert.match(contract, /## Contract/);
  assert.match(result.stdout, /added role reviewer/);

  const rows = JSON.parse(hive(dir, ["roles", "list", "--json"]).stdout);
  assert.deepEqual(rows, [{
    name: "reviewer",
    adapter: "dsh",
    model: "deepseek-flash",
    prompt: ".hive/roles/reviewer.md",
    promptExists: true,
    builtin: false,
  }]);
});

test("roles list reports name, adapter, model, prompt existence and built-in status", () => {
  const dir = repoFixture();
  fs.mkdirSync(path.join(dir, ".hive", "roles"), { recursive: true });
  fs.writeFileSync(roleMd(dir, "queen"), "# Queen\n");
  seedRoles(dir, [
    "queen:",
    "  prompt: .hive/roles/queen.md",
    "ghost:",
    "  adapter: claude",
    "  model: deepseek-pro",
    "  prompt: .hive/roles/ghost.md",
    "bare:",
    "",
  ].join("\n"));

  const json = hive(dir, ["roles", "list", "--json"]);
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout), [
    { name: "queen", adapter: null, model: null, prompt: ".hive/roles/queen.md", promptExists: true, builtin: true },
    { name: "ghost", adapter: "claude", model: "deepseek-pro", prompt: ".hive/roles/ghost.md", promptExists: false, builtin: false },
    { name: "bare", adapter: null, model: null, prompt: null, promptExists: false, builtin: false },
  ]);

  const text = hive(dir, ["roles", "list"]);
  assert.equal(text.status, 0);
  assert.match(text.stdout, /BUILTIN/);
  const lines = text.stdout.split("\n");
  assert.match(lines.find((line) => line.startsWith("queen")), /yes$/);
  assert.match(lines.find((line) => line.startsWith("ghost")), / -$/);
  assert.match(text.stdout, /\(missing\)/);
});

test("roles rm refuses the built-in roles", () => {
  const dir = repoFixture();
  seedRoles(dir, [
    "queen:",
    "  prompt: .hive/roles/queen.md",
    "reviewer:",
    "  prompt: .hive/roles/reviewer.md",
    "",
  ].join("\n"));
  const before = rolesText(dir);

  for (const name of ["queen", "coder", "tester", "worker"]) {
    const result = hive(dir, ["roles", "rm", name]);
    assert.equal(result.status, 2, name);
    assert.match(result.stderr, /内置角色不可删除/);
    assert.match(result.stderr, /可新增或改名/);
  }
  assert.equal(rolesText(dir), before);
  assert.equal(hive(dir, ["roles", "rm", "reviewer"]).status, 0);
});

test("roles add refuses an existing role without --force", () => {
  const dir = repoFixture();
  assert.equal(hive(dir, ["roles", "add", "reviewer"]).status, 0);
  const before = rolesText(dir);
  fs.writeFileSync(roleMd(dir, "reviewer"), "# custom contract\n");

  const again = hive(dir, ["roles", "add", "reviewer", "--model", "other"]);
  assert.equal(again.status, 2);
  assert.match(again.stderr, /already exists/);
  assert.equal(rolesText(dir), before);
  assert.equal(fs.readFileSync(roleMd(dir, "reviewer"), "utf8"), "# custom contract\n");
});

test("roles add --force updates the role and rewrites the contract", () => {
  const dir = repoFixture();
  assert.equal(hive(dir, ["roles", "add", "reviewer", "--model", "a"]).status, 0);
  fs.writeFileSync(roleMd(dir, "reviewer"), "# custom\n");

  const result = hive(dir, ["roles", "add", "reviewer", "--force", "--model", "b", "--adapter", "claude"]);
  assert.equal(result.status, 0, result.stderr);
  const text = rolesText(dir);
  assert.match(text, /^  adapter: claude$/m);
  assert.match(text, /^  model: b$/m);
  assert.doesNotMatch(text, /model: a/);
  assert.match(fs.readFileSync(roleMd(dir, "reviewer"), "utf8"), /^# Reviewer$/m);
});

test("roles add --force is byte-idempotent", () => {
  const dir = repoFixture();
  assert.equal(hive(dir, ["roles", "add", "reviewer", "--model", "m"]).status, 0);
  const beforeYaml = rolesText(dir);
  const beforeMd = fs.readFileSync(roleMd(dir, "reviewer"), "utf8");

  const again = hive(dir, ["roles", "add", "reviewer", "--force", "--model", "m"]);
  assert.equal(again.status, 0, again.stderr);
  assert.equal(rolesText(dir), beforeYaml);
  assert.equal(fs.readFileSync(roleMd(dir, "reviewer"), "utf8"), beforeMd);
});

test("roles add preserves comments, indentation and quotes", () => {
  const dir = repoFixture();
  seedRoles(dir, [
    "# Hive roles: keep this comment.",
    "queen:",
    '  prompt: ".hive/roles/queen.md"   # the planner contract',
    "  model: 'deepseek-pro'",
    "",
    "coder:",
    "    adapter: claude",
    "    prompt: .hive/roles/coder.md",
    "",
  ].join("\n"));

  const added = hive(dir, ["roles", "add", "reviewer"]);
  assert.equal(added.status, 0, added.stderr);
  const afterAdd = rolesText(dir);
  assert.match(afterAdd, /^# Hive roles: keep this comment\.$/m);
  assert.match(afterAdd, /^  prompt: "\.hive\/roles\/queen\.md"   # the planner contract$/m);
  assert.match(afterAdd, /^  model: 'deepseek-pro'$/m);
  assert.match(afterAdd, /^reviewer:$/m);

  const forced = hive(dir, ["roles", "add", "queen", "--force", "--model", "flash"]);
  assert.equal(forced.status, 0, forced.stderr);
  const afterForce = rolesText(dir);
  assert.match(afterForce, /^  model: flash$/m);
  assert.doesNotMatch(afterForce, /deepseek-pro/);
  assert.match(afterForce, /^  prompt: "\.hive\/roles\/queen\.md"   # the planner contract$/m);
  assert.match(afterForce, /^    adapter: claude$/m);
  assert.match(afterForce, /^    prompt: \.hive\/roles\/coder\.md$/m);
});

test("roles list and add handle inline flow maps", () => {
  const dir = repoFixture();
  seedRoles(dir, "queen: { model: deepseek-pro, prompt: .hive/roles/queen.md }\n");

  const listed = hive(dir, ["roles", "list", "--json"]);
  assert.equal(listed.status, 0, listed.stderr);
  assert.deepEqual(JSON.parse(listed.stdout), [{
    name: "queen",
    adapter: null,
    model: "deepseek-pro",
    prompt: ".hive/roles/queen.md",
    promptExists: false,
    builtin: true,
  }]);

  const added = hive(dir, ["roles", "add", "queen", "--force", "--adapter", "claude"]);
  assert.equal(added.status, 0, added.stderr);
  assert.equal(rolesText(dir).trim(), "queen: { model: deepseek-pro, prompt: .hive/roles/queen.md, adapter: claude }");
});

test("roles add rejects invalid names and arguments", () => {
  const dir = repoFixture();
  for (const name of ["Queen", "a", "x_y", "1abc", "x".repeat(33), "a b"]) {
    const result = hive(dir, ["roles", "add", name]);
    assert.equal(result.status, 2, name);
    assert.match(result.stderr, /invalid role name/, name);
  }
  assert.equal(hive(dir, ["roles", "add"]).status, 2);
  assert.equal(hive(dir, ["roles", "add", "okname", "--model"]).status, 2);
  assert.equal(hive(dir, ["roles", "add", "okname", "--wibble"]).status, 2);
  assert.equal(hive(dir, ["roles", "add", "okname", "extra"]).status, 2);
  assert.equal(hive(dir, ["roles", "add", "okname", "--adapter", ""]).status, 2);
  assert.equal(hive(dir, ["roles", "add", "okname", "--description"]).status, 2);
  assert.equal(hive(dir, ["roles", "add", "okname", "--description", "--force"]).status, 2);
  assert.ok(!fs.existsSync(path.join(dir, ".hive", "roles.yaml")));
});

test("roles add keeps a custom prompt path and list flags a missing contract", () => {
  const dir = repoFixture();
  const added = hive(dir, ["roles", "add", "reviewer", "--prompt", "docs/reviewer.md"]);
  assert.equal(added.status, 0, added.stderr);
  assert.match(rolesText(dir), /^  prompt: docs\/reviewer\.md$/m);
  assert.ok(fs.existsSync(roleMd(dir, "reviewer")));

  const rows = JSON.parse(hive(dir, ["roles", "list", "--json"]).stdout);
  assert.deepEqual(rows, [{
    name: "reviewer",
    adapter: "dsh",
    model: null,
    prompt: "docs/reviewer.md",
    promptExists: false,
    builtin: false,
  }]);
});

test("roles add quotes values that need it and reads them back", () => {
  const dir = repoFixture();
  assert.equal(hive(dir, ["roles", "add", "spaced", "--prompt", "docs/a b.md"]).status, 0);
  assert.match(rolesText(dir), /^  prompt: "docs\/a b\.md"$/m);

  assert.equal(hive(dir, ["roles", "add", "numeric", "--model", "123"]).status, 0);
  assert.match(rolesText(dir), /^  model: "123"$/m);

  const rows = JSON.parse(hive(dir, ["roles", "list", "--json"]).stdout);
  assert.deepEqual(rows, [
    { name: "spaced", adapter: "dsh", model: null, prompt: "docs/a b.md", promptExists: false, builtin: false },
    { name: "numeric", adapter: "dsh", model: "123", prompt: ".hive/roles/numeric.md", promptExists: true, builtin: false },
  ]);
});

test("roles add --description writes it into the contract", () => {
  const dir = repoFixture();
  const result = hive(dir, ["roles", "add", "reviewer", "--description", "  Reviews changes\nfor scope.  "]);
  assert.equal(result.status, 0, result.stderr);

  const contract = fs.readFileSync(roleMd(dir, "reviewer"), "utf8");
  assert.match(contract, /^## Contract\n\nReviews changes for scope\.\n$/m);
  assert.doesNotMatch(contract, /Describe what this role owns/);

  const dashed = hive(dir, ["roles", "add", "dashed", "--description", "- keep it small"]);
  assert.equal(dashed.status, 0, dashed.stderr);
  assert.match(fs.readFileSync(roleMd(dir, "dashed"), "utf8"), /^- keep it small$/m);

  const rows = JSON.parse(hive(dir, ["roles", "list", "--json"]).stdout);
  assert.equal(Object.hasOwn(rows[0], "description"), false);
});

test("roles add rejects a description over 2000 characters", () => {
  const dir = repoFixture();
  const tooLong = hive(dir, ["roles", "add", "reviewer", "--description", "x".repeat(2001)]);
  assert.equal(tooLong.status, 2);
  assert.match(tooLong.stderr, /description is too long/);
  assert.match(tooLong.stderr, /2000/);
  assert.ok(!fs.existsSync(roleMd(dir, "reviewer")));
  assert.ok(!fs.existsSync(path.join(dir, ".hive", "roles.yaml")));

  const boundary = "-".repeat(2000);
  const atLimit = hive(dir, ["roles", "add", "reviewer", "--description", boundary]);
  assert.equal(atLimit.status, 0, atLimit.stderr);
  assert.ok(fs.readFileSync(roleMd(dir, "reviewer"), "utf8").includes(boundary));
});

test("roles add --force --description rewrites the contract description", () => {
  const dir = repoFixture();
  assert.equal(hive(dir, ["roles", "add", "reviewer", "--description", "old words"]).status, 0);

  const forced = hive(dir, ["roles", "add", "reviewer", "--force", "--description", "new words"]);
  assert.equal(forced.status, 0, forced.stderr);
  const contract = fs.readFileSync(roleMd(dir, "reviewer"), "utf8");
  assert.match(contract, /^new words$/m);
  assert.doesNotMatch(contract, /old words/);
});

test("roles rm removes the entry, keeps the contract and hints", () => {
  const dir = repoFixture();
  seedRoles(dir, "# keep me\nqueen:\n  prompt: .hive/roles/queen.md\nreviewer:\n  model: m\n  prompt: .hive/roles/reviewer.md\n");
  fs.mkdirSync(path.join(dir, ".hive", "roles"), { recursive: true });
  fs.writeFileSync(roleMd(dir, "reviewer"), "# Reviewer custom\n");

  const removed = hive(dir, ["roles", "rm", "reviewer"]);
  assert.equal(removed.status, 0, removed.stderr);
  assert.match(removed.stdout, /removed role reviewer/);
  assert.match(removed.stdout, /kept \.hive\/roles\/reviewer\.md/);
  const text = rolesText(dir);
  assert.doesNotMatch(text, /reviewer/);
  assert.match(text, /^# keep me$/m);
  assert.match(text, /^queen:$/m);
  assert.equal(fs.readFileSync(roleMd(dir, "reviewer"), "utf8"), "# Reviewer custom\n");

  assert.equal(hive(dir, ["roles", "add", "prober"]).status, 0);
  fs.writeFileSync(roleMd(dir, "prober"), "custom\n");
  const quiet = hive(dir, ["roles", "rm", "prober", "--keep-file"]);
  assert.equal(quiet.status, 0);
  assert.match(quiet.stdout, /removed role prober/);
  assert.doesNotMatch(quiet.stdout, /kept/);
  assert.equal(fs.readFileSync(roleMd(dir, "prober"), "utf8"), "custom\n");
});

test("roles rm errors on an unknown role", () => {
  const dir = repoFixture();
  seedRoles(dir, "queen:\n  prompt: .hive/roles/queen.md\n");
  const result = hive(dir, ["roles", "rm", "ghost"]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /not found/);
  assert.equal(rolesText(dir), "queen:\n  prompt: .hive/roles/queen.md\n");
});

test("roles rm of the last role keeps comments", () => {
  const dir = repoFixture();
  seedRoles(dir, "# Hive roles: header\n\nreviewer:\n  adapter: dsh\n  prompt: .hive/roles/reviewer.md\n");
  const result = hive(dir, ["roles", "rm", "reviewer"]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(rolesText(dir), "# Hive roles: header\n");
  assert.doesNotMatch(result.stdout, /kept/);
});

test("roles list handles an empty .hive", () => {
  const dir = repoFixture();
  const listed = hive(dir, ["roles", "list"]);
  assert.equal(listed.status, 0);
  assert.match(listed.stdout, /no roles/);
  const json = hive(dir, ["roles", "list", "--json"]);
  assert.deepEqual(JSON.parse(json.stdout), []);
});

test("roles fails clearly outside git and without .hive", () => {
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), "hive-roles-plain-"));
  for (const args of [["roles", "list"], ["roles", "add", "reviewer"], ["roles", "rm", "reviewer"]]) {
    const result = hive(plain, args);
    assert.equal(result.status, 1, args.join(" "));
    assert.match(result.stderr, /not inside a git repository/);
    assert.match(result.stderr, /hive init/);
  }

  const noHive = repoFixture({ hive: false });
  for (const args of [["roles", "list"], ["roles", "add", "reviewer"], ["roles", "rm", "reviewer"]]) {
    const result = hive(noHive, args);
    assert.equal(result.status, 1, args.join(" "));
    assert.match(result.stderr, /\.hive/);
    assert.match(result.stderr, /hive init/);
  }
});

test("roles without a subcommand exits 2 and help exits 0", () => {
  const dir = repoFixture();
  const bare = hive(dir, ["roles"]);
  assert.equal(bare.status, 2);
  assert.match(bare.stderr, /USAGE/);
  const help = hive(dir, ["roles", "--help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /roles add <name>/);
});
