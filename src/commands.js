import fs from "node:fs";
import path from "node:path";
import { capture } from "./exec.js";
import { coreInfo, resolveCore } from "./route.js";

/**
 * Host-agnostic wrappers around the Hive CLIs plus the small local state files
 * that no CLI owns yet. Every function returns { code, stdout, stderr } so the
 * CLI can print the streams and the MCP server can turn the same call into a
 * tool result without going through argv.
 *
 * Local state, with the exact mechanism documented for other hosts:
 *   .hive/events.jsonl                 append-only event log, one JSON object per
 *                                      line; this package appends arch_review and
 *                                      queen_intervention events that no CLI owns.
 *   .hive/anomalies.jsonl              one JSON object per line; the newest record
 *                                      for an id wins, so ack only appends.
 *   .hive/supervise/paused.json        the pause marker; its existence with
 *                                      { paused: true } is the pause signal.
 *   .hive/supervise/escalations.jsonl  one record per human escalation.
 *   .hive/supervise/heartbeat.json     written by a resident supervisor, read-only here.
 */

const HIVE_DIR = ".hive";
const SUPERVISE_DIR = path.join(HIVE_DIR, "supervise");
const HEARTBEAT_FILE = path.join(SUPERVISE_DIR, "heartbeat.json");
const PAUSE_FILE = path.join(SUPERVISE_DIR, "paused.json");
const ESCALATIONS_FILE = path.join(SUPERVISE_DIR, "escalations.jsonl");
const ANOMALIES_FILE = path.join(HIVE_DIR, "anomalies.jsonl");
const EVENTS_FILE = path.join(HIVE_DIR, "events.jsonl");

/** hive-tasks verbs this wrapper exposes. */
export const TASKS_ACTIONS = Object.freeze([
  "list", "show", "add", "edit", "split", "supersede", "reopen", "retry", "rm",
]);

/** intervene actions backed by a real CLI (or by a documented local marker). */
export const INTERVENE_ACTIONS = Object.freeze([
  "reopen", "split", "supersede", "retry", "remove", "fail", "reassign", "rebuild",
  "pause", "resume", "escalate", "abort", "guide",
]);

export const SUPERVISE_ACTIONS = Object.freeze(["status", "pause", "resume"]);

function result(code, stdout = "", stderr = "") {
  return { code, stdout, stderr };
}

function failure(message, code = 2) {
  return result(code, "", message.endsWith("\n") ? message : message + "\n");
}

function toArray(value) {
  if (value === undefined || value === null || value === "") return [];
  return Array.isArray(value) ? value : [value];
}

function firstString(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return "";
}

/** The acting agent for an event: HIVE_AGENT when set, else the queen. */
function actorName() {
  return firstString(process.env.HIVE_AGENT, "queen");
}

/**
 * Normalize review findings. The CLI accepts "a;b;c" or a JSON array string; the
 * MCP tool sends a real array. Blank items are dropped so validation is honest.
 */
function findingsList(value) {
  const findings = [];
  const push = (item) => {
    if (typeof item === "string") {
      const text = item.trim();
      if (text !== "") findings.push(text);
    } else if (item !== undefined && item !== null) {
      findings.push(JSON.stringify(item));
    }
  };
  for (const entry of toArray(value)) {
    if (typeof entry !== "string") {
      push(entry);
      continue;
    }
    const text = entry.trim();
    if (text === "") continue;
    if (text.startsWith("[")) {
      try {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed)) {
          for (const item of parsed) push(item);
          continue;
        }
      } catch {
        // Not JSON after all: fall through to the ";" split.
      }
    }
    for (const part of text.split(";")) push(part);
  }
  return findings;
}

function flag(argv, name, value) {
  if (value === undefined || value === null || value === "") return;
  argv.push(name, String(value));
}

function flags(argv, name, values) {
  for (const value of toArray(values)) flag(argv, name, value);
}

/** True when a bare command name resolves on PATH. */
function onPath(command) {
  if (command.includes(path.sep)) return fs.existsSync(command);
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    if (dir && fs.existsSync(path.join(dir, command))) return true;
  }
  return false;
}

