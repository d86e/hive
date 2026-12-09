import fs from "node:fs";
import path from "node:path";

const DEFAULT_NAME = "hive-service";
const SERVICE_DIR = path.join(".hive", "service");
const LOG_DIR = path.join(".hive", "logs");
const TEMPLATE_DIR = path.resolve(import.meta.dirname, "..", "templates", "service");

// A service name becomes a file name and a systemd unit / launchd label, so it
// must not be able to escape the service directory.
const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

class ServiceError extends Error {
  constructor(message) {
    super(message);
    this.name = "ServiceError";
  }
}

function fail(message) {
  throw new ServiceError(message);
}

function requireString(value, label) {
  if (typeof value !== "string" || value.trim() === "") fail(label + " must be a non-empty string");
  return value.trim();
}

function requireName(name) {
  const value = requireString(name ?? DEFAULT_NAME, "name");
  if (!NAME_PATTERN.test(value)) fail("name must match " + NAME_PATTERN + ": " + value);
  return value;
}

function resolvePlatform(platform) {
  if (platform === "systemd" || platform === "launchd") return platform;
  fail("unknown service platform: " + String(platform) + " (expected systemd or launchd)");
}

function resolveRepo(repo) {
  return path.resolve(requireString(repo, "repo"));
}

function resolveHiveEntry(repo, hiveEntry) {
  return path.resolve(repo, requireString(hiveEntry, "hiveEntry"));
}

function serviceFilePath(repo, platform, name) {
  const file = path.join(repo, SERVICE_DIR, platform === "systemd" ? name + ".service" : name + ".plist");
  assertInside(repo, file);
  return file;
}

function assertInside(repo, target) {
  const relative = path.relative(repo, target);
  if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) {
    fail("refusing to write outside the repository: " + target);
  }
}

function logPaths(repo, name) {
  const dir = path.join(repo, LOG_DIR);
  return {
    dir,
    stdout: path.join(dir, name + ".out.log"),
    stderr: path.join(dir, name + ".err.log"),
  };
}

function render(template, values) {
  const text = fs.readFileSync(path.join(TEMPLATE_DIR, template), "utf8");
  return text.replace(/@@([A-Z_]+)@@/g, (match, key) => {
    if (!Object.hasOwn(values, key)) fail("missing template value " + key + " for " + template);
    return values[key];
  });
}

// systemd splits ExecStart on whitespace and supports double-quoted arguments,
// so quote only paths that would otherwise be split.
function systemdArg(value) {
  return /^[A-Za-z0-9_./:@%+=,-]+$/.test(value) ? value : '"' + value.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
}

function xmlEscape(value) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function shellQuote(value) {
  return /^[A-Za-z0-9_./:@%+=,-]+$/.test(value) ? value : "'" + value.replace(/'/g, "'\\''") + "'";
}

function launchdLabel(name) {
  return "com.hive." + name;
}

/**
 * Render a systemd unit that runs the hive supervisor in the foreground.
 * systemd owns the process; hive itself never daemonizes.
 */
export function systemdUnit({ repo, nodePath = process.execPath, hiveEntry, user, name = DEFAULT_NAME } = {}) {
  const root = resolveRepo(repo);
  const unitName = requireName(name);
  const entry = resolveHiveEntry(root, hiveEntry);
  const node = requireString(nodePath, "nodePath");
  const userLine = user === undefined || user === null || user === "" ? "" : "User=" + requireString(user, "user") + "\n";
  return render("systemd.service", {
    NAME: unitName,
    REPO: root,
    NODE: systemdArg(node),
    HIVE: systemdArg(entry),
    USER_LINE: userLine,
  });
}

/**
 * Render a launchd plist that runs the hive supervisor in the foreground.
 * launchd owns the process and keeps it alive when it exits unsuccessfully.
 */
export function launchdPlist({ repo, nodePath = process.execPath, hiveEntry, name = DEFAULT_NAME } = {}) {
  const root = resolveRepo(repo);
  const serviceName = requireName(name);
  const entry = resolveHiveEntry(root, hiveEntry);
  const node = requireString(nodePath, "nodePath");
  const logs = logPaths(root, serviceName);
  return render("launchd.plist", {
    LABEL: xmlEscape(launchdLabel(serviceName)),
    NODE: xmlEscape(node),
    HIVE: xmlEscape(entry),
    REPO: xmlEscape(root),
    STDOUT: xmlEscape(logs.stdout),
    STDERR: xmlEscape(logs.stderr),
  });
}

/**
 * Write the platform unit for repo and return its path. Only files inside the
 * repository are written; the OS supervisor is installed by the operator using
 * the printed service plan.
 */
export function writeServiceFiles(repo, { platform = "systemd", nodePath = process.execPath, hiveEntry, name = DEFAULT_NAME } = {}) {
  const root = resolveRepo(repo);
  const serviceName = requireName(name);
  const kind = resolvePlatform(platform);
  const entry = resolveHiveEntry(root, hiveEntry);
  const node = requireString(nodePath, "nodePath");
  const file = serviceFilePath(root, kind, serviceName);
  const content = kind === "systemd"
    ? systemdUnit({ repo: root, nodePath: node, hiveEntry: entry, name: serviceName })
    : launchdPlist({ repo: root, nodePath: node, hiveEntry: entry, name: serviceName });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (kind === "launchd") fs.mkdirSync(logPaths(root, serviceName).dir, { recursive: true });
  fs.writeFileSync(file, content);
  return { path: file, kind };
}

/**
 * The install steps an operator runs after writeServiceFiles. The plan only
 * names paths inside the repository plus the OS-level destination; nothing is
 * executed here.
 */
export function servicePlan({ repo, platform = "systemd", name = DEFAULT_NAME } = {}) {
  const root = resolveRepo(repo);
  const serviceName = requireName(name);
  const kind = resolvePlatform(platform);
  const file = serviceFilePath(root, kind, serviceName);
  // User-level only: no sudo, matching what `hive service install` does.
  if (kind === "systemd") {
    return {
      path: file,
      unitPath: "~/.config/systemd/user/" + serviceName + ".service",
      install: [
        "cp " + shellQuote(file) + " ~/.config/systemd/user/" + serviceName + ".service",
        "systemctl --user daemon-reload",
        "systemctl --user enable --now " + serviceName + ".service",
      ],
    };
  }
  const label = launchdLabel(serviceName);
  const destination = "~/Library/LaunchAgents/" + label + ".plist";
  return {
    path: file,
    unitPath: destination,
    install: [
      "cp " + shellQuote(file) + " " + destination,
      "launchctl bootstrap gui/$(id -u) " + destination,
      "launchctl enable gui/$(id -u)/" + label,
    ],
  };
}
