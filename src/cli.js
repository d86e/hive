import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { homedir } from "node:os";

import { anomaliesCli, interveneCli, reviewCli, superviseCli } from "./commands.js";
import { spawnInherit } from "./exec.js";
import { CORES, ensureCores } from "./deps.js";
import { doctor } from "./doctor.js";
import { pickLanguage, t } from "./i18n.js";
import { init, isInitialized } from "./init.js";
import { installService, serviceName, serviceStatus, uninstallService } from "./service-install.js";
import { servicePlan } from "./service.js";
import { superviseRun } from "./supervise-run.js";
import { MCP_USAGE, startMcp } from "./mcp.js";
import { coreInfo, resolveCore, route } from "./route.js";
import { roles } from "./roles.js";
import { nodes, sync } from "./sync.js";
import { watch } from "./watch.js";
import { runTui } from "./tui/tui.js";

const VERSION = JSON.parse((await import("node:fs")).readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

/**
 * One command should be enough: if the repository was never wired, do it now
 * (quietly) instead of asking the user to run `hive init` first.
 */
/** Home and filesystem root are never projects: refuse to initialise them. */
function isHomeOrRoot(repo) {
  let home = "";
  try {
    home = homedir();
  } catch {
    home = "";
  }
  const resolve = (value) => {
    try {
      return fs.realpathSync(value);
    } catch {
      return value;
    }
  };
  const real = resolve(repo);
  if (real === "/") return true;
  return home !== "" && real === resolve(home);
}

function ensureGitRepo(repo, lang) {
  if (isHomeOrRoot(repo)) {
    return { ok: false, error: lang === "zh-CN"
      ? "这是你的主目录（或根目录），请先 cd 到项目目录再运行 hive"
      : "this is your home (or root) directory; cd into a project folder first" };
  }
  const probe = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: repo, encoding: "utf8" });
  if (probe.status === 0) return { ok: true };
  if (probe.error) {
    return { ok: false, error: lang === "zh-CN" ? "未找到 git，请先安装 Git" : "git is not installed; install Git first" };
  }
  // One command is the promise: a plain folder is a valid starting point, and
  // git init is safe (it creates .git and touches nothing else).
  const made = spawnSync("git", ["init"], { cwd: repo, encoding: "utf8" });
  if (made.status !== 0) {
    return { ok: false, error: ((made.stderr || made.stdout || "").trim() || "git init failed") };
  }
  process.stderr.write(lang === "zh-CN"
    ? "hive: 当前目录不是 Git 仓库，已自动 git init\n"
    : "hive: not a Git repository here — initialised one with git init\n");
  return { ok: true };
}

function ensureWired(repo, lang) {
  if (isHomeOrRoot(repo)) {
    return { ok: false, error: lang === "zh-CN"
      ? "这是你的主目录（或根目录），请先 cd 到项目目录再运行 hive"
      : "this is your home (or root) directory; cd into a project folder first" };
  }
  if (isInitialized(repo)) return { ok: true };
  const git = ensureGitRepo(repo, lang);
  if (!git.ok) return git;
  try {
    init(repo, { quiet: true });
  } catch (error) {
    return { ok: false, error: error && error.message ? error.message : error };
  }
  return { ok: isInitialized(repo) };
}

/** Usage is bilingual: the grammar stays English, the descriptions translate. */
function buildUsage(lang) {
  const tr = (key) => t(lang, key);
  const pad = (text, width) => text.padEnd(width);
  return [
    tr("usage.title").replace("{version}", VERSION),
    "",
    tr("usage.heading"),
    "  " + pad("hive init [--force] [--stealth] [--service]", 46) + tr("usage.init"),
    "  " + pad("hive roles <list|add|rm> ...", 46) + tr("usage.roles"),
    "  " + pad("hive sync <init|once|loop> ...", 46) + tr("usage.sync"),
    "  " + pad("hive nodes list [--json]", 46) + tr("usage.nodes"),
    "  " + pad("hive watch <list|add|rm> ...", 46) + tr("usage.watch"),
    "  " + pad("hive tasks <cmd> ...", 46) + tr("usage.tasks"),
    "  " + pad("hive intervene --action A --task ID --reason R", 46) + tr("usage.intervene"),
    "  " + pad("hive review --task ID --verdict pass|fail", 46) + tr("usage.review"),
    "  " + pad("hive anomalies <list|ack>", 46) + tr("usage.anomalies"),
    "  " + pad("hive supervise <status|pause|resume|run>", 46) + tr("usage.supervise"),
    "  " + pad("hive supervise run [--watch] [--interval 15s]", 46) + tr("usage.superviseRun"),
    "  " + pad("hive service <install|uninstall|status>", 46) + tr("usage.service"),
    "  " + pad("hive mcp", 46) + tr("usage.mcp"),
    "  " + pad("hive run [--once] ...", 46) + tr("usage.run"),
    "  " + pad("hive plan --goal \"...\" [--apply]", 46) + tr("usage.plan"),
    "  " + pad("hive gc --archive | --list", 46) + tr("usage.gc"),
    "  " + pad("hive lesson <add|list|record|stale> ...", 46) + tr("usage.lesson"),
    "  " + pad("hive board | mode | claim | guard | release", 46) + tr("usage.board"),
    "  " + pad("hive commit ...", 46) + tr("usage.commit"),
    "  " + pad("hive stats [--since 24h] [--json]", 46) + tr("usage.stats"),
    "  " + pad("hive panel [--port 7717]", 46) + tr("usage.panel"),
    "  " + pad("hive tui [--demo] [--once]", 46) + tr("usage.tui"),
    "  " + pad("hive doctor", 46) + tr("usage.doctor"),
    "",
    tr("usage.env"),
    "  " + tr("usage.env.line"),
  ].join("\n");
}

