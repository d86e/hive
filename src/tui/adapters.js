import fs from "node:fs";
import path from "node:path";

/** Queen/worker transport preference: claude, then codex, then dsh. */
export const ADAPTER_ORDER = ["claude", "codex", "dsh"];

/** npm package that installs each CLI, for /install. */
export const INSTALL_PACKAGES = {
  claude: "@anthropic-ai/claude-code",
  codex: "@openai/codex",
  dsh: "@deepseek-ai/dsh",
};

/** Env override per adapter: HIVE_CLAUDE_BIN, HIVE_CODEX_BIN, HIVE_DSH_BIN. */
export function envKey(adapter) {
  return "HIVE_" + adapter.toUpperCase() + "_BIN";
}

/** Per-repository adapter paths, kept beside the rest of the local state. */
export function configFile(repo) {
  return path.join(repo, ".hive", "adapters.json");
}

export function readAdapterConfig(repo) {
  try {
    const value = JSON.parse(fs.readFileSync(configFile(repo), "utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

/** Remember an adapter path so the next hive run finds it without env vars. */
export function setAdapter(repo, adapter, bin) {
  const config = readAdapterConfig(repo);
  config[adapter] = bin;
  fs.mkdirSync(path.dirname(configFile(repo)), { recursive: true });
  fs.writeFileSync(configFile(repo), JSON.stringify(config, null, 2) + "\n");
  return config;
}

export function isExecutable(file) {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function executableIn(dir, name) {
  const exts = process.platform === "win32"
    ? (process.env.PATHEXT || ".EXE;.CMD;.BAT").split(";").filter(Boolean)
    : [""];
  for (const ext of exts) {
    const file = path.join(dir, name + ext);
    if (isExecutable(file)) return file;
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
 * Resolve the queen adapter: a saved .hive/adapters.json path first, then an
 * explicit HIVE_*_BIN, then `which claude`, `which codex`, `which dsh`.
 */
export function findAdapter({ env = process.env, repo } = {}) {
  const config = repo ? readAdapterConfig(repo) : {};
  for (const adapter of ADAPTER_ORDER) {
    const configured = config[adapter];
    if (typeof configured === "string" && configured && isExecutable(configured)) {
      return { adapter, path: configured, source: "config" };
    }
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
