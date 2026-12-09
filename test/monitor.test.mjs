import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createMonitor } from "../src/tui/monitor.js";

const ENV_KEYS = ["HIVE_RUN_BIN", "HIVE_TASKS_BIN", "CALLS_FILE", "FAKE_DELAY"];
afterEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
});

const TASKS_SCRIPT = `case "$1" in
  counts)
    printf '%s\\n' '{"byState":{"pending":3,"claimed":1,"failed":1,"done":2},"total":7}'
    ;;
  list)
    printf '%s\\n' '{"items":[{"id":"t1","role":"coder","state":"pending","title":"First","stateChangedAt":"2026-12-09T00:00:00Z"},{"id":"t2","role":"tester","state":"claimed","title":"Second","stateChangedAt":"2026-12-08T00:00:00Z"}],"total":2}'
    ;;
  *)
    exit 1
    ;;
esac`;

function makeRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hive-monitor-"));
  fs.mkdirSync(path.join(dir, ".hive"), { recursive: true });
  return dir;
}

function writeScript(dir, name, body) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, "#!/bin/sh\n" + body + "\n", { mode: 0o755 });
  return file;
}

/** Point both cores at shell fixtures; the real binaries are never spawned. */
function installFixtures(dir) {
  const calls = path.join(dir, "calls.txt");
  const tasks = writeScript(dir, "tasks.sh", TASKS_SCRIPT);
  process.env.HIVE_TASKS_BIN = tasks;
  process.env.CALLS_FILE = calls;
  process.env.FAKE_DELAY = "0";
  return calls;
}

function roundScript(dir, { summary, exitCode = 0 }) {
  return writeScript(
    dir,
    "run-" + Math.random().toString(36).slice(2) + ".sh",
    'echo "$*" >> "$CALLS_FILE"\n'
      + 'sleep "${FAKE_DELAY:-0}"\n'
      + "printf '%s\\n' '" + summary + "'\n"
      + "exit " + exitCode,
  );
}

function readCalls(file) {
  try {
    return fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
  } catch {
    return [];
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(predicate, timeoutMs = 5000) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) return false;
    await sleep(10);
  }
  return true;
}

test("one tick runs one supervised round and hands back the reloaded board", async () => {
  const dir = makeRepo();
  const calls = installFixtures(dir);
  process.env.HIVE_RUN_BIN = roundScript(dir, {
    summary: '{"reconciled":["t9"],"phase":"base","dispatched":2,"done":1,"failed":0}',
  });

  const ticks = [];
  const errors = [];
  const monitor = createMonitor({
    repo: dir,
    intervalMs: 20,
    onTick: (state, round) => ticks.push({ state, round }),
    onError: (error) => errors.push(error),
  });

  await monitor.tick();
  monitor.stop();

  assert.equal(errors.length, 0);
  assert.equal(ticks.length, 1);
  const { state, round } = ticks[0];
  assert.deepEqual(round.reconciled, ["t9"]);
  assert.equal(round.phase, "base");
  assert.equal(round.dispatched, 2);
  assert.equal(round.done, 1);
  assert.equal(round.failed, 0);
  // Board came from loadLiveState, not from the round summary.
  assert.deepEqual(state.counts, { pending: 3, claimed: 1, failed: 1, done: 2 });
  assert.equal(state.more, 5);
  assert.deepEqual(state.tasks.map((task) => task.id), ["t1", "t2"]);

  const recorded = readCalls(calls);
  // supervise refuses to run without an identity, so the TUI always passes one.
  assert.deepEqual(recorded, ["supervise --once --json --agent " + (process.env.HIVE_AGENT || "hive-tui")]);
});

