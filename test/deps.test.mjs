import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { coreReady, declaredRange, ensureCores, missingCores } from "../src/deps.js";

function tempRepo() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "hive-deps-"));
}

test("the bundled cores resolve from this checkout", (t) => {
  const repo = tempRepo();
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  for (const name of ["tasks", "run", "board", "commit"]) {
    assert.equal(coreReady(name, repo), true, name + " should resolve next to the umbrella");
  }
});

test("a broken env override counts as missing and install:false never touches npm", (t) => {
  const repo = tempRepo();
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const previous = process.env.HIVE_TASKS_BIN;
  process.env.HIVE_TASKS_BIN = path.join(repo, "does-not-exist");
  try {
    assert.equal(coreReady("tasks", repo), false);
    assert.deepEqual(missingCores(["tasks"], repo), ["tasks"]);
    const result = ensureCores(["tasks"], { root: repo, install: false });
    assert.equal(result.ok, false);
    assert.deepEqual(result.missing, ["tasks"]);
  } finally {
    if (previous === undefined) delete process.env.HIVE_TASKS_BIN;
    else process.env.HIVE_TASKS_BIN = previous;
  }
});

test("repair targets the version range declared by this package", () => {
  assert.match(declaredRange("hive-tasks"), /^\^1\./);
  assert.match(declaredRange("hive-runner"), /^\^1\./);
  assert.equal(declaredRange("nope"), "latest");
});
