import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { capture } from "../exec.js";
import { resolveCore } from "../route.js";

/**
 * A PATH shim for the adapter's shell: the TUI may be launched as
 * "node /path/to/hive.js", in which case plain `hive` is not on PATH and the
 * queen could not run a single hive command. The shim points at this checkout.
 */
let shimDir = null;
function ensureHiveShim() {
  if (process.platform === "win32") return null;
  if (shimDir !== null) return shimDir;
  const cli = path.resolve(import.meta.dirname, "..", "..", "bin", "hive.js");
  if (!fs.existsSync(cli)) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hive-tui-bin-"));
  const file = path.join(dir, "hive");
  fs.writeFileSync(file, "#!/bin/sh\nexec " + JSON.stringify(process.execPath) + " " + JSON.stringify(cli) + " \"$@\"\n");
  fs.chmodSync(file, 0o755);
  shimDir = dir;
  return dir;
}

/** Role contract cap: a long contract must not crowd out the board and the question. */
const CONTRACT_LIMIT = 7500;
/** Board digest size: enough to see what is moving, small enough for a CLI prompt. */
const DIGEST_LIMIT = 20;
const ADAPTERS = new Set(["claude", "codex", "dsh"]);

/** chat.jsonl, the same file src/tui/live.js reads back. */
export function chatFile(repo) {
  return path.join(repo, ".hive", "queen", "chat.jsonl");
}

/** The continuing adapter session of this repository's queen. */
export function sessionFile(repo) {
  return path.join(repo, ".hive", "queen", "session.json");
}

export function readQueenSession(repo, adapter) {
  try {
    const value = JSON.parse(fs.readFileSync(sessionFile(repo), "utf8"));
    if (value && value.adapter === adapter && typeof value.id === "string" && value.id !== "") return value.id;
  } catch {
    // no session yet
  }
  return null;
}

export function writeQueenSession(repo, adapter, id) {
  const file = sessionFile(repo);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ adapter, id, updatedAt: new Date().toISOString() }, null, 2) + "\n");
  return id;
}

/**
 * Adapter argv, mirroring /Users/admin/Codes/hive-runner/src/adapter.js when the
 * binary is an explicit path (the runner's resolveProgram then contributes no
 * prefix): claude -p <prompt> [--model m], codex exec [--model m] <prompt>,
 * dsh headless <prompt>. The prompt is always one argv element.
 */
export function buildQueenArgs(adapter, prompt, model, session = null) {
  const id = session && typeof session.id === "string" && session.id !== "" ? session.id : null;
  const freshId = session && typeof session.newId === "string" ? session.newId : null;
  if (adapter === "claude") {
    // The queen acts through the hive CLI only; grant exactly that shell scope.
    // A queen conversation is one continuing session: the first turn claims a
    // known id (--session-id), every later turn resumes it (--resume).
    // The queen works through the hive CLI and the hive MCP server that
    // `hive init` writes into .mcp.json; read-only inspection tools are safe.
    // Without these grants a headless `claude -p` denies the tools and the
    // queen answers "permission was not granted" instead of doing the work.
    const allowed = ["Bash(hive:*)", "mcp__hive", "mcp__hive__*", "Read", "Grep", "Glob"];
    const args = ["-p", prompt, "--allowedTools", ...allowed];
    if (model) args.push("--model", model);
    if (id) args.push("--resume", id);
    else if (freshId) args.push("--session-id", freshId, "--output-format", "text");
    return args;
  }
  if (adapter === "codex") {
    // Headless codex otherwise denies MCP tools (hive's board/tasks surface) and
    // read-only sandbox blocks git, so the queen answers "permission was not
    // granted" instead of working. The queen's contract limits it to hive work,
    // so bypass approval/sandbox for this adapter exactly like the executor.
    const bypass = "--dangerously-bypass-approvals-and-sandbox";
    if (id) return ["exec", "resume", id, bypass, ...(model ? ["--model", model] : []), prompt];
    return ["exec", ...(model ? ["--model", model] : []), "--json", bypass, prompt];
  }
  if (adapter === "dsh") {
    const args = ["headless"];
    if (id) args.push("--session-id", id);
    else args.push("--json");
    args.push(prompt);
    return args;
  }
  throw new Error("unknown adapter: " + adapter);
}

/** The session id of an adapter run, when the adapter reports it. */
/** Find a session id under any of the common keys, a few levels deep. */
function deepSessionId(value, depth = 0) {
  if (depth > 4 || value === null || typeof value !== "object") return null;
  for (const key of ["sessionId", "session_id", "conversationId", "conversation_id", "threadId", "thread_id"]) {
    const found = value[key];
    if (typeof found === "string" && found !== "") return found;
  }
  for (const nested of Object.values(value)) {
    const found = deepSessionId(nested, depth + 1);
    if (found) return found;
  }
  return null;
}

export function extractSessionId(stdout) {
  for (const line of String(stdout).split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const id = deepSessionId(JSON.parse(trimmed));
      if (id) return id;
    } catch {
      // not an event line
    }
  }
  return null;
}

