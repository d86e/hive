import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { resolveCore } from "./route.js";

/** The env var that overrides each core binary. */
export const CORE_ENV = {
  tasks: "HIVE_TASKS_BIN",
  run: "HIVE_RUN_BIN",
  board: "HIVE_BIN",
  commit: "MOC_BIN",
};

/** The cores the umbrella ships with, and the ranges declared in package.json. */
export const CORES = {
  tasks: "hive-tasks",
  run: "hive-runner",
  board: "hive-consensus",
  commit: "merge-on-commit",
};

/** Entry file of each core, used when a repair installs into the fallback dir. */
const CORE_BIN = {
  tasks: "bin/hive-tasks.js",
  run: "bin/hive-run.js",
  board: "bin/hive.js",
  commit: "bin/moc.js",
};

function fallbackRoot() {
  const home = process.env.HOME || process.env.USERPROFILE || "";
  return path.join(home, ".hive", "tools");
}

function which(bin, env = process.env) {
  for (const dir of String(env.PATH || "").split(path.delimiter).filter(Boolean)) {
    const candidate = path.join(dir, bin);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // keep looking
    }
  }
  return null;
}

/** True when the resolved core actually points at something runnable. */
export function coreReady(name, root = process.cwd()) {
  let resolved;
  try {
    resolved = resolveCore(name, root);
  } catch {
    return false;
  }
  if (resolved.command === process.execPath && resolved.args.length > 0) {
    return fs.existsSync(resolved.args[0]);
  }
  if (path.isAbsolute(resolved.command)) return fs.existsSync(resolved.command);
  return which(resolved.command) !== null;
}

/** Declared ranges of this package, so repairs install the intended versions. */
export function declaredRange(pkg) {
  try {
    const own = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "..", "package.json"), "utf8"));
    return own.dependencies?.[pkg] || "latest";
  } catch {
    return "latest";
  }
}

/** Missing cores in the given repository (or the umbrella install itself). */
export function missingCores(names, root = process.cwd()) {
  return names.filter((name) => !coreReady(name, root));
}

/**
 * Make sure the requested cores run. Repairs a broken install in place (the
 * npx cache and a normal node_modules are writable) so a user never has to
 * install hive-tasks/hive-runner by hand.
 */
export function ensureCores(names, { root = process.cwd(), install = true, log = () => {} } = {}) {
  const missing = missingCores(names, root);
  if (missing.length === 0) return { ok: true, missing: [], installed: [], error: null };
  if (!install) return { ok: false, missing, installed: [], error: null };

  // An explicit env override is the user's choice: if it points nowhere, say so
  // instead of silently reinstalling a package they meant to bypass.
  const brokenOverride = missing.find((name) => process.env[CORE_ENV[name]]);
  if (brokenOverride) {
    return {
      ok: false,
      missing,
      installed: [],
      error: CORE_ENV[brokenOverride] + "=" + process.env[CORE_ENV[brokenOverride]] + " is not executable",
    };
  }

  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  const targets = missing.map((name) => CORES[name] + "@" + declaredRange(CORES[name]));
  const installInto = (prefix) => {
    log("installing " + targets.join(", ") + "…");
    return spawnSync(npm, ["install", "--no-save", "--no-audit", "--no-fund", "--prefix", prefix, ...targets], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  };

  // First repair the umbrella's own tree (npx cache and a normal install are
  // writable there). A read-only tree (local -D install, root-owned global) falls
  // back to ~/.hive/tools, and the env override then points the router at it.
  let result = installInto(path.resolve(import.meta.dirname, ".."));
  if (missingCores(missing, root).length === 0) return { ok: true, missing, installed: missing, error: null };

  const tools = fallbackRoot();
  try {
    fs.mkdirSync(tools, { recursive: true });
  } catch {
    // reported below
  }
  result = installInto(tools);
  const still = missingCores(missing, root);
  const installed = missing.filter((name) => !still.includes(name));
  for (const name of installed) {
    const bin = path.join(tools, "node_modules", CORES[name], CORE_BIN[name]);
    if (fs.existsSync(bin)) process.env[CORE_ENV[name]] = bin;
  }
  const unresolved = missingCores(missing, root);
  if (unresolved.length === 0) return { ok: true, missing, installed, error: null };
  const detail = (result && (result.stderr || result.stdout) || "").trim().split("\n").slice(-2).join(" ");
  const local = path.resolve(import.meta.dirname, "..").split(path.sep).includes("node_modules");
  return {
    ok: false,
    missing: unresolved,
    installed,
    error: (detail || (result && result.error ? result.error.message : "npm install failed"))
      + (local ? "; this is a local install — run npx -y @d86e/hive or npm i -g @d86e/hive" : ""),
  };
}
