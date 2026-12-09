import fs from "node:fs";
import { createInterface } from "node:readline";
import {
  anomalies,
  board,
  intervene,
  review,
  supervise,
  superviseStatus,
  tasks,
} from "./commands.js";

/**
 * Minimal stdio MCP server (JSON-RPC 2.0, one message per line) for hosts that
 * cannot run dsh-hive-runner. No dependencies: the same commands.js calls back
 * the CLI verbs, so there is exactly one implementation of every action.
 *
 * Supported methods: initialize, notifications/initialized, ping, tools/list,
 * tools/call. Unknown methods get -32601; unknown tools get -32602.
 */

const VERSION = JSON.parse(
  fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"),
).version;

export const MCP_USAGE = [
  "hive mcp — serve the queen tool surface over stdio (newline-delimited JSON-RPC 2.0)",
  "",
  "USAGE",
  "  hive mcp",
  "",
  "  The server speaks initialize / notifications/initialized / ping / tools/list /",
  "  tools/call. Every tool maps to a CLI verb of this package:",
  "    board, status",
  "    tasks_list tasks_show tasks_add tasks_edit tasks_split tasks_supersede",
  "    tasks_reopen tasks_retry tasks_rm",
  "    intervene, intervene_abort, intervene_guide, review",
  "    anomalies_list anomalies_ack",
  "    supervise_status supervise_pause supervise_resume",
  "",
  "  stdout carries JSON-RPC replies only; diagnostics go to stderr.",
].join("\n");

const PROTOCOL_VERSION = "2024-11-05";

const object = (properties = {}, required = []) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});

const string = { type: "string" };
const boolean = { type: "boolean" };
const stringArray = { type: "array", items: { type: "string" } };

function tasksTool(action, description, inputSchema) {
  return {
    name: "tasks_" + action,
    description,
    inputSchema,
    handler: (input, context) => tasks(action, input, context),
  };
}

const TASK_ID = object({ id: string }, ["id"]);

export const TOOLS = [
  {
    name: "board",
    description: "Read the consensus announcement board as JSON (who is writing which paths).",
    inputSchema: object(),
    handler: (input, context) => board(input, context),
  },
  {
    name: "status",
    description: "Supervisor state: pause marker, heartbeat, task counts, pending anomalies and escalations.",
    inputSchema: object(),
    handler: (_input, context) => superviseStatus(context),
  },
  tasksTool("list", "List task cards (a page, newest state change first).",
    object({ state: string, role: string, limit: { type: "integer" }, cursor: string, includeSuperseded: boolean })),
  tasksTool("show", "Show one task card.", TASK_ID),
  tasksTool("add", "Create a task card; acceptance is required unless draft is true.",
    object({
      title: string, acceptance: string, draft: boolean, role: string,
      scope: stringArray, after: stringArray, reviewOf: string, tags: stringArray,
      priority: { type: "integer" }, goal: string, effort: string, model: string,
    }, ["title"])),
  tasksTool("edit", "Change only the fields you pass on a pending or failed card.",
    object({
      id: string, title: string, acceptance: string, priority: { type: "integer" }, role: string,
      scopeAdd: stringArray, scopeRemove: stringArray, afterSet: stringArray,
      tags: stringArray, superseded: boolean, effort: string, model: string,
    }, ["id"])),
  tasksTool("split", "Replace one task with finer tasks; the original is superseded.",
    object({ id: string, cards: { type: "array", items: object({ title: string, acceptance: string, scope: stringArray, role: string }) }, keep: boolean, reason: string }, ["id", "cards"])),
  tasksTool("supersede", "Retire a task without done or failed; it is never dispatched.",
    object({ id: string, reason: string, replacedBy: string }, ["id", "reason"])),
  tasksTool("reopen", "Move any card back to pending with attempt+1.",
    object({ id: string, reason: string, agent: string, stage: string }, ["id"])),
  tasksTool("retry", "Move a failed card back to pending.", TASK_ID),
  tasksTool("rm", "Delete a card; a claimed card needs force.",
    object({ id: string, force: boolean }, ["id"])),
  {
    name: "intervene",
    description: "Record and perform a queen intervention: reopen, split, supersede, retry, remove, fail, reassign, rebuild, pause, resume, escalate, guide or abort. abort records the decision only; guide also reopens the task with the reason.",
    inputSchema: object({
      action: string, task: string, card: string, reason: string, role: string, keep: boolean,
      replacedBy: string,
      cards: { type: "array", items: object({ title: string, acceptance: string, role: string, scope: stringArray, after: stringArray }) },
    }, ["action"]),
    handler: (input, context) => intervene(input, context),
  },
  {
    name: "intervene_abort",
    description: "Record a queen abort decision as a queen_intervention event. A CLI cannot signal a live host worker session, so the event is the whole effect; stop the session from the host.",
    inputSchema: object({ task: string, reason: string }, ["task", "reason"]),
    handler: (input, context) => intervene({ ...input, action: "abort" }, context),
  },
  {
    name: "intervene_guide",
    description: "Record a queen guide decision as a queen_intervention event and reopen the task, so the reason opens the next worker prompt.",
    inputSchema: object({ task: string, reason: string }, ["task", "reason"]),
    handler: (input, context) => intervene({ ...input, action: "guide" }, context),
  },
  {
    name: "review",
    description: "Architecture review of an accepted task: appends one arch_review event to .hive/events.jsonl. verdict fail needs at least one finding.",
    inputSchema: object({
      task: string, verdict: { type: "string", enum: ["pass", "fail"] },
      summary: string, findings: stringArray,
    }, ["task", "verdict"]),
    handler: (input, context) => review(input, context),
  },
  {
    name: "anomalies_list",
    description: "List anomaly digest records; delivered ones are hidden unless all is true.",
    inputSchema: object({ all: boolean }),
    handler: (input, context) => anomalies({ ...input, action: "list" }, context),
  },
  {
    name: "anomalies_ack",
    description: "Acknowledge anomalies by id (appends a delivered record).",
    inputSchema: object({ ids: stringArray }, ["ids"]),
    handler: (input, context) => anomalies({ ...input, action: "ack" }, context),
  },
  {
    name: "supervise_status",
    description: "Supervisor status (same payload as the status tool).",
    inputSchema: object(),
    handler: (_input, context) => superviseStatus(context),
  },
  {
    name: "supervise_pause",
    description: "Pause dispatch for this repository by writing .hive/supervise/paused.json.",
    inputSchema: object({ reason: string }),
    handler: (input, context) => supervise({ ...input, action: "pause" }, context),
  },
  {
    name: "supervise_resume",
    description: "Resume dispatch by removing .hive/supervise/paused.json.",
    inputSchema: object(),
    handler: (_input, context) => supervise({ action: "resume" }, context),
  },
];

