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

/** The adapter the user chose, when they chose one. */
export function getPreferredAdapter(repo) {
  const config = repo ? readAdapterConfig(repo) : {};
  const value = config.preferred;
  return typeof value === "string" && ADAPTER_ORDER.includes(value) ? value : null;
}

export function setPreferredAdapter(repo, adapter) {
  if (!ADAPTER_ORDER.includes(adapter)) throw new Error("unknown adapter: " + adapter);
  const config = readAdapterConfig(repo);
  config.preferred = adapter;
  fs.mkdirSync(path.dirname(configFile(repo)), { recursive: true });
  fs.writeFileSync(configFile(repo), JSON.stringify(config, null, 2) + "\n");
  return adapter;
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
  // An explicit choice wins over the default claude → codex → dsh order.
  const preferred = getPreferredAdapter(repo);
  const order = preferred ? [preferred, ...ADAPTER_ORDER.filter((name) => name !== preferred)] : ADAPTER_ORDER;
  for (const adapter of order) {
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

/** Locations a user-installed CLI commonly lands in, beyond PATH. */
export function candidateDirs(env = process.env) {
  // Explicit list wins: tests and locked-down machines can restrict the search
  // to exactly these directories instead of every well-known install prefix.
  if (typeof env.HIVE_ADAPTER_DIRS === "string" && env.HIVE_ADAPTER_DIRS !== "") {
    return env.HIVE_ADAPTER_DIRS.split(":").filter((dir) => dir !== "" && dir !== ".");
  }
  const home = env.HOME || env.USERPROFILE || "";
  const dirs = [
    path.join(home, ".local", "bin"),
    path.join(home, ".npm-global", "bin"),
    path.join(home, ".bun", "bin"),
    path.join(home, ".local", "share", "pnpm"),
    path.join(home, "Library", "pnpm"),
    path.join(home, ".claude", "local"),
    path.join(home, ".codex", "bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
  ];
  if (env.npm_config_prefix) dirs.push(path.join(env.npm_config_prefix, "bin"));
  for (const overridden of ["HIVE_CLAUDE_BIN", "HIVE_CODEX_BIN", "HIVE_DSH_BIN"]) {
    const value = env[overridden];
    if (typeof value === "string" && value !== "") dirs.unshift(path.dirname(value));
  }
  return dirs.filter((dir) => dir !== "" && dir !== ".");
}

/**
 * Thorough search used before the queen UI starts: saved config, env, PATH,
 * then the usual install prefixes (npm -g, bun, pnpm, homebrew, ~/.local/bin).
 */
/** Resolve one named adapter: saved config, env override, then PATH. */
export function findNamedAdapter(name, { env = process.env, repo } = {}) {
  const config = repo ? readAdapterConfig(repo) : {};
  const configured = config[name];
  if (typeof configured === "string" && configured && isExecutable(configured)) {
    return { adapter: name, path: configured, source: "config" };
  }
  const override = env[envKey(name)];
  if (override) return { adapter: name, path: override, source: "env" };
  const found = which(name, env);
  if (found) return { adapter: name, path: found, source: "path" };
  return null;
}

export function deepSearchAdapter({ repo, adapter = null, env = process.env } = {}) {
  const saved = adapter ? findNamedAdapter(adapter, { env, repo }) : findAdapter({ env, repo });
  if (saved) return saved;
  const preferred = repo ? getPreferredAdapter(repo) : null;
  const names = adapter
    ? [adapter]
    : (preferred ? [preferred, ...ADAPTER_ORDER.filter((name) => name !== preferred)] : ADAPTER_ORDER);
  for (const name of names) {
    for (const dir of candidateDirs(env)) {
      const found = executableIn(dir, name);
      if (found) return { adapter: name, path: found, source: "search" };
    }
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