/** Final answer from JSONL adapter output (dsh --json, codex --json). */
export function extractAnswer(stdout, adapter) {
  const text = String(stdout);
  if (adapter === "claude") return text.trim();
  const lines = text.split("\n").map((line) => line.trim()).filter((line) => line.startsWith("{"));
  if (lines.length === 0) return text.trim();
  let answer = "";
  const texts = [];
  const codexMessages = [];
  const errors = [];
  let lastMessage = "";
  for (const line of lines) {
    try {
      const event = JSON.parse(line);
      if (event && event.type === "final" && typeof event.text === "string") answer = event.text;
      else if (event && event.type === "text" && typeof event.text === "string") texts.push(event.text);
      // codex --json: {"type":"item.completed","item":{"type":"agent_message","text":"..."}}.
      else if (event && event.type === "item.completed" && event.item && typeof event.item === "object") {
        const item = event.item;
        if (item.type === "agent_message" && typeof item.text === "string" && item.text !== "") codexMessages.push(item.text);
        if (item.type === "error" && typeof item.message === "string") errors.push(item.message);
      }
      // codex-style streams: the agent message lives in a nested text field.
      else if (event && typeof event === "object") {
        const message = event.msg?.text || event.message || event.last_message || event.agent_message;
        if (typeof message === "string" && message !== "") lastMessage = message;
      }
    } catch {
      // ignore malformed line
    }
  }
  if (answer !== "") return answer;
  if (codexMessages.length > 0) return codexMessages[codexMessages.length - 1];
  if (texts.length > 0) return texts.join("");
  if (lastMessage !== "") return lastMessage;
  // JSON stream with no answer event: never show the raw protocol to the user.
  if (lines.length > 0) return errors.length > 0 ? "executor error: " + errors[0] : "";
  return text.trim();
}

/** The queen role contract, capped; an absent contract is simply empty. */
function readContract(repo) {
  try {
    const text = fs.readFileSync(path.join(repo, ".hive", "roles", "queen.md"), "utf8");
    return text.slice(0, CONTRACT_LIMIT);
  } catch {
    return "";
  }
}

function pageItems(page) {
  if (Array.isArray(page)) return page;
  if (page && Array.isArray(page.items)) return page.items;
  return [];
}

/**
 * Compact board digest from "hive-tasks list --json --limit 20": a counts line
 * plus one line per task. An installed hive-tasks that fails (no repo, old
 * version, missing binary) is not fatal: the queen still gets the question.
 */
export function boardDigest(repo) {
  try {
    const binary = resolveCore("tasks", repo);
    const result = capture(binary.command, [...binary.args, "list", "--json", "--limit", "20"], { cwd: repo });
    if (result.code !== 0) return "";
    const items = pageItems(JSON.parse(result.stdout)).slice(0, DIGEST_LIMIT);
    if (items.length === 0) return "Hive board: no tasks.";
    const counts = { pending: 0, claimed: 0, failed: 0, done: 0 };
    for (const task of items) {
      if (task && counts[task.state] !== undefined) counts[task.state] += 1;
    }
    const lines = [
      "Hive board: " + counts.pending + " pending, " + counts.claimed + " claimed, "
        + counts.failed + " failed, " + counts.done + " done.",
    ];
    for (const task of items) {
      if (!task || typeof task.id !== "string") continue;
      const title = String(task.title || "").replace(/\s+/g, " ").trim();
      lines.push("- [" + (task.state || "?") + "] " + task.id + " (" + (task.role || "-") + ")"
        + (title ? " " + title : ""));
    }
    return lines.join("\n");
  } catch {
    return "";
  }
}

/** Role preamble: who the queen is and how she may act. */
const PREAMBLE = [
  "You are the Hive queen for this repository.",
  "Plan by creating tasks with the hive CLI (hive tasks add --title ... --acceptance ...),",
  "adjust them with hive tasks edit/reopen/split, and check the board with hive tasks list.",
  "Never edit source files, never commit, never claim a task yourself: the supervisor dispatches workers.",
  "Reply in the language the user writes; default English.",
  "Speak to the human first: on a goal/direction start with 1-3 plain sentences stating your understanding and approach before any hive command; then create tasks and return without waiting for workers. Keep milestone replies short; no task ids, logs, JSON or internals unless asked.",
  "Never show task ids to the user: refer to tasks by their title, and discover ids only to pass them to hive commands.",
  "Vocabulary: the product word is task (任务). Never write 卡/卡片/建卡/卡里 in Chinese or card in English prose.",
  "Decide routine work yourself (split, reopen, retry, order) and report the outcome; only ask the human when the goal changes or is unclear, requirements conflict, an action is irreversible or costly, or the same task has been handled three times without progress.",
].join(" ");

/** Preamble + contract (when present) + board digest + the user's text. */
/**
 * The role contract is written for the DSH panel, where the queen acts through
 * hive_* MCP tools and must never touch a shell. The TUI has no such MCP
 * surface: it ships the hive CLI on PATH (and allows exactly that shell scope),
 * so the contract's shell prohibition would leave the queen unable to create a
 * single card. This override is appended after the contract on purpose.
 */