/** Print a command result and return its exit code. */
function emit(result) {
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  return result.code;
}

/** "15s" / "2m" / "900ms"-free: bare numbers are seconds. */
function parseInterval(value) {
  const match = /^(\d+)([smh])?$/.exec(String(value || ""));
  if (!match) return null;
  const scale = { s: 1000, m: 60000, h: 3600000 }[match[2] || "s"];
  return Number(match[1]) * scale;
}

/** hive supervise run: the headless dispatch loop (foreground). */
async function superviseRunCli(args, repo) {
  const options = { once: true, intervalMs: 15000, adapter: null, json: false };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--watch") options.once = false;
    else if (arg === "--once") options.once = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--interval") {
      const ms = parseInterval(args[++i]);
      if (ms === null) { process.stderr.write("hive: --interval needs a value like 15s\n"); return 2; }
      options.intervalMs = ms;
    } else if (arg === "--adapter") options.adapter = args[++i] ?? null;
    else { process.stderr.write("hive: unknown option: " + arg + "\n"); return 2; }
  }
  const controller = new AbortController();
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => controller.abort());
  return superviseRun({ repo, ...options, signal: controller.signal });
}

function parseServiceArgs(args) {
  const options = { platform: null, name: null, dryRun: false };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--platform") options.platform = args[++i] ?? null;
    else if (arg === "--name") options.name = args[++i] ?? null;
    else return { error: arg };
  }
  return options;
}

/** hive service: generate, install, enable at boot and start now. */
function serviceCli(rest, repo) {
  const action = rest[0];
  const parsed = parseServiceArgs(rest.slice(1));
  if (parsed.error) { process.stderr.write("hive: unknown option: " + parsed.error + "\n"); return 2; }
  const platform = parsed.platform || (process.platform === "darwin" ? "launchd" : "systemd");
  if (platform !== "systemd" && platform !== "launchd") {
    process.stderr.write("hive: --platform must be systemd or launchd\n");
    return 2;
  }
  const name = parsed.name || serviceName(repo);
  if (action === "install") {
    if (parsed.dryRun) {
      process.stdout.write(JSON.stringify(servicePlan({ repo, platform }), null, 2) + "\n");
      return 0;
    }
    const result = installService({ repo, platform, name });
    for (const step of result.steps) {
      process.stdout.write((step.code === 0 ? "ok   " : "fail ") + step.command + (step.output ? "  (" + step.output + ")" : "") + "\n");
    }
    process.stdout.write((result.ok ? "ok   " : "fail ") + platform + " unit " + result.unitPath + "\n");
    return result.ok ? 0 : 1;
  }
  if (action === "uninstall") {
    const result = uninstallService({ platform, name });
    for (const step of result.steps) process.stdout.write((step.code === 0 ? "ok   " : "fail ") + step.command + "\n");
    return result.ok ? 0 : 1;
  }
  if (action === "status") {
    const status = serviceStatus({ platform, name });
    process.stdout.write(JSON.stringify(status, null, 2) + "\n");
    return status.active ? 0 : 1;
  }
  process.stderr.write("hive: service needs install|uninstall|status\n");
  return 2;
}