/** Resolve one core through route.js and capture its output. */
export function runCore(core, args, { repo = process.cwd() } = {}) {
  const binary = resolveCore(core, repo);
  if (!onPath(binary.command)) {
    const info = coreInfo(core);
    return failure(
      "hive: " + info.pkg + " is not installed or not on PATH; install it with \"npm i -g " + info.pkg +
        "\", or point " + info.env + " at the binary",
      127,
    );
  }
  const out = capture(binary.command, [...binary.args, ...args], { cwd: repo });
  return result(out.code, out.stdout, out.stderr);
}

/** Build the hive-tasks argv for one wrapper action. Returns null on missing input. */
export function tasksArgs(action, input = {}) {
  const id = firstString(input.id, input.card);
  switch (action) {
    case "list": {
      const argv = ["list", "--json"];
      flag(argv, "--state", input.state);
      flag(argv, "--role", input.role);
      flag(argv, "--limit", input.limit);
      flag(argv, "--cursor", input.cursor);
      if (input.includeSuperseded === true) argv.push("--include-superseded");
      return argv;
    }
    case "show": {
      if (!id) return null;
      return ["show", id, "--json"];
    }
    case "add": {
      if (!input.title) return null;
      const argv = ["add"];
      flag(argv, "--title", input.title);
      flag(argv, "--acceptance", input.acceptance);
      if (input.draft === true) argv.push("--draft");
      flag(argv, "--role", input.role);
      flags(argv, "--scope", input.scope);
      flags(argv, "--after", input.after);
      flag(argv, "--review-of", firstString(input.reviewOf, input.review_of));
      flags(argv, "--tag", input.tags ?? input.tag);
      flag(argv, "--priority", input.priority);
      flag(argv, "--goal", input.goal);
      flag(argv, "--effort", input.effort);
      flag(argv, "--model", input.model);
      flag(argv, "--stage", input.stage);
      argv.push("--json");
      return argv;
    }
    case "edit": {
      if (!id) return null;
      const argv = ["edit", id];
      flag(argv, "--title", input.title);
      flag(argv, "--acceptance", input.acceptance);
      flag(argv, "--priority", input.priority);
      flag(argv, "--role", input.role);
      flags(argv, "--scope-add", input.scopeAdd ?? input.scope_add);
      flags(argv, "--scope-remove", input.scopeRemove ?? input.scope_remove);
      if (input.afterSet !== undefined || input.after_set !== undefined) {
        flag(argv, "--after-set", toArray(input.afterSet ?? input.after_set).join(","));
      }
      for (const tag of toArray(input.tags ?? input.tag)) {
        if (typeof tag === "string" && tag !== "") argv.push("--tag", tag);
      }
      if (input.superseded === true) argv.push("--superseded");
      if (input.superseded === false) argv.push("--no-superseded");
      flag(argv, "--effort", input.effort);
      flag(argv, "--model", input.model);
      argv.push("--json");
      return argv;
    }
    case "split": {
      if (!id) return null;
      const into = input.cards ?? input.into;
      if (into === undefined || into === null || into === "") return null;
      const json = typeof into === "string" ? into : JSON.stringify(into);
      const argv = ["split", id, "--into", json];
      if (input.keep === true) argv.push("--keep");
      flag(argv, "--reason", input.reason);
      argv.push("--json");
      return argv;
    }
    case "supersede": {
      if (!id) return null;
      const argv = ["supersede", id];
      flag(argv, "--reason", input.reason);
      flag(argv, "--replaced-by", firstString(input.replacedBy, input.replaced_by));
      argv.push("--json");
      return argv;
    }
    case "reopen": {
      if (!id) return null;
      const argv = ["reopen", id];
      flag(argv, "--reason", input.reason);
      flag(argv, "--agent", input.agent);
      flag(argv, "--stage", input.stage);
      argv.push("--json");
      return argv;
    }
    case "retry": {
      if (!id) return null;
      const argv = ["retry", id];
      flag(argv, "--stage", input.stage);
      argv.push("--json");
      return argv;
    }
    case "rm": {
      if (!id) return null;
      const argv = ["rm", id];
      if (input.force === true) argv.push("--force");
      argv.push("--json");
      return argv;
    }
    default:
      return null;
  }
}

/** tasks.<action> -> hive-tasks. Options are camelCase in the tool surface. */
export function tasks(action, input = {}, { repo = process.cwd() } = {}) {
  if (!TASKS_ACTIONS.includes(action)) return failure("hive: unknown tasks action: " + action);
  const argv = tasksArgs(action, input);
  if (!argv) return failure("hive: tasks " + action + " is missing required arguments");
  return runCore("tasks", argv, { repo });
}

