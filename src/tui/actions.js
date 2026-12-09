import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/** The hive CLI this TUI was started from. */
export function cliPath() {
  return path.resolve(import.meta.dirname, "..", "..", "bin", "hive.js");
}

/** Split a command tail into argv, honouring simple quotes. */
export function splitArgs(line) {
  const out = [];
  let current = "";
  let quote = null;
  for (const ch of String(line ?? "")) {
    if (quote !== null) {
      if (ch === quote) quote = null;
      else current += ch;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (/\s/.test(ch)) {
      if (current !== "") { out.push(current); current = ""; }
      continue;
    }
    current += ch;
  }
  if (current !== "") out.push(current);
  return out;
}

/** Run one hive subcommand; resolves with the captured output, never throws. */
export function runHive(repo, argv, { timeoutMs = 120000 } = {}) {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let child;
    try {
      child = spawn(process.execPath, [cliPath(), ...argv], {
        cwd: repo,
        env: process.env,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      resolve({ code: null, stdout, stderr: String(error.message) });
      return;
    }
    const timer = setTimeout(() => {
      try { child.kill("SIGTERM"); } catch { /* gone */ }
      resolve({ code: null, stdout, stderr: stderr + "\n(timed out after " + timeoutMs + "ms)" });
    }, timeoutMs);
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk) => { stdout += chunk; });
    child.stderr?.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ code: null, stdout, stderr: String(error.message) });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

/**
 * Picker entries in board order (pending, claimed, done, failed): a header per
 * non-empty state followed by its cards. Selection skips the headers.
 */
export function groupTasks(tasks, labels, limit = 60, states = null) {
  const order = states && states.length ? states : ["pending", "claimed", "done", "failed"];
  const buckets = { pending: [], claimed: [], done: [], failed: [] };
  for (const task of Array.isArray(tasks) ? tasks : []) {
    if (buckets[task.state] && order.includes(task.state)) buckets[task.state].push(task);
  }
  const entries = [];
  for (const state of order) {
    const list = buckets[state];
    if (list.length === 0) continue;
    entries.push({ kind: "header", state, text: (labels[state] || state) + " " + list.length });
    for (const task of list) {
      if (entries.filter((entry) => entry.kind === "task").length >= limit) break;
      entries.push({ kind: "task", state, task });
    }
  }
  return entries;
}

/** First selectable index (skip headers). */
export function firstSelectable(entries, from = 0, step = 1) {
  for (let i = from; i >= 0 && i < entries.length; i += step) {
    if (entries[i].kind === "task") return i;
  }
  return -1;
}

/** Move to the next selectable entry, skipping headers. */
export function nextSelectable(entries, from, step) {
  for (let i = from + step; i >= 0 && i < entries.length; i += step) {
    if (entries[i].kind === "task") return i;
  }
  return from;
}

/** npm package that ships each executor CLI, for the install option. */
export const EXECUTOR_PACKAGES = {
  claude: "@anthropic-ai/claude-code",
  codex: "@openai/codex",
  dsh: "@deepseek-ai/dsh",
};

/** Install one executor CLI globally; resolves with the captured output. */
export function installExecutor(name, { timeoutMs = 300000 } = {}) {
  const pkg = EXECUTOR_PACKAGES[name];
  if (!pkg) return Promise.resolve({ code: 1, output: "unknown executor: " + name });
  return new Promise((resolve) => {
    const npm = process.platform === "win32" ? "npm.cmd" : "npm";
    let output = "";
    let child;
    try {
      child = spawn(npm, ["install", "-g", pkg], { stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) {
      resolve({ code: 1, output: String(error.message) });
      return;
    }
    const timer = setTimeout(() => {
      try { child.kill("SIGTERM"); } catch { /* gone */ }
      resolve({ code: null, output: output + "\n(timed out)" });
    }, timeoutMs);
    child.stdout?.on("data", (chunk) => { output += chunk; });
    child.stderr?.on("data", (chunk) => { output += chunk; });
    child.on("error", (error) => { clearTimeout(timer); resolve({ code: 1, output: String(error.message) }); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, output }); });
  });
}

/** Find one card by exact id or by a unique title fragment. */
export function findTask(tasks, needle) {
  const query = String(needle ?? "").trim().toLowerCase();
  if (query === "") return { kind: "none" };
  const list = Array.isArray(tasks) ? tasks : [];
  const exact = list.find((task) => String(task.id).toLowerCase() === query);
  if (exact) return { kind: "one", task: exact };
  const matches = list.filter((task) => String(task.title ?? "").toLowerCase().includes(query));
  if (matches.length === 1) return { kind: "one", task: matches[0] };
  if (matches.length > 1) return { kind: "many", tasks: matches };
  return { kind: "none" };
}

function limitsFile(repo) {
  return path.join(repo, ".hive", "limits.json");
}

export function readLimits(repo) {
  try {
    const value = JSON.parse(fs.readFileSync(limitsFile(repo), "utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

/** Persist one role cap (the file the supervisor and the DSH panel share). */
export function setLimit(repo, role, value) {
  const limits = readLimits(repo);
  limits[role] = value;
  fs.mkdirSync(path.dirname(limitsFile(repo)), { recursive: true });
  fs.writeFileSync(limitsFile(repo), JSON.stringify(limits, null, 2) + "\n");
  return limits;
}

function pauseFile(repo) {
  return path.join(repo, ".hive", "supervise", "paused.json");
}

/** Pause or resume dispatch through the marker the supervisor reads. */
export function setPaused(repo, paused, reason) {
  if (!paused) {
    try { fs.unlinkSync(pauseFile(repo)); } catch { /* already running */ }
    return { paused: false };
  }
  const value = { paused: true, reason: String(reason ?? ""), at: new Date().toISOString() };
  fs.mkdirSync(path.dirname(pauseFile(repo)), { recursive: true });
  fs.writeFileSync(pauseFile(repo), JSON.stringify(value, null, 2) + "\n");
  return value;
}
