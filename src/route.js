import fs from "node:fs";
import path from "node:path";

const CORE = {
  tasks: { env: "HIVE_TASKS_BIN", pkg: "hive-tasks", bin: "bin/hive-tasks.js" },
  board: { env: "HIVE_BIN", pkg: "hive-consensus", bin: "bin/hive.js" },
  run: { env: "HIVE_RUN_BIN", pkg: "hive-runner", bin: "bin/hive-run.js" },
  commit: { env: "MOC_BIN", pkg: "merge-on-commit", bin: "bin/moc.js" },
  panel: { env: "HIVE_PANEL_BIN", pkg: "hive-panel", bin: "bin/hive-panel.js" },
};

/** Resolve a core binary: env override, sibling node_modules, then PATH. */
export function resolveCore(name, root = process.cwd()) {
  const entry = CORE[name];
  if (!entry) throw new Error("unknown core: " + name);
  if (process.env[entry.env]) return { command: process.env[entry.env], args: [] };

  const local = path.join(root, "node_modules", entry.pkg, entry.bin);
  if (fs.existsSync(local)) return { command: process.execPath, args: [local] };

  // Never fall back to `hive` for the board core: the global `hive` bin is this
  // router, so spawning it would re-enter and recurse.
  const bare = name === "commit" ? "moc" : name === "board" ? "hive-consensus" : entry.pkg;
  return { command: bare, args: [] };
}

export function route(argv) {
  const [first, ...rest] = argv;
  if (!first) return null;

  if (first === "tasks") return { core: "tasks", args: rest };
  if (first === "run") return { core: "run", args: rest };
  if (first === "plan") return { core: "run", args: ["plan", ...rest] };
  // moc is invoked as `moc commit ...`; the router owns the word "commit", so it
  // has to put the subcommand back instead of forwarding "-m" to the tool.
  if (first === "commit") return { core: "commit", args: ["commit", ...rest] };
  if (first === "panel") return { core: "panel", args: rest };
  if (first === "stats") return { core: "tasks", args: ["stats", ...rest] };

  const consensus = ["board", "mode", "claim", "guard", "release", "renew", "verdict", "learn", "recall", "agents", "events", "status"];
  if (consensus.includes(first)) return { core: "board", args: [first, ...rest] };
  return null;
}