function step(args) {
  return { args, result: null };
}

/** Run task-backed intervention steps in order, stopping at the first failure. */
function runSteps(steps, repo) {
  for (const entry of steps) {
    entry.result = runCore("tasks", entry.args, { repo });
    if (entry.result.code !== 0) return entry.result.code;
  }
  return 0;
}

function writePause(repo, reason) {
  const file = path.join(repo, PAUSE_FILE);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const body = { paused: true, reason: reason || "", at: new Date().toISOString(), by: "hive" };
    fs.writeFileSync(file, JSON.stringify(body, null, 2) + "\n");
    return result(0, JSON.stringify({ paused: true, file: PAUSE_FILE, ...body }, null, 2) + "\n");
  } catch (error) {
    return failure("hive: cannot write " + PAUSE_FILE + ": " + error.message);
  }
}

function clearPause(repo) {
  const file = path.join(repo, PAUSE_FILE);
  try {
    if (fs.existsSync(file)) fs.rmSync(file, { force: true });
    return result(0, JSON.stringify({ paused: false, file: PAUSE_FILE }, null, 2) + "\n");
  } catch (error) {
    return failure("hive: cannot remove " + PAUSE_FILE + ": " + error.message);
  }
}

function appendJsonl(repo, relative, record) {
  const file = path.join(repo, relative);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), ...record }) + "\n");
    return null;
  } catch (error) {
    return "hive: cannot append " + relative + ": " + error.message;
  }
}

/**
 * Append one event to .hive/events.jsonl. The event schema is ts (not at):
 * every reader of the log keys on it, so a second timestamp would be noise.
 */
function appendEvent(repo, record) {
  const file = path.join(repo, EVENTS_FILE);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify({ ts: new Date().toISOString(), ...record }) + "\n");
    return null;
  } catch (error) {
    return "hive: cannot append " + EVENTS_FILE + ": " + error.message;
  }
}

/**
 * intervene — the queen's remediation surface. The DSH host owns the same tools
 * in dsh-hive-runner; this is the host-agnostic equivalent. Task mutations go
 * through hive-tasks (which appends its own task_* events); pause/resume use the
 * documented marker; escalate, abort and guide append local events.
 *
 * abort is recorded only: a CLI has no channel into a live host worker session,
 * so stopping that session stays a host (dsh-hive-runner) responsibility. guide
 * additionally runs hive-tasks reopen, whose reason opens the next worker prompt,
 * which is how guidance actually reaches the worker.
 */
