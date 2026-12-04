import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

/**
 * Cross-repository end-to-end acceptance for Hive.
 *
 * These tests are deliberately black-box: real git, the real CLI binaries, real
 * hooks, throwaway repositories. Nothing is stubbed. Every scenario owns its own
 * temporary repository and is deleted when it finishes.
 *
 * Binary resolution mirrors the contract in SPEC.md section 5: an explicit
 * override, the repository's node_modules, the umbrella's own installed
 * dependencies, then PATH. The override names are specific to this suite so they
 * cannot collide with the router's own HIVE_* variables.
 *
 * The umbrella router resolves its cores from node_modules/<pkg> first, so each
 * throwaway repository gets a local "install" made of symlinks to the real
 * checkouts plus node_modules/.bin wrappers, the same layout npm produces. The
 * installed hooks resolve their CLI from that .bin directory, so no test reaches
 * for the network. The binaries that run are the real ones, not shims.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SIBLINGS = path.resolve(HERE, "..", ".."); // /path/to/Codes, when repos sit side by side
const ROUTER_BIN = path.resolve(HERE, "..", "bin", "hive.js");

function onPath(command) {
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, command);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function locateCli(envName, fallback, commands) {
  if (process.env[envName]) return path.resolve(process.env[envName]);
  if (fs.existsSync(fallback)) return fallback;
  for (const command of commands) {
    const hit = onPath(command);
    if (hit) return hit;
  }
  return fallback;
}

const CLIS = {
  router: locateCli("HIVE_E2E_HIVE_BIN", ROUTER_BIN, ["hive"]),
  consensus: locateCli("HIVE_E2E_CONSENSUS_BIN", path.join(SIBLINGS, "hive-consensus", "bin", "hive.js"), ["hive-consensus"]),
  tasks: locateCli("HIVE_E2E_TASKS_BIN", path.join(SIBLINGS, "hive-tasks", "bin", "hive-tasks.js"), ["hive-tasks"]),
  moc: locateCli("HIVE_E2E_MOC_BIN", path.join(SIBLINGS, "merge-on-commit", "bin", "moc.js"), ["moc", "merge-on-commit"]),
};

/** CLIs that are not resolvable here; the suite skips instead of failing. */
const MISSING_CLIS = Object.entries(CLIS)
  .filter(([, bin]) => !fs.existsSync(bin))
  .map(([name]) => name);
const SKIP_REASON = MISSING_CLIS.length === 0
  ? false
  : "missing sibling CLI(s) " + MISSING_CLIS.join(", ")
    + "; clone hive-consensus/hive-tasks/merge-on-commit next to this repo, put them on PATH, "
    + "or set HIVE_E2E_CONSENSUS_BIN / HIVE_E2E_TASKS_BIN / HIVE_E2E_MOC_BIN";

/** Register a scenario; skip the whole suite with the prerequisite list when a CLI is missing. */
function scenario(name, options, fn) {
  if (typeof options === "function") {
    fn = options;
    options = {};
  }
  return test(name, SKIP_REASON === false ? options : { ...options, skip: SKIP_REASON }, fn);
}

/** The package root behind a bin file, or null when the path is not a checkout. */
function packageRoot(bin) {
  try {
    const real = fs.realpathSync(bin);
    if (!/\.(?:c?js|mjs)$/.test(real)) return null;
    const root = path.dirname(path.dirname(real));
    return fs.existsSync(path.join(root, "package.json")) ? root : null;
  } catch {
    return null;
  }
}

// The core binaries are spawned directly, so they need to be executable. Some
// checkouts have a non-executable bin file; the suite always invokes CLIs through
// node, which is why the local install uses node_modules and the router resolves
// them there.
const CORE_PACKAGES = [
  ["hive-consensus", CLIS.consensus, ["hive-consensus", "hive"]],
  ["hive-tasks", CLIS.tasks, ["hive-tasks"]],
  ["merge-on-commit", CLIS.moc, ["moc"]],
];

// Variables the router itself reads. They must not leak in from the caller's
// shell, otherwise a test could route to a binary it did not intend to test.
const SCRUBBED_ENV = [
  "HIVE_AGENT", "HIVE_BIN", "HIVE_TASKS_BIN", "HIVE_RUN_BIN", "MOC_BIN", "HIVE_PANEL_BIN",
  "HIVE_DISABLE", "MOC_DISABLE", "GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE",
];

function baseEnv(extra = {}) {
  const env = { ...process.env };
  for (const key of SCRUBBED_ENV) delete env[key];
  // Hermetic git: no user/system config, so a global core.hooksPath or
  // init.defaultBranch cannot decide the outcome of a test.
  env.GIT_CONFIG_GLOBAL = os.devNull;
  env.GIT_CONFIG_NOSYSTEM = "1";
  env.GIT_TERMINAL_PROMPT = "0";
  return { ...env, ...extra };
}

