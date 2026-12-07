import fs from "node:fs";
import path from "node:path";

const CORE = {
  tasks: { env: "HIVE_TASKS_BIN", pkg: "hive-tasks", bin: "bin/hive-tasks.js" },
  board: { env: "HIVE_BIN", pkg: "hive-consensus", bin: "bin/hive.js" },
  run: { env: "HIVE_RUN_BIN", pkg: "hive-runner", bin: "bin/hive-run.js" },
  commit: { env: "MOC_BIN", pkg: "merge-on-commit", bin: "bin/moc.js" },
  panel: { env: "HIVE_PANEL_BIN", pkg: "hive-panel", bin: "bin/hive-panel.js" },
};

/**
 * The cores this package depends on (they are declared in package.json, so npx
 * installs them together with the umbrella). npm puts an installed package's
 * dependencies either nested under the package or hoisted next to it in the
 * same node_modules; both layouts are tried, so a plain install and an npx
 * cache work the same way.
 */
function bundledCandidates(pkg, bin) {
  const packageRoot = path.resolve(import.meta.dirname, "..");
  const candidates = [path.join(packageRoot, "node_modules", pkg, bin)];

  let installRoot = path.dirname(packageRoot);
  if (path.basename(installRoot).startsWith("@")) installRoot = path.dirname(installRoot);
  if (path.basename(installRoot) === "node_modules") candidates.push(path.join(installRoot, pkg, bin));

  return candidates;
}

/**
 * Resolve a core binary: env override, the repository's node_modules, the
 * umbrella's own installed dependencies, then PATH.
 *
 * The umbrella's dependencies come before PATH on purpose: a stale global
 * command must not shadow the versions this package was installed with.
 */
export function resolveCore(name, root = process.cwd()) {
  const entry = CORE[name];
  if (!entry) throw new Error("unknown core: " + name);
  if (process.env[entry.env]) return { command: process.env[entry.env], args: [] };

  const candidates = [path.join(root, "node_modules", entry.pkg, entry.bin), ...bundledCandidates(entry.pkg, entry.bin)];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return { command: process.execPath, args: [candidate] };
  }

  // Never fall back to `hive` for the board core: the global `hive` bin is this
  // router, so spawning it would re-enter and recurse.
  const bare = name === "commit" ? "moc" : name === "board" ? "hive-consensus" : entry.pkg;
  return { command: bare, args: [] };
}

/** Package/env metadata for a core, used for human-readable "not installed" errors. */
export function coreInfo(name) {
  const entry = CORE[name];
  if (!entry) throw new Error("unknown core: " + name);
  return { pkg: entry.pkg, env: entry.env };
}

export function route(argv) {
  const [first, ...rest] = argv;
  if (!first) return null;

  if (first === "tasks") return { core: "tasks", args: rest };
  // "gc" belongs to hive-tasks; the umbrella owns the word so its flags are never
  // mistaken for a hive-tasks subcommand. --archive/--list/--before are forwarded as-is.
  if (first === "gc") return { core: "tasks", args: ["gc", ...rest] };
  if (first === "run") return { core: "run", args: rest };
  if (first === "plan") return { core: "run", args: ["plan", ...rest] };
  // moc is invoked as `moc commit ...`; the router owns the word "commit", so it
  // has to put the subcommand back instead of forwarding "-m" to the tool.
  if (first === "commit") return { core: "commit", args: ["commit", ...rest] };
  if (first === "panel") return { core: "panel", args: rest };
  if (first === "stats") return { core: "tasks", args: ["stats", ...rest] };

  // Lessons are hive-consensus's shared memory: add/list plus record/stale.
  if (first === "lesson") return { core: "board", args: ["lesson", ...rest] };

  // `hook` is the entry point git calls: the installed pre-commit hook may point
  // at a `hive` on PATH, which can be this router, so it must reach hive-consensus.
  // Only commands hive-consensus actually implements. "learn" used to be
  // advertised here but the tool has always spelled it `lesson add`.
  const consensus = ["board", "mode", "claim", "guard", "release", "renew", "verdict", "recall", "hook", "events"];
  if (consensus.includes(first)) return { core: "board", args: [first, ...rest] };
  return null;
}