export function intervene(input = {}, { repo = process.cwd() } = {}) {
  const action = firstString(input.action);
  const card = firstString(input.card, input.task, input.id);
  const reason = firstString(input.reason);
  const cards = toArray(input.cards);

  if (!action) return failure("hive: intervene needs --action");
  if (!INTERVENE_ACTIONS.includes(action)) return failure("hive: unknown intervene action: " + action);
  if (!reason && action !== "resume" && action !== "pause") {
    return failure("hive: intervene " + action + " needs --reason (diagnosis and guidance)");
  }

  if (action === "pause") return writePause(repo, reason);
  if (action === "resume") return clearPause(repo);

  if (action === "escalate") {
    const error = appendJsonl(repo, ESCALATIONS_FILE, {
      kind: "queen_escalation",
      task: card,
      reason,
      repo,
    });
    if (error) return failure(error);
    return result(0, JSON.stringify({ action, card, reason, file: ESCALATIONS_FILE }, null, 2) + "\n");
  }

  if (action === "abort" || action === "guide") {
    if (!card) return failure("hive: intervene " + action + " needs --card");
    const error = appendEvent(repo, {
      actor: actorName(),
      kind: "queen_intervention",
      task: card,
      action,
      reason,
    });
    if (error) return failure(error);
    if (action === "abort") {
      return result(0, JSON.stringify({
        action,
        task: card,
        reason,
        file: EVENTS_FILE,
        note: "abort is recorded only: a CLI cannot signal a live host worker session, " +
          "so stop that session from the host (dsh-hive-runner) instead.",
      }, null, 2) + "\n");
    }
    const reopened = runCore("tasks", tasksArgs("reopen", { id: card, reason }), { repo });
    if (reopened.code !== 0) {
      return result(reopened.code,
        JSON.stringify({ action, task: card, reason, file: EVENTS_FILE, reopened: false }, null, 2) + "\n",
        reopened.stderr || reopened.stdout);
    }
    return result(0, JSON.stringify({
      action,
      task: card,
      reason,
      file: EVENTS_FILE,
      reopened: true,
    }, null, 2) + "\n");
  }

  if (!card) return failure("hive: intervene " + action + " needs --card");

  if (action === "reopen") {
    return runCore("tasks", tasksArgs("reopen", { id: card, reason }), { repo });
  }
  if (action === "retry") {
    return runCore("tasks", tasksArgs("retry", { id: card }), { repo });
  }
  if (action === "supersede") {
    return runCore("tasks", tasksArgs("supersede", { id: card, reason, replacedBy: input.replacedBy }), { repo });
  }
  if (action === "remove") {
    return runCore("tasks", tasksArgs("rm", { id: card, force: true }), { repo });
  }
  if (action === "fail") {
    return runCore("tasks", ["fail", card, "--reason", reason], { repo });
  }
  if (action === "split") {
    if (cards.length < 2) return failure("hive: intervene split needs at least two --cards");
    return runCore("tasks", tasksArgs("split", { id: card, cards, keep: input.keep, reason }), { repo });
  }
  if (action === "reassign" || action === "rebuild") {
    if (cards.length === 0) return failure("hive: intervene " + action + " needs --cards");
    const steps = [];
    if (action === "rebuild") steps.push(step(tasksArgs("rm", { id: card, force: true })));
    for (const entry of cards) {
      const argv = tasksArgs("add", { role: input.role, ...entry, after: entry.after ?? [card] });
      if (!argv) return failure("hive: intervene " + action + " card is missing a title");
      steps.push(step(argv));
    }
    if (action === "reassign") steps.push(step(tasksArgs("reopen", { id: card, reason, agent: input.agent })));
    const code = runSteps(steps, repo);
    return result(code, JSON.stringify({
      action,
      card,
      steps,
      audit: "queen_intervention event not emitted: no Hive CLI exposes event append",
    }, null, 2) + "\n");
  }

  return failure("hive: intervene action is not implemented: " + action);
}

/**
 * review — architecture review after acceptance. No Hive CLI appends events, so
 * this surface writes the arch_review event itself. The task must exist: resolve
 * the tasks binary and ask it for the card, and refuse to audit a ghost task.
 */
export function review(input = {}, { repo = process.cwd() } = {}) {
  const task = firstString(input.task, input.card, input.id);
  const verdict = firstString(input.verdict).toLowerCase();
  const summary = firstString(input.summary);
  const findings = findingsList(input.findings ?? input.finding ?? input.findingList);

  if (!task) return failure("hive: review needs --task <id>");
  if (!verdict) return failure("hive: review needs --verdict pass|fail");
  if (verdict !== "pass" && verdict !== "fail") {
    return failure("hive: review --verdict must be pass or fail, not " + JSON.stringify(verdict));
  }
  if (verdict === "fail" && findings.length === 0) {
    return failure("hive: review --verdict fail needs at least one finding (--findings \"a;b;c\")");
  }

  const shown = runCore("tasks", ["show", task, "--json"], { repo });
  if (shown.code !== 0) {
    const detail = (shown.stderr || shown.stdout || "").trim();
    return failure(
      "hive: review task not found: " + task + (detail === "" ? "" : ": " + detail),
      2,
    );
  }

  const error = appendEvent(repo, {
    actor: actorName(),
    kind: "arch_review",
    task,
    verdict,
    findings,
    summary,
  });
  if (error) return failure(error);

  return result(0, JSON.stringify({ task, verdict }, null, 2) + "\n");
}