export async function main(argv) {
  const [first, ...rest] = argv;
  const repo = process.cwd();
  const lang = pickLanguage();
  const usage = buildUsage(lang);

  // Bare `hive` on a terminal is the queen; a pipe still gets plain usage.
  if (!first) {
    if (process.stdin.isTTY && process.stdout.isTTY) {
      const ready = ensureCores(["tasks", "run"], { root: repo, log: (line) => process.stderr.write("hive: " + line + "\n") });
      if (!ready.ok) {
        const names = ready.missing.map((name) => CORES[name] || name);
        process.stderr.write("hive: cannot start the queen without " + names.join(", ")
          + (ready.error ? " (" + ready.error + ")" : "") + "\n");
        return 1;
      }
      const wired = ensureWired(repo, lang);
      if (!wired.ok) {
        process.stderr.write("hive: cannot initialize this repository"
          + (wired.error && wired.error.message ? " (" + wired.error.message + ")" : "") + "\n");
        return 1;
      }
      return runTui([], { repo });
    }
    process.stdout.write(usage + "\n");
    return 0;
  }
  if (first === "help" || first === "--help" || first === "-h") {
    process.stdout.write(usage + "\n");
    return 0;
  }
  if (first === "--version" || first === "-V" || first === "version") {
    process.stdout.write(VERSION + "\n");
    return 0;
  }

  if (first === "init") {
    // --stealth writes .git/info/exclude: auto-creating a repo there would
    // defeat the "touch nothing" promise, so it keeps refusing outside Git.
    if (!rest.includes("--stealth")) {
      const git = ensureGitRepo(repo, lang);
      if (!git.ok) {
        process.stderr.write("hive init: " + git.error + "\n");
        return 1;
      }
    }
    return init(repo, {
      force: rest.includes("--force"),
      stealth: rest.includes("--stealth"),
      service: rest.includes("--service"),
    });
  }
  if (first === "doctor") return doctor(repo);
  if (first === "roles") return roles(rest, repo);
  if (first === "sync") return sync(rest, repo);
  if (first === "nodes") return nodes(rest, repo);
  if (first === "watch") return watch(rest, repo);
  // `hive --adapter codex` is the short way into the queen on a chosen executor.
  if (first === "--adapter") {
    const name = rest[0];
    if (!name) {
      process.stderr.write("hive: --adapter needs claude, codex or dsh\n");
      return 2;
    }
    const ready = ensureCores(["tasks", "run"], { root: repo, log: (line) => process.stderr.write("hive: " + line + "\n") });
    if (!ready.ok && process.stdin.isTTY) {
      const names = ready.missing.map((core) => CORES[core] || core);
      process.stderr.write("hive: cannot start the queen without " + names.join(", ") + "\n");
      return 1;
    }
    if (process.stdin.isTTY) {
      const wired = ensureWired(repo, lang);
      if (!wired.ok) {
        process.stderr.write("hive: cannot initialize this repository" + (wired.error ? " (" + wired.error + ")" : "") + "\n");
        return 1;
      }
    }
    return runTui(["--adapter", name, ...rest.slice(1)], { repo });
  }
  if (first === "tui") {
    const ready = ensureCores(["tasks", "run"], { root: repo, log: (line) => process.stderr.write("hive: " + line + "\n") });
    if (!ready.ok && (process.stdin.isTTY && process.stdout.isTTY)) {
      const names = ready.missing.map((name) => CORES[name] || name);
      process.stderr.write("hive: cannot start the queen without " + names.join(", ")
        + (ready.error ? " (" + ready.error + ")" : "") + "\n");
      return 1;
    }
    if (process.stdin.isTTY && process.stdout.isTTY) {
      const wired = ensureWired(repo, lang);
      if (!wired.ok) {
        process.stderr.write("hive: cannot initialize this repository" + (wired.error ? " (" + wired.error + ")" : "") + "\n");
        return 1;
      }
    }
    return runTui(rest, { repo });
  }
  if (first === "intervene") return emit(interveneCli(rest, repo));
  if (first === "review") return emit(reviewCli(rest, repo));
  if (first === "anomalies") return emit(anomaliesCli(rest, repo));
  if (first === "supervise") {
    if (rest[0] === "run") return superviseRunCli(rest.slice(1), repo, lang);
    return emit(superviseCli(rest, repo));
  }
  if (first === "service") return serviceCli(rest, repo);
  if (first === "mcp") {
    if (rest.includes("--help") || rest.includes("-h")) {
      process.stdout.write(MCP_USAGE + "\n");
      return 0;
    }
    return startMcp({ repo });
  }

  const routed = route(argv);
  if (!routed) {
    process.stderr.write("hive: " + t(lang, "error.unknown", { command: first }) + "\n\n" + usage + "\n");
    return 2;
  }

  // A routed core that is missing is repaired here (npm install --no-save into
  // the umbrella's own tree), so the user never has to install hive-tasks etc.
  const ready = ensureCores([routed.core], { root: repo, log: (line) => process.stderr.write("hive: " + line + "\n") });
  if (!ready.ok) {
    const names = ready.missing.map((name) => CORES[name] || name);
    process.stderr.write("hive: cannot run " + routed.core + ": missing " + names.join(", ")
      + (ready.error ? " (" + ready.error + ")" : "") + "\n");
    return 1;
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