test("a second tick while one is running does not spawn a second round", async () => {
  const dir = makeRepo();
  const calls = installFixtures(dir);
  process.env.FAKE_DELAY = "0.2";
  process.env.HIVE_RUN_BIN = roundScript(dir, {
    summary: '{"reconciled":[],"phase":"base","dispatched":0,"done":0,"failed":0}',
  });

  let ticks = 0;
  const monitor = createMonitor({
    repo: dir,
    onTick: () => { ticks += 1; },
    onError: (error) => assert.fail("unexpected error: " + error.message),
  });

  const first = monitor.tick();
  const second = monitor.tick();
  // The second call returns immediately instead of queueing another round.
  await second;
  await first;
  monitor.stop();

  assert.equal(ticks, 1);
  assert.equal(readCalls(calls).length, 1);
});

test("a failed round reports onError once per distinct message and never throws", async () => {
  const dir = makeRepo();
  installFixtures(dir);
  const firstBad = writeScript(dir, "bad-one.sh", 'echo "supervisor exploded" >&2\nexit 7');
  const secondBad = writeScript(dir, "bad-two.sh", 'echo "adapter missing" >&2\nexit 9');
  process.env.HIVE_RUN_BIN = firstBad;

  const errors = [];
  let ticks = 0;
  const monitor = createMonitor({
    repo: dir,
    onTick: () => { ticks += 1; },
    onError: (error) => errors.push(error.message),
  });

  await monitor.tick();
  await monitor.tick();
  assert.equal(errors.length, 1, "identical failures do not spam onError");
  assert.match(errors[0], /supervisor exploded/);

  process.env.HIVE_RUN_BIN = secondBad;
  await monitor.tick();
  assert.equal(errors.length, 2, "a different message is reported");
  assert.match(errors[1], /adapter missing/);
  assert.equal(ticks, 0);
});

test("a missing run binary is an error, not a crash", async () => {
  const dir = makeRepo();
  installFixtures(dir);
  process.env.HIVE_RUN_BIN = path.join(dir, "does-not-exist");

  const errors = [];
  const monitor = createMonitor({
    repo: dir,
    onTick: () => assert.fail("no board update without a round"),
    onError: (error) => errors.push(error.message),
  });

  await monitor.tick();
  await monitor.tick();
  assert.equal(errors.length, 1);
  assert.match(errors[0], /cannot run/);
});

test("stop() ends the loop and no further rounds run", async () => {
  const dir = makeRepo();
  const calls = installFixtures(dir);
  process.env.HIVE_RUN_BIN = roundScript(dir, {
    summary: '{"reconciled":[],"phase":"base","dispatched":1,"done":0,"failed":0}',
  });

  let ticks = 0;
  const monitor = createMonitor({
    repo: dir,
    intervalMs: 15,
    onTick: () => { ticks += 1; },
    onError: (error) => assert.fail("unexpected error: " + error.message),
  });

  monitor.start();
  // The very first spawn on a cold shell can take a while; wait for the loop to
  // prove it is ticking before stopping it.
  assert.ok(await waitFor(() => readCalls(calls).length >= 1), "the loop started");
  await sleep(40);
  monitor.stop();
  // Let a child killed by stop() finish closing before taking the baseline.
  await sleep(120);
  const callsAtStop = readCalls(calls).length;
  const ticksAtStop = ticks;
  assert.ok(callsAtStop >= 1, "the loop ticked while running");
  assert.ok(ticksAtStop >= 1);

  await sleep(120);
  assert.equal(readCalls(calls).length, callsAtStop, "no rounds spawn after stop()");
  assert.equal(ticks, ticksAtStop);
});

test("a round with failed cards still updates the board (runner exits 1 with JSON)", async () => {
  const dir = makeRepo();
  installFixtures(dir);
  process.env.HIVE_RUN_BIN = roundScript(dir, {
    summary: '{"reconciled":[],"phase":"group","dispatched":1,"done":0,"failed":1}',
    exitCode: 1,
  });

  let seen = null;
  const monitor = createMonitor({
    repo: dir,
    onTick: (_state, round) => { seen = round; },
    onError: (error) => assert.fail("unexpected error: " + error.message),
  });

  await monitor.tick();
  monitor.stop();
  assert.equal(seen.phase, "group");
  assert.equal(seen.failed, 1);
});