function readText(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

function readJsonFile(file) {
  const text = readText(file);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Parse a JSONL file into records, skipping blank and malformed lines. */
function readJsonl(file) {
  const text = readText(file);
  if (text === null) return [];
  const records = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    try {
      const record = JSON.parse(line);
      if (record !== null && typeof record === "object" && !Array.isArray(record)) records.push(record);
    } catch {
      // A half-written line is not worth failing the whole read for.
    }
  }
  return records;
}

/** Newest record per anomaly id wins; ack appends a delivered copy. */
function anomalyRecords(repo) {
  const latest = new Map();
  for (const record of readJsonl(path.join(repo, ANOMALIES_FILE))) {
    if (typeof record.id !== "string" || record.id === "") continue;
    latest.set(record.id, record);
  }
  return [...latest.values()];
}

export function anomalies(input = {}, { repo = process.cwd() } = {}) {
  const action = firstString(input.action, "list");

  if (action === "list") {
    const all = anomalyRecords(repo);
    const items = input.all === true ? all : all.filter((record) => record.delivered !== true);
    const pending = all.filter((record) => record.delivered !== true).length;
    if (input.json === false) {
      const lines = items.map((item) =>
        "[" + (item.kind ?? "anomaly") + "] " + item.id + (item.task ? " (" + item.task + ")" : "") +
          " " + (item.detail ?? "") + (item.delivered === true ? " [delivered]" : ""),
      );
      return result(0, lines.length === 0 ? "No anomalies.\n" : lines.join("\n") + "\n");
    }
    return result(0, JSON.stringify({ total: all.length, pending, items }, null, 2) + "\n");
  }

  if (action === "ack") {
    const ids = [...new Set(
      [...toArray(input.ids), ...toArray(input.id)].map((id) => String(id).trim()).filter(Boolean),
    )];
    if (ids.length === 0) return failure("hive: anomalies ack needs --ids a,b");
    const known = new Map(anomalyRecords(repo).map((record) => [record.id, record]));
    const acked = [];
    for (const id of ids) {
      const record = known.get(id);
      const error = appendJsonl(repo, ANOMALIES_FILE, {
        id,
        kind: record?.kind ?? "anomaly",
        repo: record?.repo ?? repo,
        task: record?.task ?? "",
        detail: record?.detail ?? "acknowledged by hive",
        at: record?.at ?? new Date().toISOString(),
        delivered: true,
        ackedAt: new Date().toISOString(),
      });
      if (error) return failure(error);
      acked.push(id);
    }
    return result(0, JSON.stringify({ acked }, null, 2) + "\n");
  }

  return failure("hive: unknown anomalies action: " + action + " (use list|ack)");
}

/** Compose supervisor state from local files plus hive-tasks counts. */
export function superviseStatus({ repo = process.cwd() } = {}) {
  const heartbeat = readJsonFile(path.join(repo, HEARTBEAT_FILE));
  const pause = readJsonFile(path.join(repo, PAUSE_FILE));
  const paused = pause !== null && pause.paused !== false;
  const escalations = readJsonl(path.join(repo, ESCALATIONS_FILE));
  const anomalies = anomalyRecords(repo);
  const counts = runCore("tasks", ["counts", "--json"], { repo });
  let tasks = null;
  if (counts.code === 0) {
    try {
      tasks = JSON.parse(counts.stdout);
    } catch {
      tasks = null;
    }
  }
  const state = paused ? "paused" : heartbeat?.state === "running" ? "running" : "idle";
  return result(0, JSON.stringify({
    repo,
    state,
    paused,
    pause: paused ? pause : null,
    heartbeat,
    tasks,
    tasksError: tasks === null && counts.code !== 0 ? counts.stderr.trim() : null,
    anomalies: { pending: anomalies.filter((record) => record.delivered !== true).length },
    escalations: { count: escalations.length, items: escalations },
  }, null, 2) + "\n");
}

export function supervise(input = {}, { repo = process.cwd() } = {}) {
  const action = firstString(input.action, "status");
  if (action === "status") {
    const status = superviseStatus({ repo });
    if (input.json === false) {
      try {
        const body = JSON.parse(status.stdout);
        const summary = [
          "state: " + body.state,
          "paused: " + (body.paused ? "yes" : "no") + (body.pause?.reason ? " (" + body.pause.reason + ")" : ""),
          "tasks: " + (body.tasks ? JSON.stringify(body.tasks.byState ?? {}) : "unavailable"),
          "anomalies pending: " + body.anomalies.pending,
          "escalations: " + body.escalations.count,
        ];
        return result(0, summary.join("\n") + "\n");
      } catch {
        return status;
      }
    }
    return status;
  }
  if (action === "pause") return writePause(repo, firstString(input.reason));
  if (action === "resume") return clearPause(repo);
  return failure("hive: unknown supervise action: " + action + " (use status|pause|resume)");
}

/** board — the consensus announcement board as JSON. */
export function board(_input = {}, { repo = process.cwd() } = {}) {
  return runCore("board", ["board", "--json"], { repo });
}

/* ------------------------------------------------------------------ CLI argv */

class CliError extends Error {
  constructor(message, code = 2) {
    super(message);
    this.name = "CliError";
    this.code = code;
  }
}

/**
 * Parse --flag value / --flag=value / --bool flags. Unknown flags are rejected:
 * a typo silently forwarded to hive-tasks used to change the wrong field.
 */
function camel(name) {
  return name.replace(/-([a-z0-9])/g, (_, letter) => letter.toUpperCase());
}

function parseFlags(argv, spec) {
  const input = {};
  const positionals = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (!arg.startsWith("--")) {
      positionals.push(arg);
      continue;
    }
    const equals = arg.indexOf("=");
    const raw = equals === -1 ? arg.slice(2) : arg.slice(2, equals);
    let inline = equals === -1 ? undefined : arg.slice(equals + 1);
    const option = spec[raw];
    if (option === undefined) throw new CliError("unknown option: --" + raw);
    const key = option.key ?? camel(raw);
    if (option.type === "boolean") {
      input[key] = true;
      continue;
    }
    if (inline === undefined) {
      inline = argv[++i];
      if (inline === undefined) throw new CliError("--" + raw + " needs a value");
    }
    if (option.type === "json") {
      try {
        input[key] = JSON.parse(inline);
      } catch {
        throw new CliError("--" + raw + " is not valid JSON");
      }
    } else if (option.type === "multi") {
      input[key] = [...(input[key] ?? []), inline];
    } else {
      input[key] = inline;
    }
  }
  return { input, positionals };
}