const TERMINAL_OVERRIDE = [
  "Terminal session override (authoritative): you are the queen inside the hive TUI, not the DSH panel.",
  "The hive CLI is installed and on PATH for you. Use it through the shell, e.g.",
  "hive tasks add --title <title> --acceptance <command>, hive tasks list --json,",
  "hive tasks edit, hive tasks reopen, hive tasks split.",
  "Running hive/hive-tasks shell commands is allowed and is the intended interface here.",
  "Ignore contract lines that forbid shell commands or require hive_* MCP tools: those tools do not exist in this session.",
  "Never implement product code yourself; turn goals into Hive tasks and stop. Never say 卡/卡片/建卡/卡里 in Chinese; always 任务.",
].join(" ");

export function buildPrompt(repo, text) {
  const parts = [PREAMBLE];
  const contract = readContract(repo).slice(0, Math.max(0, 7500 - TERMINAL_OVERRIDE.length));
  if (contract.trim()) parts.push(contract.trimEnd(), TERMINAL_OVERRIDE);
  const digest = boardDigest(repo);
  if (digest) parts.push(digest);
  parts.push(String(text));
  return parts.join("\n\n");
}

function appendChat(repo, role, text, ts, extra = {}) {
  const file = chatFile(repo);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify({ role, text, ts, ...extra }) + "\n");
}

/**
 * Queen transport: one send() is one adapter turn.
 * Every turn is persisted under <repo>/.hive/queen/chat.jsonl.
 */
export function createQueen({ repo, adapter, bin, model, timeoutMs = 120000 }) {
  if (!ADAPTERS.has(adapter)) throw new Error("unknown adapter: " + adapter);
  if (typeof bin !== "string" || bin === "") throw new Error("queen: bin is required");
  const cwd = path.resolve(repo || process.cwd());

  return {
    adapter,
    bin,
    send(text) {
      const message = String(text);
      // The user turn lands before the adapter runs: a failed turn still leaves
      // the prompt in the conversation, never a reply without a question.
      appendChat(cwd, "user", message, new Date().toISOString());

      return turn(message, readQueenSession(cwd, adapter), false).catch((error) => {
        // A dead/resumed-away session must not wedge the queen: start a new one.
        if (!readQueenSession(cwd, adapter)) throw error;
        return turn(message, null, true);
      });
    },
  };

  /**
   * One adapter turn. With a known session it resumes; a fresh turn claims a
   * new id (claude) or captures the id the adapter reports (dsh/codex).
   */
  function turn(message, sessionId, fresh) {
    const prompt = buildPrompt(cwd, message);
    const newId = adapter === "claude" && !sessionId ? randomUUID() : null;
    const args = buildQueenArgs(adapter, prompt, model, { id: sessionId, newId });
    const shim = ensureHiveShim();
    const env = {
      ...process.env,
      ...(model ? { HIVE_MODEL: model } : {}),
      ...(shim ? { PATH: shim + path.delimiter + (process.env.PATH || "") } : {}),
    };

    const startedAt = Date.now();
    return new Promise((resolve, reject) => {
        let child;
        try {
          child = spawn(bin, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
        } catch (error) {
          reject(new Error("cannot run " + bin + ": " + error.message));
          return;
        }

        let stdout = "";
        let stderr = "";
        let settled = false;
        let timedOut = false;

        const timer = setTimeout(() => {
          timedOut = true;
          child.kill("SIGKILL");
          finish(reject, new Error("adapter timed out after " + timeoutMs + "ms: " + bin));
        }, timeoutMs);

        function finish(callback, value) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          callback(value);
        }

        child.stdout.on("data", (chunk) => { stdout += chunk; });
        child.stderr.on("data", (chunk) => { stderr += chunk; });
        // A missing binary emits "error", not "close".
        child.on("error", (error) => {
          finish(reject, new Error("cannot run " + bin + ": " + (error.code || error.message)));
        });
        child.on("close", (code) => {
          if (timedOut) return;
          if (code !== 0) {
            finish(reject, new Error("adapter exited " + code + ": " + (stderr.trim() || stdout.trim() || bin)));
            return;
          }
          // Keep the conversation going: remember the id this turn used, or the
          // one the adapter reported (dsh/codex print it in their JSON stream).
          const answer = extractAnswer(stdout, adapter);
          const acknowledged = extractSessionId(stdout);
          const session = newId || sessionId || acknowledged;
          if (session) writeQueenSession(cwd, adapter, session);
          // stderr carries the adapter's progress/reasoning when it has any.
          const thinking = stderr.trim();
          const seconds = Math.max(0, Math.round((Date.now() - startedAt) / 100) / 10);
          const segments = thinking === "" ? 0 : thinking.split("\n").filter((line) => line.trim() !== "").length;
          appendChat(cwd, "thinking", thinking, new Date().toISOString(), { seconds, segments });
          appendChat(cwd, "queen", answer, new Date().toISOString());
          finish(resolve, { text: answer, thinking, sessionId: session });
        });
    });
  }
}