function git(dir, args, { allowFail = false, env = {}, input } = {}) {
  const result = spawnSync("git", args, { cwd: dir, encoding: "utf8", env: baseEnv(env), input });
  if (!allowFail && result.status !== 0) {
    assert.fail("git " + args.join(" ") + " failed\n" + render({ status: result.status, stdout: result.stdout || "", stderr: result.stderr || "" }));
  }
  return { status: result.status, stdout: result.stdout || "", stderr: result.stderr || "" };
}

function cli(bin, dir, args, { env = {}, input } = {}) {
  const result = spawnSync(process.execPath, [bin, ...args], { cwd: dir, encoding: "utf8", env: baseEnv(env), input });
  return {
    bin,
    args,
    status: result.status,
    signal: result.signal,
    stdout: result.stdout || "",
    stderr: result.stderr || "",
    error: result.error ? String(result.error.message || result.error) : null,
  };
}

const hive = (dir, args, options) => cli(CLIS.router, dir, args, options);
const moc = (dir, args, options) => cli(CLIS.moc, dir, args, options);

function render(result) {
  const lines = [
    "command: " + path.basename(result.bin || "git") + " " + (result.args || []).join(" "),
    "exit: " + result.status + (result.signal ? " (signal " + result.signal + ")" : ""),
    result.error ? "spawn error: " + result.error : null,
    "--- stdout ---",
    (result.stdout || "").trimEnd(),
    "--- stderr ---",
    (result.stderr || "").trimEnd(),
  ];
  return lines.filter(Boolean).join("\n");
}

function refsDump(dir) {
  const refs = git(dir, ["for-each-ref", "--format=%(refname) %(objectname:short)", "refs/hive"], { allowFail: true });
  const lines = refs.stdout.trim();
  return lines || "(no refs/hive/*)";
}

function expectExit(result, expected, label, dir) {
  if (result.status !== expected) {
    assert.fail(
      label + ": expected exit " + expected + ", got " + result.status + "\n" +
      render(result) + (dir ? "\n--- refs/hive ---\n" + refsDump(dir) : ""),
    );
  }
}

function parseJson(result, label, dir) {
  try {
    return JSON.parse(result.stdout);
  } catch {
    assert.fail(label + ": stdout is not valid JSON\n" + render(result) + (dir ? "\n--- refs/hive ---\n" + refsDump(dir) : ""));
  }
}

function refExists(dir, ref) {
  return git(dir, ["rev-parse", "--verify", "--quiet", ref], { allowFail: true }).status === 0;
}

function refJson(dir, ref, label) {
  const result = git(dir, ["cat-file", "-p", ref], { allowFail: true });
  if (result.status !== 0) {
    assert.fail((label || ref) + ": ref is missing\n" + render(result) + "\n--- refs/hive ---\n" + refsDump(dir));
  }
  return JSON.parse(result.stdout);
}

function taskBlob(dir, id) {
  return refJson(dir, "refs/hive/v1/tasks:" + id, "task " + id);
}

function leaseJson(dir, rawPath) {
  return refJson(dir, "refs/hive/v1/lease/" + rawPath + "/__key__", "lease " + rawPath);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A throwaway repository with one commit and a local "install" of the three cores. */
function makeRepo(t, label) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hive-e2e-" + label + "-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const init = git(dir, ["init", "-q", "-b", "main"], { allowFail: true });
  assert.equal(init.status, 0, "git init failed in " + dir + "\n" + render(init));
  git(dir, ["config", "user.email", "e2e@hive.test"]);
  git(dir, ["config", "user.name", "Hive E2E"]);
  fs.writeFileSync(path.join(dir, ".gitignore"), "node_modules/\n");
  fs.writeFileSync(path.join(dir, "base.txt"), "base\n");
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-qm", "base"]);

  const nodeModules = path.join(dir, "node_modules");
  const binDir = path.join(nodeModules, ".bin");
  fs.mkdirSync(binDir, { recursive: true });
  for (const [name, bin, commands] of CORE_PACKAGES) {
    const root = packageRoot(bin);
    if (!root) continue; // PATH fallback: the router resolves the bare command instead
    const target = path.join(nodeModules, name);
    if (!fs.existsSync(target)) fs.symlinkSync(root, target, "dir");
    // npm links every bin entry into node_modules/.bin; the installed hooks look
    // there before PATH, which keeps this suite offline and on the real CLIs.
    for (const command of commands) {
      const wrapper = path.join(binDir, command);
      if (fs.existsSync(wrapper)) continue;
      fs.writeFileSync(wrapper, "#!/bin/sh\nexec " + JSON.stringify(process.execPath) + " " + JSON.stringify(bin) + ' "$@"\n');
      fs.chmodSync(wrapper, 0o755);
    }
  }

  return dir;
}