const BY_NAME = new Map(TOOLS.map((tool) => [tool.name, tool]));

function rpcError(id, code, message) {
  return { jsonrpc: "2.0", id: id === undefined ? null : id, error: { code, message } };
}

function rpcResult(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function toolResult(result) {
  if (result.code === 0) {
    return { content: [{ type: "text", text: result.stdout || "(no output)" }], isError: false };
  }
  const text = (result.stderr || result.stdout || "").trim();
  return {
    content: [{ type: "text", text: text === "" ? "exit code " + result.code : text }],
    isError: true,
  };
}

/** Handle one decoded JSON-RPC message. Returns a reply, or null for notifications. */
export function handleMessage(message, { repo = process.cwd() } = {}) {
  if (message === null || typeof message !== "object" || Array.isArray(message)) {
    return rpcError(null, -32600, "invalid request");
  }
  const { id, method, params } = message;
  if (typeof method !== "string" || method === "") {
    return rpcError(id, -32600, "invalid request: method must be a string");
  }
  // Notifications (no id) never get a reply, including notifications/initialized.
  if (id === undefined) return null;

  if (method === "initialize") {
    const requested = params && typeof params.protocolVersion === "string" ? params.protocolVersion : PROTOCOL_VERSION;
    return rpcResult(id, {
      protocolVersion: requested,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "hive", version: VERSION },
    });
  }
  if (method === "ping") return rpcResult(id, {});
  if (method === "tools/list") {
    return rpcResult(id, {
      tools: TOOLS.map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
      })),
    });
  }
  if (method === "tools/call") {
    const name = params && typeof params.name === "string" ? params.name : "";
    if (name === "") return rpcError(id, -32602, "invalid params: tools/call needs a tool name");
    const tool = BY_NAME.get(name);
    if (!tool) return rpcError(id, -32602, "unknown tool: " + name);
    const args = params && typeof params.arguments === "object" && params.arguments !== null ? params.arguments : {};
    try {
      return rpcResult(id, toolResult(tool.handler(args, { repo })));
    } catch (error) {
      return rpcResult(id, {
        content: [{ type: "text", text: "tool failed: " + (error && error.message ? error.message : String(error)) }],
        isError: true,
      });
    }
  }
  return rpcError(id, -32601, "method not found: " + method);
}

/** Serve MCP over a line-delimited pair of streams. Resolves when input closes. */
export function startMcp({ repo = process.cwd(), input = process.stdin, output = process.stdout } = {}) {
  return new Promise((resolve) => {
    const rl = createInterface({ input, crlfDelay: Infinity });
    rl.on("line", (line) => {
      const text = line.trim();
      if (text === "") return;
      let message;
      try {
        message = JSON.parse(text);
      } catch {
        output.write(JSON.stringify(rpcError(null, -32700, "parse error")) + "\n");
        return;
      }
      if (Array.isArray(message)) {
        if (message.length === 0) {
          output.write(JSON.stringify(rpcError(null, -32600, "invalid request: empty batch")) + "\n");
          return;
        }
        const replies = message.map((entry) => handleMessage(entry, { repo })).filter((entry) => entry !== null);
        if (replies.length > 0) output.write(JSON.stringify(replies) + "\n");
        return;
      }
      const reply = handleMessage(message, { repo });
      if (reply !== null) output.write(JSON.stringify(reply) + "\n");
    });
    rl.on("close", () => resolve(0));
    input.on("error", () => resolve(1));
  });
}