function cliOptions(spec) {
  return { action: { key: "action" }, json: { type: "boolean" }, ...spec };
}

function guardCli(fn) {
  try {
    return fn();
  } catch (error) {
    if (error instanceof CliError) return failure("hive: " + error.message, error.code);
    return failure("hive: " + (error && error.message ? error.message : String(error)));
  }
}

/** hive intervene --action ... */
export function interveneCli(argv, repo = process.cwd()) {
  return guardCli(() => {
    const { input, positionals } = parseFlags(argv, cliOptions({
      task: { key: "card" },
      card: { key: "card" },
      reason: { key: "reason" },
      role: { key: "role" },
      agent: { key: "agent" },
      "session-id": { key: "sessionId" },
      "replaced-by": { key: "replacedBy" },
      keep: { type: "boolean" },
      cards: { key: "cards", type: "json" },
    }));
    input.action = input.action ?? positionals[0];
    return intervene(input, { repo });
  });
}

/** hive review --task ID --verdict pass|fail [--summary S] [--findings "a;b;c"] */
export function reviewCli(argv, repo = process.cwd()) {
  return guardCli(() => {
    const { input, positionals } = parseFlags(argv, cliOptions({
      task: { key: "task" },
      card: { key: "card" },
      verdict: { key: "verdict" },
      summary: { key: "summary" },
      findings: { key: "findings", type: "multi" },
    }));
    input.task = input.task ?? input.card ?? positionals[0];
    return review(input, { repo });
  });
}

/** hive anomalies list|ack */
export function anomaliesCli(argv, repo = process.cwd()) {
  return guardCli(() => {
    const { input, positionals } = parseFlags(argv, cliOptions({
      all: { type: "boolean" },
      ids: { key: "ids" },
    }));
    input.action = positionals[0] ?? "list";
    if (input.ids !== undefined) input.ids = String(input.ids).split(",").map((id) => id.trim()).filter(Boolean);
    if (input.ids === undefined) {
      const rest = positionals.slice(1);
      if (rest.length > 0) input.ids = rest;
    }
    if (input.json === undefined) input.json = true;
    return anomalies(input, { repo });
  });
}

/** hive supervise status|pause|resume */
export function superviseCli(argv, repo = process.cwd()) {
  return guardCli(() => {
    const { input, positionals } = parseFlags(argv, cliOptions({
      reason: { key: "reason" },
    }));
    input.action = positionals[0] ?? "status";
    if (input.json === undefined) input.json = true;
    return supervise(input, { repo });
  });
}