function addCard(dir, args, env = {}) {
  // hive-tasks 1.8 requires an acceptance command unless the card is a draft;
  // the happy-path fixtures use a trivially true command.
  const acceptance = args.includes("--acceptance") || args.includes("--draft") ? [] : ["--acceptance", "true"];
  const result = hive(dir, ["tasks", "add", ...args, ...acceptance, "--json"], { env });
  expectExit(result, 0, "tasks add " + args.join(" "), dir);
  return parseJson(result, "tasks add", dir);
}

function claimCard(dir, id, agent, extra = []) {
  const result = hive(dir, ["tasks", "claim", id, "--agent", agent, ...extra, "--json"], { env: { HIVE_AGENT: agent } });
  expectExit(result, 0, "tasks claim " + id, dir);
  return parseJson(result, "tasks claim " + id, dir);
}

function doneCard(dir, id, agent, extra = []) {
  const result = hive(dir, ["tasks", "done", id, "--agent", agent, ...extra, "--json"], { env: { HIVE_AGENT: agent } });
  expectExit(result, 0, "tasks done " + id, dir);
  return parseJson(result, "tasks done " + id, dir);
}

// ---------------------------------------------------------------------------
// 1. Overlapping announcements: both agents succeed and the second sees an overlap.
// ---------------------------------------------------------------------------
scenario("scenario 1: two agents announce one path, both succeed and the second sees the overlap", (t) => {
  const dir = makeRepo(t, "announce");
  const announcementRef = "refs/hive/v1/lease/src/a.ts/__key__";

  const a = hive(dir, ["claim", "src/a.ts", "--task", "refactor auth", "--json"], { env: { HIVE_AGENT: "agent-A" } });
  expectExit(a, 0, "A claim", dir);
  assert.match(a.stdout, /"granted": true/, "A claim should be granted\n" + render(a));
  assert.ok(refExists(dir, announcementRef), "announcement ref missing after A claim\nrefs: " + refsDump(dir));
  assert.equal(leaseJson(dir, "src/a.ts").agent, "agent-A");
  assert.ok(refExists(dir, "refs/hive/v1/board/agent-A/__key__"), "board ref missing after A claim\nrefs: " + refsDump(dir));

  const b = hive(dir, ["claim", "src/a.ts", "--task", "polish", "--json"], { env: { HIVE_AGENT: "agent-B" } });
  expectExit(b, 0, "B claim on an announced path", dir);
  const overlap = parseJson(b, "B claim", dir);
  assert.equal(overlap.granted, true, "an announcement never refuses another agent");
  assert.equal(overlap.overlaps.length, 1, "B must see A's announcement as an overlap\n" + render(b));
  assert.equal(overlap.overlaps[0].agent, "agent-A");
  assert.match(b.stderr, /also announced by agent-A/, "B should report the overlapping announcer\n" + render(b));
  assert.equal(leaseJson(dir, "src/a.ts").agent, "agent-B", "the latest announcement is on the ref");

  const guardB = hive(dir, ["guard", "src/a.ts", "--json"], { env: { HIVE_AGENT: "agent-C" } });
  expectExit(guardB, 0, "guard on an announced path", dir);
  assert.match(guardB.stderr, /also being written by agent-B/, "guard should report the overlap\n" + render(guardB));
  assert.equal(parseJson(guardB, "C guard", dir).overlaps[0].agent, "agent-B");

  const commit = (() => {
    fs.writeFileSync(path.join(dir, "a.txt"), "committed by agent-D\n");
    git(dir, ["add", "a.txt"]);
    return git(dir, ["commit", "-m", "D commits while A announced src/a.ts"], { allowFail: true, env: { HIVE_AGENT: "agent-D" } });
  })();
  assert.equal(commit.status, 0, "a commit is never refused by an announcement\n" + render(commit));
});

// ---------------------------------------------------------------------------
// 2. TTL: an announcement stops being reported as an overlap once it expires.
// ---------------------------------------------------------------------------
scenario("scenario 2: an expired --ttl 1s announcement stops overlapping, and the next claim still succeeds", async (t) => {
  const dir = makeRepo(t, "ttl");

  const a = hive(dir, ["claim", "src/a.ts", "--ttl", "1s", "--json"], { env: { HIVE_AGENT: "agent-A" } });
  expectExit(a, 0, "A claim --ttl 1s", dir);
  assert.match(a.stdout, /"granted": true/, "A claim should be announced\n" + render(a));

  const first = leaseJson(dir, "src/a.ts");
  assert.equal(first.agent, "agent-A");
  const lifetime = Date.parse(first.expiresAt) - Date.parse(first.startedAt);
  assert.equal(lifetime, 1000, "announcement lifetime should be 1s, got " + lifetime + "ms");

  await sleep(1400);

  const b = hive(dir, ["claim", "src/a.ts", "--json"], { env: { HIVE_AGENT: "agent-B" } });
  expectExit(b, 0, "B claim after expiry", dir);
  const after = parseJson(b, "B claim after expiry", dir);
  assert.equal(after.granted, true, "a claim after expiry still succeeds");
  assert.deepEqual(after.overlaps, [], "the expired announcement must not be reported as an overlap");
  assert.match(b.stdout, /"agent": "agent-B"/, "B should announce the path\n" + render(b));
  assert.equal(leaseJson(dir, "src/a.ts").agent, "agent-B", "the announcement ref must now describe B");

  const announcements = git(dir, ["for-each-ref", "--format=%(refname)", "refs/hive/v1/lease"]).stdout.trim().split("\n").filter(Boolean);
  assert.deepEqual(announcements, ["refs/hive/v1/lease/src/a.ts/__key__"], "one announcement per key: the newer one replaces, it never duplicates");
});

