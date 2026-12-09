import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  launchdPlist,
  servicePlan,
  systemdUnit,
  writeServiceFiles,
} from "../src/service.js";

const NODE = "/usr/local/bin/node";
const ENTRY = "/opt/hive/bin/hive.js";

function tempRepo(t) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "hive-service-"));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  return repo;
}

test("systemdUnit renders a foreground unit with restart and journal streams", () => {
  const unit = systemdUnit({ repo: "/srv/app", nodePath: NODE, hiveEntry: ENTRY, name: "hive-service" });
  assert.match(unit, /^#/);
  assert.match(unit, /Type=simple/);
  assert.match(unit, /WorkingDirectory=\/srv\/app/);
  assert.match(unit, /ExecStart=\/usr\/local\/bin\/node \/opt\/hive\/bin\/hive\.js supervise run --watch/);
  assert.match(unit, /Restart=on-failure/);
  assert.match(unit, /RestartSec=5/);
  assert.match(unit, /Environment=HIVE_AGENT=hive-service/);
  assert.match(unit, /StandardOutput=journal/);
  assert.match(unit, /StandardError=journal/);
  assert.doesNotMatch(unit, /User=/);
});

test("systemdUnit adds User when one is supplied", () => {
  const unit = systemdUnit({ repo: "/srv/app", nodePath: NODE, hiveEntry: ENTRY, user: "deploy", name: "hive-service" });
  assert.match(unit, /^User=deploy$/m);
  assert.match(unit, /^StandardOutput=journal$/m);
});

test("launchdPlist keeps the supervisor alive and logs under the repo", () => {
  const plist = launchdPlist({ repo: "/srv/app", nodePath: NODE, hiveEntry: ENTRY, name: "hive-service" });
  assert.match(plist, /<key>Label<\/key>\s*<string>com\.hive\.hive-service<\/string>/);
  assert.match(plist, /<key>ProgramArguments<\/key>/);
  assert.match(plist, /<string>supervise<\/string>\s*<string>run<\/string>\s*<string>--watch<\/string>/);
  assert.match(plist, /<key>WorkingDirectory<\/key>\s*<string>\/srv\/app<\/string>/);
  assert.match(plist, /<key>KeepAlive<\/key>/);
  assert.match(plist, /<key>SuccessfulExit<\/key>\s*<false\/>/);
  assert.match(plist, /<key>RunAtLoad<\/key>\s*<true\/>/);
  assert.match(plist, /<key>StandardOutPath<\/key>\s*<string>\/srv\/app\/\.hive\/logs\/hive-service\.out\.log<\/string>/);
  assert.match(plist, /<key>StandardErrorPath<\/key>\s*<string>\/srv\/app\/\.hive\/logs\/hive-service\.err\.log<\/string>/);
});

test("writeServiceFiles writes a systemd unit inside the repo", (t) => {
  const repo = tempRepo(t);
  const result = writeServiceFiles(repo, { platform: "systemd", nodePath: NODE, hiveEntry: ENTRY, name: "hive-service" });
  assert.equal(result.kind, "systemd");
  assert.equal(result.path, path.join(repo, ".hive", "service", "hive-service.service"));
  assert.match(fs.readFileSync(result.path, "utf8"), /ExecStart=.+ supervise run --watch/);
});

test("writeServiceFiles writes a launchd plist and its log directory", (t) => {
  const repo = tempRepo(t);
  const result = writeServiceFiles(repo, { platform: "launchd", nodePath: NODE, hiveEntry: ENTRY, name: "hive-service" });
  assert.equal(result.kind, "launchd");
  assert.equal(result.path, path.join(repo, ".hive", "service", "hive-service.plist"));
  assert.ok(fs.existsSync(result.path));
  assert.ok(fs.statSync(path.join(repo, ".hive", "logs")).isDirectory());
});

test("servicePlan returns a path under the repo and systemd install steps", (t) => {
  const repo = tempRepo(t);
  const plan = servicePlan({ repo, platform: "systemd", name: "hive-service" });
  assert.equal(plan.path, path.join(repo, ".hive", "service", "hive-service.service"));
  assert.ok(plan.path.startsWith(repo + path.sep));
  assert.match(plan.install[0], /^cp /);
  assert.match(plan.install[2], /^systemctl --user enable --now /);
  assert.match(plan.install[0], /\.config\/systemd\/user\/hive-service\.service$/);
  assert.equal(plan.install[1], "systemctl --user daemon-reload");
});

test("servicePlan returns launchd install steps", (t) => {
  const repo = tempRepo(t);
  const plan = servicePlan({ repo, platform: "launchd", name: "hive-service" });
  assert.ok(plan.path.startsWith(repo + path.sep));
  assert.match(plan.install[0], /Library\/LaunchAgents\/com\.hive\.hive-service\.plist$/);
  assert.match(plan.install[1], /^launchctl bootstrap /);
});

test("unknown platforms throw", (t) => {
  const repo = tempRepo(t);
  assert.throws(() => writeServiceFiles(repo, { platform: "upstart", hiveEntry: ENTRY }), /unknown service platform/);
  assert.throws(() => servicePlan({ repo, platform: "upstart" }), /unknown service platform/);
});

test("names cannot escape the repository", (t) => {
  const repo = tempRepo(t);
  assert.throws(() => writeServiceFiles(repo, { hiveEntry: ENTRY, name: "../escape" }), /name must match/);
  assert.throws(() => systemdUnit({ repo, hiveEntry: ENTRY, name: "a/b" }), /name must match/);
});
