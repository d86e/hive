import fs from "node:fs";
import path from "node:path";

/** Queen transport preference: claude, then codex, then dsh. */
export const ADAPTER_ORDER = ["claude", "codex", "dsh"];

/** Env override per adapter: HIVE_CLAUDE_BIN, HIVE_CODEX_BIN, HIVE_DSH_BIN. */
export function envKey(adapter) {
  return "HIVE_" + adapter.toUpperCase() + "_BIN";
}

function executableIn(dir, name) {
  const exts = process.platform === "win32"
    ? (process.env.PATHEXT || ".EXE;.CMD;.BAT").split(";").filter(Boolean)
    : [""];
  for (const ext of exts) {
    const file = path.join(dir, name + ext);
    try {
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile()) return file;
    } catch {
      // not here
    }
  }
  return null;
}

/** which(bin) semantics: first executable match on PATH. */
function which(bin, env) {
  const dirs = String(env.PATH || "").split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const found = executableIn(dir, bin);
    if (found) return found;
  }
  return null;
}

/**
 * Resolve the queen adapter: an explicit HIVE_*_BIN override first, then
 * `which claude`, `which codex`, `which dsh` in that order.
 * Returns { adapter, path, source } or null when nothing is installed.
 */
export function findAdapter({ env = process.env } = {}) {
  for (const adapter of ADAPTER_ORDER) {
    const override = env[envKey(adapter)];
    if (override) return { adapter, path: override, source: "env" };
    const found = which(adapter, env);
    if (found) return { adapter, path: found, source: "path" };
  }
  return null;
}

/** One status-bar label plus the fix when nothing was found. */
export function adapterStatus(found) {
  if (found) return { label: found.adapter, hint: found.path };
  return {
    label: "no adapter",
    hint: "install claude or codex, or set HIVE_CLAUDE_BIN / HIVE_CODEX_BIN",
  };
}