// ---------------------------------------------------------------------------
// 3. Freeze: advisory dispatch pause; fix-tagged cards still get through.
// ---------------------------------------------------------------------------
scenario("scenario 3: freeze pauses card dispatch, lets fix-tagged cards through, and free resumes", (t) => {
  const dir = makeRepo(t, "freeze");
  const modeRef = "refs/hive/v1/mode";

  const freeze = hive(dir, ["mode", "freeze", "--reason", "e2e red build"]);
  expectExit(freeze, 0, "mode freeze", dir);
  assert.match(freeze.stdout, /mode: freeze/, "mode freeze should report freeze\n" + render(freeze));
  assert.equal(refJson(dir, modeRef).mode, "freeze");

  const blocked = addCard(dir, ["--title", "blocked card", "--role", "coder"]);
  const refused = hive(dir, ["tasks", "claim", blocked.id, "--agent", "agent-A", "--json"], { env: { HIVE_AGENT: "agent-A" } });
  expectExit(refused, 2, "claim during freeze", dir);
  assert.match(refused.stderr, /freeze/, "claim during freeze should say why\n" + render(refused));
  assert.equal(taskBlob(dir, blocked.id).state, "pending", "a refused claim must leave the card pending");

  const hotfix = addCard(dir, ["--title", "hotfix card", "--role", "coder", "--tag", "fix"]);
  const hotfixClaim = hive(dir, ["tasks", "claim", hotfix.id, "--agent", "agent-A", "--json"], { env: { HIVE_AGENT: "agent-A" } });
  expectExit(hotfixClaim, 0, "claim fix-tagged card during freeze", dir);
  assert.equal(parseJson(hotfixClaim, "hotfix claim", dir).state, "claimed");
  assert.equal(taskBlob(dir, hotfix.id).state, "claimed");

  const free = hive(dir, ["mode", "free"]);
  expectExit(free, 0, "mode free", dir);
  assert.equal(refJson(dir, modeRef).mode, "free");

  const resumed = hive(dir, ["tasks", "claim", blocked.id, "--agent", "agent-A", "--json"], { env: { HIVE_AGENT: "agent-A" } });
  expectExit(resumed, 0, "claim after mode free", dir);
  assert.equal(parseJson(resumed, "claim after free", dir).state, "claimed");
  assert.equal(taskBlob(dir, blocked.id).state, "claimed");
});

// ---------------------------------------------------------------------------
// 4. Board visibility: a claim publishes the agent and the files it holds.
// ---------------------------------------------------------------------------
scenario("scenario 4: board --json shows the agent and files after a claim", (t) => {
  const dir = makeRepo(t, "board");

  const claim = hive(dir, ["claim", "src/a.ts", "--task", "refactor auth"], { env: { HIVE_AGENT: "agent-A" } });
  expectExit(claim, 0, "consensus claim", dir);

  const board = hive(dir, ["board", "--json"]);
  expectExit(board, 0, "board --json", dir);
  const rows = parseJson(board, "board --json", dir);
  const rowA = rows.find((row) => row.agent === "agent-A");
  assert.ok(rowA, "board should contain agent-A, got: " + JSON.stringify(rows));
  assert.deepEqual(rowA.files, ["src/a.ts"], "board should list the claimed file");
  assert.equal(rowA.task, "refactor auth");
  assert.equal(rowA.state, "working");
  const boardRef = refJson(dir, "refs/hive/v1/board/agent-A/__key__");
  assert.deepEqual(boardRef.files, ["src/a.ts"], "board ref should carry the files");

  // Cross-tool: a task-card claim publishes to the same board through hive-tasks.
  const card = addCard(dir, ["--title", "board card", "--role", "coder", "--scope", "src/b.ts"]);
  const cardClaim = hive(dir, ["tasks", "claim", card.id, "--agent", "agent-B", "--json"], { env: { HIVE_AGENT: "agent-B" } });
  expectExit(cardClaim, 0, "tasks claim for board", dir);

  const board2 = parseJson(hive(dir, ["board", "--json"]), "board --json after tasks claim", dir);
  const rowB = board2.find((row) => row.agent === "agent-B");
  assert.ok(rowB, "board should contain agent-B after a card claim, got: " + JSON.stringify(board2));
  assert.deepEqual(rowB.files, ["src/b.ts"], "card claim should publish its scope paths");
  assert.equal(refJson(dir, "refs/hive/v1/board/agent-B/__key__").task, card.id);
});

