import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { installService, serviceName, serviceStatus, uninstallService } from "../src/service-install.js";

test("service names are file-safe", () => {
  assert.equal(serviceName("/tmp/My Repo"), "my-repo");
  assert.equal(serviceName("/tmp/"), "tmp");
});

test("install generates, installs, enables and starts the unit; uninstall removes it", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "hive-home-"));
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "hive-repo-"));
  const previous = process.env.HOME;
  process.env.HOME = home;
  try {
    const result = installService({ repo, platform: "systemd", nodePath: "/usr/bin/node", hiveEntry: "/opt/hive/bin/hive.js", name: "demo" });
    const unitPath = path.join(home, ".config", "systemd", "user", "hive-demo.service");
    assert.equal(result.unitPath, unitPath);
    const unit = fs.readFileSync(unitPath, "utf8");
    assert.match(unit, /ExecStart=\/usr\/bin\/node \/opt\/hive\/bin\/hive\.js supervise run --watch/);
    assert.match(unit, /Restart=on-failure/);
    assert.match(unit, /WorkingDirectory=/);
    assert.ok(fs.existsSync(result.reference.path), "the repo keeps a reference copy");
    assert.ok(result.steps.some((step) => /enable --now/.test(step.command)), "boot enable + start now");
    assert.equal(serviceStatus({ platform: "systemd", name: "demo" }).installed, true);
    uninstallService({ platform: "systemd", name: "demo" });
    assert.equal(fs.existsSync(unitPath), false);
  } finally {
    process.env.HOME = previous;
  }
});
