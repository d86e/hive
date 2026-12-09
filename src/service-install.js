import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { capture } from "./exec.js";
import { launchdPlist, servicePlan, systemdUnit, writeServiceFiles } from "./service.js";

/**
 * Install the headless dispatcher into the user's own service manager:
 * generate the unit, enable it at boot and start it now — no sudo, no daemon
 * inside hive, and an uninstall that removes both the unit and the launch item.
 */

export function defaultPlatform() {
  return process.platform === "darwin" ? "launchd" : "systemd";
}

/** File-safe repo name used for the unit label. */
export function serviceName(repo) {
  const base = path.basename(path.resolve(repo)).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return base || "hive";
}

export function hiveEntryPath() {
  return path.resolve(import.meta.dirname, "..", "bin", "hive.js");
}

export function unitPathFor(platform, name) {
  return platform === "launchd"
    ? path.join(os.homedir(), "Library", "LaunchAgents", "com.hive." + name + ".plist")
    : path.join(os.homedir(), ".config", "systemd", "user", "hive-" + name + ".service");
}

function run(command, args) {
  return capture(command, args, {});
}

function ensureDir(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
}

/** Generate, install, enable at boot and start now. */
export function installService({ repo, platform = defaultPlatform(), nodePath = process.execPath, hiveEntry = hiveEntryPath(), name = serviceName(repo) } = {}) {
  const plan = servicePlan({ repo, platform });
  const reference = writeServiceFiles(repo, { platform, nodePath, hiveEntry, name });
  const unitPath = unitPathFor(platform, name);
  ensureDir(unitPath);
  const content = platform === "launchd"
    ? launchdPlist({ repo, nodePath, hiveEntry, name })
    : systemdUnit({ repo, nodePath, hiveEntry, name });
  fs.writeFileSync(unitPath, content);
  const steps = [];
  const record = (command, args) => {
    const result = run(command, args);
    steps.push({ command: [command, ...args].join(" "), code: result.code, output: (result.stderr || result.stdout).trim().split("\n").slice(-1)[0] || "" });
    return result.code;
  };

  if (platform === "launchd") {
    const uid = typeof process.getuid === "function" ? process.getuid() : 501;
    record("launchctl", ["bootout", "gui/" + uid + "/com.hive." + name]);
    const bootstrapped = record("launchctl", ["bootstrap", "gui/" + uid, unitPath]);
    if (bootstrapped !== 0) record("launchctl", ["load", "-w", unitPath]);
    record("launchctl", ["enable", "gui/" + uid + "/com.hive." + name]);
  } else {
    record("systemctl", ["--user", "daemon-reload"]);
    record("systemctl", ["--user", "enable", "--now", "hive-" + name + ".service"]);
  }

  const failed = steps.filter((step) => step.code !== 0 && !/bootout/.test(step.command));
  return { ok: failed.length === 0, platform, name, unitPath, reference, plan, steps };
}

/** Disable at boot, stop now and delete the unit. */
export function uninstallService({ platform = defaultPlatform(), name } = {}) {
  const repoName = name || serviceName(process.cwd());
  const unitPath = unitPathFor(platform, repoName);
  const steps = [];
  const record = (command, args) => {
    const result = run(command, args);
    steps.push({ command: [command, ...args].join(" "), code: result.code });
    return result.code;
  };
  if (platform === "launchd") {
    const uid = typeof process.getuid === "function" ? process.getuid() : 501;
    record("launchctl", ["bootout", "gui/" + uid + "/com.hive." + repoName]);
  } else {
    record("systemctl", ["--user", "disable", "--now", "hive-" + repoName + ".service"]);
  }
  try {
    fs.unlinkSync(unitPath);
  } catch {
    // already gone
  }
  return { ok: true, platform, name: repoName, unitPath, steps };
}

/** Is the unit installed and running? */
export function serviceStatus({ platform = defaultPlatform(), name = serviceName(process.cwd()) } = {}) {
  const unitPath = unitPathFor(platform, name);
  const installed = fs.existsSync(unitPath);
  let active = false;
  let detail = "";
  if (installed) {
    if (platform === "launchd") {
      const uid = typeof process.getuid === "function" ? process.getuid() : 501;
      const result = run("launchctl", ["print", "gui/" + uid + "/com.hive." + name]);
      active = result.code === 0;
      detail = (result.stdout || result.stderr).split("\n")[0] || "";
    } else {
      const result = run("systemctl", ["--user", "is-active", "hive-" + name + ".service"]);
      detail = (result.stdout || "").trim();
      active = detail === "active";
    }
  }
  return { installed, active, platform, name, unitPath, detail };
}