// ---------------------------------------------------------------------------
// 5. merge-on-commit: a stale commit is three-way merged, and the installed
//    pre-commit hook chains the hook it replaced.
// ---------------------------------------------------------------------------
scenario("scenario 5: two writers on different lines both survive, and the hook chain is installed", (t) => {
  const dir = makeRepo(t, "moc");

  const init = hive(dir, ["init"]);
  expectExit(init, 0, "hive init", dir);

  const hookDir = path.join(dir, ".git", "hooks");
  const hookFile = path.join(hookDir, "pre-commit");
  assert.ok(fs.existsSync(hookFile), "pre-commit hook missing after hive init");
  const hook = fs.readFileSync(hookFile, "utf8");
  assert.match(hook, /merge-on-commit/, "pre-commit must install merge-on-commit");
  assert.match(hook, /pre-commit\.moc-previous/, "pre-commit must chain the hook it replaced");
  assert.ok(
    hook.indexOf("pre-commit.moc-previous") < hook.indexOf("node_modules/.bin/moc"),
    "the previous (consensus) hook must run before merge-on-commit:\n" + hook,
  );
  assert.match(hook, /npx --yes merge-on-commit@latest/, "the moc hook needs a portable npx fallback");
  const previous = path.join(hookDir, "pre-commit.moc-previous");
  assert.ok(fs.existsSync(previous), "previous hook backup missing");
  const chained = fs.readFileSync(previous, "utf8");
  assert.match(chained, /# hive-consensus/, "the chained hook should be hive-consensus");
  assert.match(chained, /node_modules\/\.bin\/hive/, "the chained hook must resolve hive at run time");
  assert.doesNotMatch(chained, /\/Users\//, "the chained hook must not embed a machine path");
  assert.match(chained, /hook pre-commit/, "the chained hook announces the commit");
  assert.match(chained, /never blocks the commit/, "the chained hook must be announce-only");
  assert.doesNotMatch(chained, /refusing to skip|fail-closed/, "consensus no longer gates commits");

  // Both writers start from the same base file.
  fs.writeFileSync(path.join(dir, "index.js"), "L1\nL2\nL3\n");
  git(dir, ["add", "index.js"]);
  git(dir, ["commit", "-qm", "base index.js"]);

  // Writer A commits line 1 from a private copy, without touching the working tree.
  fs.writeFileSync(path.join(dir, ".e2e-agent-index.js"), "L1-agent\nL2\nL3\n");
  const a = moc(dir, ["commit", "-m", "agent: line 1", "--set", "index.js=.e2e-agent-index.js"]);
  expectExit(a, 0, "A moc commit", dir);
  assert.equal(git(dir, ["show", "HEAD:index.js"]).stdout, "L1-agent\nL2\nL3\n");

  // Writer B commits a stale line 3 through plain git; the hook merges A's line.
  fs.writeFileSync(path.join(dir, "index.js"), "L1\nL2\nL3-human\n");
  git(dir, ["add", "index.js"]);
  const b = git(dir, ["commit", "-m", "human: line 3"], { allowFail: true });
  assert.equal(b.status, 0, "B plain-git commit failed\n" + render(b));

  const committed = git(dir, ["show", "HEAD:index.js"]).stdout;
  assert.equal(committed, "L1-agent\nL2\nL3-human\n", "the stale commit must contain both changes");
  assert.match(git(dir, ["log", "-1", "--format=%B"]).stdout, /Merged-Stale: index\.js/, "commit body should record the merge");

  // The merge lives in the commit; the working tree stays as the writer left it.
  assert.equal(fs.readFileSync(path.join(dir, "index.js"), "utf8"), "L1\nL2\nL3-human\n");
  git(dir, ["checkout", "-f", "--", "index.js"]);
  assert.equal(fs.readFileSync(path.join(dir, "index.js"), "utf8"), committed, "checked-out file must hold both changes");
});

// ---------------------------------------------------------------------------
// 6. Stage chains: done advances one stage and keeps the card pending; the last
//    stage finishes the card; an onFail stage rewinds the chain.
// ---------------------------------------------------------------------------
scenario("scenario 6: a code/test chain advances stage by stage and onFail rewinds", (t) => {
  const dir = makeRepo(t, "stages");
  const stagesFile = path.join(dir, "stages.json");
  fs.writeFileSync(stagesFile, JSON.stringify([
    { key: "code", role: "coder" },
    { key: "test", role: "tester" },
  ]));

  const card = addCard(dir, ["--title", "ship auth", "--stages", stagesFile]);
  assert.deepEqual(card.stages.map((stage) => stage.key), ["code", "test"]);
  assert.equal(card.stage, "code");
  assert.equal(card.stageState, "pending");

  const claimed = claimCard(dir, card.id, "coder-1");
  assert.equal(claimed.state, "claimed");
  assert.equal(claimed.stage, "code");
  assert.equal(claimed.stageState, "claimed");
  assert.equal(taskBlob(dir, card.id).stageState, "claimed");

  const coded = doneCard(dir, card.id, "coder-1");
  assert.equal(coded.state, "pending", "the card stays pending while the next stage is open");
  assert.equal(coded.stage, "test");
  assert.equal(coded.stageState, "pending");
  assert.equal(coded.nextStage, "test");
  assert.deepEqual(coded.stages.map((stage) => [stage.key, stage.state]), [["code", "done"], ["test", "pending"]]);
  const storedAfterCode = taskBlob(dir, card.id);
  assert.equal(storedAfterCode.state, "pending");
  assert.equal(storedAfterCode.stage, "test");

  const ready = parseJson(hive(dir, ["tasks", "ready", "--role", "tester", "--json"]), "ready --role tester", dir);
  assert.ok(ready.some((task) => task.id === card.id), "the test stage should be ready for the tester");

  const tested = claimCard(dir, card.id, "tester-1");
  assert.equal(tested.stage, "test");
  assert.equal(tested.stageState, "claimed");

  const finished = doneCard(dir, card.id, "tester-1");
  assert.equal(finished.state, "done", "the last stage finishes the whole card");
  assert.equal(finished.stage, "test");
  assert.equal(finished.stageState, "done");
  assert.equal(finished.nextStage, null);
  assert.deepEqual(finished.stages.map((stage) => stage.state), ["done", "done"]);
  assert.equal(taskBlob(dir, card.id).state, "done");

  // onFail: a failing test stage rewinds the chain to code instead of dying.
  const failStagesFile = path.join(dir, "stages-fail.json");
  fs.writeFileSync(failStagesFile, JSON.stringify([
    { key: "code", role: "coder" },
    { key: "test", role: "tester", onFail: "code" },
  ]));
  const failCard = addCard(dir, ["--title", "failing chain", "--stages", failStagesFile]);
  claimCard(dir, failCard.id, "coder-1");
  doneCard(dir, failCard.id, "coder-1");
  claimCard(dir, failCard.id, "tester-1");

  const fail = hive(dir, ["tasks", "fail", failCard.id, "--agent", "tester-1", "--reason", "tests red", "--json"], { env: { HIVE_AGENT: "tester-1" } });
  expectExit(fail, 0, "fail on onFail stage", dir);
  const failed = parseJson(fail, "fail on onFail stage", dir);
  assert.equal(failed.state, "pending", "an onFail stage keeps the card runnable");
  assert.equal(failed.stage, "code", "the chain rewinds to its onFail target");
  assert.equal(failed.stageState, "pending");
  assert.equal(failed.attempt, 3, "the rewind counts as a new attempt");
  assert.deepEqual(failed.stages.map((stage) => [stage.key, stage.state]), [["code", "pending"], ["test", "failed"]]);

  const retried = claimCard(dir, failCard.id, "coder-2");
  assert.equal(retried.state, "claimed");
  assert.equal(retried.stage, "code");
  assert.equal(retried.stageState, "claimed");
  assert.equal(taskBlob(dir, failCard.id).stageState, "claimed");
});

// ---------------------------------------------------------------------------
// 7. Reopen: a done card goes back to pending; a failing review reopens its
//    upstream implementation card.
// ---------------------------------------------------------------------------
scenario("scenario 7: reopen restores a card, and a failed review reopens its upstream", (t) => {
  const dir = makeRepo(t, "reopen");

  // The mechanical acceptance gate: no acceptance and no draft => no card.
  const noAcceptance = hive(dir, ["tasks", "add", "--title", "no acceptance", "--role", "coder", "--json"], { env: { HIVE_AGENT: "agent-A" } });
  expectExit(noAcceptance, 2, "add without acceptance is refused", dir);
  const draft = addCard(dir, ["--title", "draft idea", "--draft", "--scope", "src/draft.ts"]);
  assert.equal(draft.draft, true, "draft flag is stored");
  const readyAfterDraft = hive(dir, ["tasks", "ready", "--json"], { env: { HIVE_AGENT: "agent-A" } });
  expectExit(readyAfterDraft, 0, "ready after draft", dir);
  assert.equal(parseJson(readyAfterDraft, "ready after draft", dir).some((entry) => entry.id === draft.id), false, "a draft is not ready");

  const card = addCard(dir, ["--title", "reopen me", "--role", "coder"]);
  claimCard(dir, card.id, "agent-A");
  doneCard(dir, card.id, "agent-A");
  assert.equal(taskBlob(dir, card.id).state, "done");

  const reopened = hive(dir, ["tasks", "reopen", card.id, "--reason", "recheck", "--json"], { env: { HIVE_AGENT: "agent-A" } });
  expectExit(reopened, 0, "reopen done card", dir);
  const reopenedCard = parseJson(reopened, "reopen done card", dir);
  assert.equal(reopenedCard.state, "pending");
  assert.equal(reopenedCard.owner, null);
  assert.equal(reopenedCard.attempt, 2, "reopen counts a new attempt");
  assert.equal(reopenedCard.reason, "recheck");
  const stored = taskBlob(dir, card.id);
  assert.equal(stored.state, "pending");
  assert.equal(stored.owner, null);

  // A review card that fails sends its done upstream card back to pending.
  const upstream = addCard(dir, ["--title", "implement auth", "--role", "coder"]);
  claimCard(dir, upstream.id, "agent-A");
  doneCard(dir, upstream.id, "agent-A");
  assert.equal(taskBlob(dir, upstream.id).state, "done");

  const review = addCard(dir, ["--title", "review auth", "--role", "reviewer", "--review-of", upstream.id]);
  assert.equal(review.reviewOf, upstream.id);
  assert.deepEqual(review.after, [upstream.id], "review-of adds the upstream card as a dependency");

  claimCard(dir, review.id, "reviewer-1");
  const fail = hive(dir, ["tasks", "fail", review.id, "--agent", "reviewer-1", "--reason", "assertion failed", "--json"], { env: { HIVE_AGENT: "reviewer-1" } });
  expectExit(fail, 0, "fail review card", dir);
  assert.equal(parseJson(fail, "fail review card", dir).state, "failed");

  const upstreamAfter = taskBlob(dir, upstream.id);
  assert.equal(upstreamAfter.state, "pending", "a failed review must reopen its upstream card");
  assert.equal(upstreamAfter.attempt, 2);
  assert.match(upstreamAfter.reason || "", /test failed/, "the reopen reason should record the review failure");
  assert.ok(refExists(dir, "refs/hive/v1/tasks"), "the task ref must still exist");
});

// ---------------------------------------------------------------------------
// 8. Packaging: "npx @d86e/hive init" must bring its four dependency CLIs and
//    wire the repository from its own node_modules, without a global install.
//    Simulated before publishing: npm pack every local sibling, install the
//    tarballs into a scratch project, then run that CLI against a fresh repo.
// ---------------------------------------------------------------------------
scenario("scenario 8: a packed install brings its cores and init resolves them from its own node_modules", { timeout: 300_000 }, (t) => {
  const siblings = [
    path.join(SIBLINGS, "hive"),
    path.join(SIBLINGS, "hive-consensus"),
    path.join(SIBLINGS, "hive-tasks"),
    path.join(SIBLINGS, "hive-runner"),
    path.join(SIBLINGS, "merge-on-commit"),
  ];
  if (!siblings.every((dir) => fs.existsSync(path.join(dir, "package.json")))) {
    t.skip("sibling package checkouts are not present");
    return;
  }

  const work = fs.mkdtempSync(path.join(os.tmpdir(), "hive-pack-"));
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  const packs = path.join(work, "packs");
  const install = path.join(work, "install");
  fs.mkdirSync(packs, { recursive: true });
  fs.mkdirSync(install, { recursive: true });

  const run = (command, args, options = {}) => {
    const result = spawnSync(command, args, {
      cwd: options.cwd || work,
      encoding: "utf8",
      env: baseEnv(options.env),
    });
    if (result.status !== 0 && !options.allowFail) {
      assert.fail(command + " " + args.join(" ") + " failed\n" + render({ status: result.status, stdout: result.stdout || "", stderr: result.stderr || "" }));
    }
    return result;
  };

  // Pack every local package: the tarballs stand in for the published versions.
  const tarballs = {};
  for (const source of siblings) {
    const manifest = JSON.parse(fs.readFileSync(path.join(source, "package.json"), "utf8"));
    run("npm", ["pack", "--silent", "--pack-destination", packs], { cwd: source });
    const tarball = path.join(packs, manifest.name.replace(/^@/, "").replace("/", "-") + "-" + manifest.version + ".tgz");
    assert.ok(fs.existsSync(tarball), "npm pack did not produce " + tarball);
    tarballs[manifest.name] = "file:" + tarball;
  }

  // Only the umbrella is a direct dependency: npm has to install the four cores
  // because package.json declares them. They are unpublished locally, so the
  // overrides point those transitive specs at the packed siblings instead of the
  // registry — the pre-publish simulation of `npx @d86e/hive`.
  const overrides = {};
  for (const name of ["hive-consensus", "hive-tasks", "hive-runner", "merge-on-commit"]) overrides[name] = tarballs[name];
  fs.writeFileSync(
    path.join(install, "package.json"),
    JSON.stringify({ name: "hive-e2e-install", private: true, dependencies: { "@d86e/hive": tarballs["@d86e/hive"] }, overrides }, null, 2) + "\n",
  );
  run("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error"], { cwd: install });

  // The packaged umbrella declares the four cores, and npm installed them all.
  const umbrella = JSON.parse(fs.readFileSync(path.join(install, "node_modules", "@d86e", "hive", "package.json"), "utf8"));
  for (const name of ["hive-consensus", "hive-tasks", "hive-runner", "merge-on-commit"]) {
    assert.ok(umbrella.dependencies && umbrella.dependencies[name], "@d86e/hive must depend on " + name);
    assert.ok(fs.existsSync(path.join(install, "node_modules", name, "package.json")), name + " was not installed with the umbrella");
  }

  const repo = path.join(work, "repo");
  fs.mkdirSync(repo);
  fs.writeFileSync(path.join(repo, ".gitignore"), "node_modules/\n");
  const initGit = git(repo, ["init", "-q", "-b", "main"], { allowFail: true });
  assert.equal(initGit.status, 0, "git init failed\n" + render(initGit));
  git(repo, ["config", "user.email", "e2e@hive.test"]);
  git(repo, ["config", "user.name", "Hive E2E"]);
  fs.writeFileSync(path.join(repo, "base.txt"), "base\n");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "base"]);

  // PATH has node and git but no global Hive command: every core has to come
  // from the umbrella's own node_modules.
  const pathEnv = [path.dirname(process.execPath), "/usr/bin", "/bin"].join(path.delimiter);
  const init = spawnSync(process.execPath, [path.join(install, "node_modules", "@d86e", "hive", "bin", "hive.js"), "init"], {
    cwd: repo,
    encoding: "utf8",
    env: baseEnv({ PATH: pathEnv }),
  });
  assert.equal(init.status, 0, "packaged init failed\n" + render({ status: init.status, stdout: init.stdout || "", stderr: init.stderr || "" }));
  const stdout = init.stdout || "";
  for (const label of ["hive-consensus init", "hive-tasks init", "merge-on-commit init"]) {
    assert.ok(stdout.includes("ok   " + label), "init step failed: " + label + "\n" + stdout);
  }

  // Hooks are portable: nothing from this machine, and a run-time fallback chain.
  const hookDir = path.join(repo, ".git", "hooks");
  const mocHook = fs.readFileSync(path.join(hookDir, "pre-commit"), "utf8");
  const consensusHookPath = path.join(hookDir, "pre-commit.moc-previous");
  assert.ok(fs.existsSync(consensusHookPath), "merge-on-commit did not chain the consensus hook");
  const consensusHook = fs.readFileSync(consensusHookPath, "utf8");
  const forbidden = [process.execPath, install, fs.realpathSync(install), repo, fs.realpathSync(repo)];
  for (const [label, hook] of [["merge-on-commit", mocHook], ["hive-consensus", consensusHook]]) {
    assert.doesNotMatch(hook, /\/Users\//, label + " hook embeds a home directory:\n" + hook);
    assert.doesNotMatch(hook, /\.nvm/, label + " hook embeds an nvm path:\n" + hook);
    assert.doesNotMatch(hook, /--no-install/, label + " hook must not use --no-install");
    assert.match(hook, /node_modules\/\.bin\//, label + " hook must prefer a repository install");
    for (const value of forbidden) {
      assert.ok(!hook.includes(value), label + " hook embeds a machine path (" + value + "):\n" + hook);
    }
  }
  // merge-on-commit owns the commit path: it needs the portable npx fallback.
  assert.match(mocHook, /npx --yes /, "the merge-on-commit hook needs a portable npx fallback");
  // The announce-only consensus hook uses the same resolution chain, npx last.
  assert.match(consensusHook, /npx --yes hive-consensus@latest hook pre-commit/, "the consensus hook needs the same npx fallback as merge-on-commit");
  assert.match(consensusHook, /pre-commit announcement skipped/, "the announce-only hook skips (with a reason) instead of blocking");
  assert.match(mocHook, /node_modules\/\.bin\/moc/);
  assert.match(consensusHook, /node_modules\/\.bin\/hive/);

  // Everything init promises to scaffold is there, including the portable
  // install record written by hive-consensus.
  assert.ok(fs.existsSync(path.join(repo, ".hive", "roles.yaml")));
  for (const role of ["queen", "coder", "tester"]) {
    assert.ok(fs.existsSync(path.join(repo, ".hive", "roles", role + ".md")), role + " role file missing");
  }
  assert.ok(fs.existsSync(path.join(repo, ".hive", "roles", "queen.zh-CN.md")), "Chinese queen reference missing");
  const skillFile = path.join(repo, ".dsh", "skills", "hive-queen", "SKILL.md");
  assert.ok(fs.existsSync(skillFile), "hive-queen skill missing");
  assert.match(fs.readFileSync(skillFile, "utf8"), /^---\nname: hive-queen\ndescription: /);
  const record = JSON.parse(fs.readFileSync(path.join(repo, ".hive", "config.json"), "utf8"));
  assert.equal(record.hive, "hive-consensus");
  assert.doesNotMatch(JSON.stringify(record), /\/Users\//);
  assert.ok(fs.existsSync(path.join(repo, ".claude", "settings.json")));
  assert.match(fs.readFileSync(path.join(repo, "AGENTS.md"), "utf8"), /hive-consensus:start/);
});
