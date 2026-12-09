import { anomaliesCli, interveneCli, reviewCli, superviseCli } from "./commands.js";
import { spawnInherit } from "./exec.js";
import { doctor } from "./doctor.js";
import { init } from "./init.js";
import { MCP_USAGE, startMcp } from "./mcp.js";
import { coreInfo, resolveCore, route } from "./route.js";
import { roles } from "./roles.js";
import { nodes, sync } from "./sync.js";
import { watch } from "./watch.js";
import { runTui } from "./tui/tui.js";

const VERSION = JSON.parse((await import("node:fs")).readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

const USAGE = [
  "hive " + VERSION,
  "",
  "USAGE",
  "  hive init [--force] [--stealth]  wire the three tools and write .hive/roles;",
  "                                   --stealth keeps the repository untracked (local-only)",
  "  hive roles <list|add|rm> ...     inspect or change roles in .hive/roles.yaml",
  "  hive sync <init|once|loop> ...   distributed hub/worker ref sync",
  "  hive nodes list [--json]         nodes derived from leases and the board",
  "  hive watch <list|add|rm> ...     read-only cross-repo watches in .hive/watch.json",
  "  hive tasks <cmd> ...             task cards (add, ready, next, claim, done, ...)",
  "  hive intervene --action A --card|--task ID --reason R [--cards JSON]",
  "                                   queen remediation recorded against a task:",
  "                                   reopen, split, supersede, retry, remove, fail,",
  "                                   reassign, rebuild, pause, resume, escalate,",
  "                                   guide (event + reopen so the reason reaches the",
  "                                   next worker prompt) and abort (event only: a CLI",
  "                                   cannot stop a live host worker session)",
  "  hive review --task ID --verdict pass|fail [--summary S] [--findings \"a;b;c\"]",
  "                                   architecture review appended to .hive/events.jsonl",
  "                                   as an arch_review event (fail needs a finding)",
  "  hive anomalies <list|ack> [--json] [--all] [--ids a,b]",
  "                                   pending digest in .hive/anomalies.jsonl",
  "  hive supervise <status|pause|resume> [--json] [--reason R]",
  "                                   pause writes .hive/supervise/paused.json",
  "  hive mcp                         queen tool surface over stdio (JSON-RPC 2.0)",
  "  hive run [--once] ...            one round of agent work",
  "  hive plan --goal \"...\" [--apply]  the queen writes plan.json",
  "  hive gc --archive | --list      archive or trim local state (hive-tasks);",
  "                                   --before ISO, --keep-events-mb N",
  "  hive lesson <add|list|record|stale> ...  lessons in hive-consensus",
  "  hive board | mode | claim | guard | release | renew | verdict | recall | events",
  "  hive commit ...                  merge-on-commit",
  "  hive stats [--since 24h] [--json]",
  "  hive panel [--port 7717]         the read-only board",
  "  hive tui [--demo] [--once]       the queen terminal interface",
  "  hive doctor                      check the wiring",
  "",
  "ENVIRONMENT",
  "  HIVE_TASKS_BIN, HIVE_BIN, HIVE_RUN_BIN, MOC_BIN, HIVE_PANEL_BIN",
].join("\n");

/** Print a command result and return its exit code. */
function emit(result) {
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  return result.code;
}

export async function main(argv) {
  const [first, ...rest] = argv;
  const repo = process.cwd();

  // Bare `hive` on a terminal is the queen; a pipe still gets plain usage.
  if (!first) {
    if (process.stdin.isTTY && process.stdout.isTTY) return runTui([], { repo });
    process.stdout.write(USAGE + "\n");
    return 0;
  }
  if (first === "help" || first === "--help" || first === "-h") {
    process.stdout.write(USAGE + "\n");
    return 0;
  }
  if (first === "--version" || first === "-V" || first === "version") {
    process.stdout.write(VERSION + "\n");
    return 0;
  }

  if (first === "init") {
    return init(repo, { force: rest.includes("--force"), stealth: rest.includes("--stealth") });
  }
  if (first === "doctor") return doctor(repo);
  if (first === "roles") return roles(rest, repo);
  if (first === "sync") return sync(rest, repo);
  if (first === "nodes") return nodes(rest, repo);
  if (first === "watch") return watch(rest, repo);
  if (first === "tui") return runTui(rest, { repo });
  if (first === "intervene") return emit(interveneCli(rest, repo));
  if (first === "review") return emit(reviewCli(rest, repo));
  if (first === "anomalies") return emit(anomaliesCli(rest, repo));
  if (first === "supervise") return emit(superviseCli(rest, repo));
  if (first === "mcp") {
    if (rest.includes("--help") || rest.includes("-h")) {
      process.stdout.write(MCP_USAGE + "\n");
      return 0;
    }
    return startMcp({ repo });
  }

  const routed = route(argv);
  if (!routed) {
    process.stderr.write("hive: unknown command: " + first + "\n\n" + USAGE + "\n");
    return 2;
  }

  const binary = resolveCore(routed.core, repo);
  try {
    return await spawnInherit(binary.command, [...binary.args, ...routed.args], {
      cwd: repo,
      missing: coreInfo(routed.core),
    });
  } catch (error) {
    process.stderr.write("hive: cannot run " + routed.core + " (" + binary.command + "): " + error.message + "\n");
    return 127;
  }
}
