import fs from "node:fs";
import path from "node:path";
import { capture } from "../exec.js";
import { resolveCore } from "../route.js";
import { extractAnswer } from "./queen.js";

const MINUTE = 60000;
const HOUR = 3600000;
const DAY = 86400000;

/** Compact age ("8s", "12m", "2h", "3d") for a timestamp. */
export function relativeAge(iso, now = Date.now()) {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return "";
  const delta = Math.max(0, now - at);
  if (delta < MINUTE) return Math.round(delta / 1000) + "s";
  if (delta < HOUR) return Math.round(delta / MINUTE) + "m";
  if (delta < DAY) return Math.round(delta / HOUR) + "h";
  return Math.round(delta / DAY) + "d";
}

export function mapTask(task, now = Date.now()) {
  return {
    id: task.id,
    role: task.role || "-",
    state: task.state,
    title: task.title || "",
    age: relativeAge(task.stateChangedAt || task.updatedAt || task.createdAt, now),
  };
}

function clockOf(iso) {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return "--:--";
  return new Date(at).toISOString().slice(11, 16);
}

/** Last `limit` events from .hive/events.jsonl, oldest first. */
export function readEvents(repo, limit = 20) {
  const file = path.join(repo, ".hive", "events.jsonl");
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    return [];
  }
  const lines = raw.split("\n").filter(Boolean).slice(-limit);
  const events = [];
  for (const line of lines) {
    try {
      const event = JSON.parse(line);
      // The user-facing event line never shows a task id: names only.
      const text = [event.reason || event.action || ""].filter(Boolean).join(" ");
      events.push({ ts: clockOf(event.ts), kind: event.kind || "event", text });
    } catch {
      // a torn line is not worth failing the frame
    }
  }
  return events;
}

/** Queen conversation persisted by earlier sessions. */
/**
 * Chat history written by older versions may contain a raw adapter protocol
 * stream (codex/dsh JSONL) as one queen message. Unwrap it on load so an
 * upgraded TUI never shows that JSON again.
 */
function unwrapLegacyAnswer(text) {
  const value = String(text ?? "");
  const trimmed = value.trim();
  if (!trimmed.startsWith("{") || !trimmed.includes('"type"')) return null;
  try {
    const answer = extractAnswer(trimmed, "codex");
    if (typeof answer !== "string" || answer === "" || answer === trimmed) return null;
    if (answer.trim().startsWith("{")) return null;
    return answer;
  } catch {
    return null;
  }
}

export function readChat(repo, limit = 40) {
  const file = path.join(repo, ".hive", "queen", "chat.jsonl");
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    return [];
  }
  const chat = [];
  for (const line of raw.split("\n").filter(Boolean).slice(-limit)) {
    try {
      const entry = JSON.parse(line);
      if (typeof entry.text !== "string") continue;
      if (entry.role === "queen") {
        const unwrapped = unwrapLegacyAnswer(entry.text);
        if (unwrapped !== null) entry.text = unwrapped;
      }
      chat.push(entry);
    } catch {
      // skip
    }
  }
  return chat;
}

function taskCommand(repo, args) {
  const binary = resolveCore("tasks", repo);
  const result = capture(binary.command, [...binary.args, ...args], { cwd: repo });
  if (result.code !== 0) throw new Error((result.stderr || result.stdout || "hive-tasks failed").trim());
  return JSON.parse(result.stdout);
}

function readHeartbeat(repo) {
  try {
    return JSON.parse(fs.readFileSync(path.join(repo, ".hive", "supervise", "heartbeat.json"), "utf8"));
  } catch {
    return null;
  }
}

/**
 * Live frame state: board counts + newest cards + events + chat.
 * Throws when the task store cannot be read (the caller reports it).
 */
function pageItems(page) {
  return Array.isArray(page) ? page : page.items || [];
}

/** counts --json when the installed hive-tasks has it; otherwise count a full page. */
function readBoard(repo, limit) {
  let counts = null;
  try {
    counts = taskCommand(repo, ["counts", "--json"]);
  } catch {
    counts = null;
  }
  const page = pageItems(taskCommand(repo, ["list", "--json", "--limit", String(limit)]));
  if (counts && counts.byState) {
    return { byState: counts.byState, total: counts.total ?? page.length, items: page };
  }
  const all = pageItems(taskCommand(repo, ["list", "--json", "--limit", "500"]));
  const byState = { pending: 0, claimed: 0, failed: 0, done: 0 };
  for (const task of all) if (byState[task.state] !== undefined) byState[task.state] += 1;
  return { byState, total: all.length, items: page.length > 0 ? page : all.slice(0, limit) };
}

export function loadLiveState(repo, { limit = 20, now = Date.now() } = {}) {
  const board = readBoard(repo, limit);
  // Newest state change first: the preview is "what moved last", independent of
  // whichever order the installed hive-tasks returns.
  const newest = board.items
    .filter((task) => task && typeof task.id === "string" && ["pending", "claimed", "done", "failed"].includes(task.state))
    .sort((a, b) =>
      String(b.stateChangedAt || b.updatedAt || "").localeCompare(String(a.stateChangedAt || a.updatedAt || "")));
  const tasks = newest.map((task) => mapTask(task, now));
  const heartbeat = readHeartbeat(repo);
  const events = readEvents(repo);
  // Oldest still-pending card, for the "oldest" stat in the top bar.
  let oldestPending = null;
  for (const task of board.items) {
    if (!task || task.state !== "pending") continue;
    const at = task.createdAt || task.stateChangedAt;
    if (typeof at !== "string") continue;
    if (oldestPending === null || at < oldestPending) oldestPending = at;
  }
  const state = {
    repo: path.basename(repo) || repo,
    counts: {
      pending: board.byState.pending ?? 0,
      claimed: board.byState.claimed ?? 0,
      failed: board.byState.failed ?? 0,
      done: board.byState.done ?? 0,
    },
    tasks,
    more: Math.max(0, board.byState.pending + board.byState.claimed + board.byState.failed + board.byState.done - tasks.length),
    chat: readChat(repo),
    events,
    status: {
      state: heartbeat?.state === "running" ? "running" : "idle",
      round: heartbeat?.round ?? null,
      since: heartbeat?.at ? relativeAge(heartbeat.at, now) : "",
      queue: board.byState.pending ?? 0,
      coder: heartbeat?.roles?.coder ? heartbeat.roles.coder : "-",
      tester: heartbeat?.roles?.tester ? heartbeat.roles.tester : "-",
      anomalies: heartbeat?.anomalies ?? 0,
      oldestPending,
      adapter: null,
    },
  };
  return state;
}
