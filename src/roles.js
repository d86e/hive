import fs from "node:fs";
import path from "node:path";
import { capture } from "./exec.js";

export const DEFAULT_ADAPTER = "dsh";
export const NAME_RE = /^[a-z][a-z0-9-]{1,31}$/;

/** Roles hive init always writes. They are protected: add and rename, never remove. */
export const BUILTIN_ROLES = ["queen", "planner", "coder", "tester", "worker"];

function isBuiltinRole(name) {
  return BUILTIN_ROLES.includes(name);
}

export const HEADER = [
  "# Hive roles: each one maps to an adapter, a model and a contract file.",
  "# Uncomment model/adapter when you want per-role routing.",
].join("\n") + "\n";

const USAGE = [
  "hive roles — role definitions in .hive/roles.yaml",
  "",
  "USAGE",
  "  hive roles list [--json]",
  "  hive roles add <name> [--adapter dsh] [--model M] [--prompt PATH] [--description TEXT] [--force]",
  "  hive roles rm <name> [--keep-file]",
  "",
  "  add   create or (with --force) update a role and its .hive/roles/<name>.md contract",
  "  rm    drop the role from the yaml; built-in roles are refused; the contract file is kept",
  "        unless --keep-file silences it",
  "  list  name, adapter, model, prompt existence and built-in status",
  "",
  "FIELDS",
  "  adapter  coding host: dsh | claude | codex (default dsh)",
  "  model    model id passed to the adapter (default: the host's choice)",
  "  prompt   contract file, resolved from the repository root",
  "",
  "CONTRACT",
  "  --description TEXT  replaces the placeholder under '## Contract' in the generated",
  "                      .hive/roles/<name>.md (newlines folded, trimmed, at most 2000 chars)",
  "",
  "ROLES",
  "  names match ^[a-z][a-z0-9-]{1,31}$",
  "",
  "BUILTIN",
  "  queen, coder, tester and worker are written by hive init; hive roles rm refuses them.",
  "  hive init --force backfills missing built-ins without overwriting existing files.",
].join("\n");

class RolesError extends Error {
  constructor(message, code) {
    super(message);
    this.name = "RolesError";
    this.code = code;
  }
}

function stdout(text) {
  process.stdout.write(text);
}

function stderr(text) {
  process.stderr.write(text);
}

/** Split a flow value on top-level commas, ignoring commas inside quotes. */
function splitFlow(text) {
  const parts = [];
  let current = "";
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quote) {
      current += char;
      if (quote === '"' && char === "\\") {
        current += text[++i] ?? "";
        continue;
      }
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") {
      quote = char;
      current += char;
    } else if (char === ",") {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim()) parts.push(current);
  return parts;
}

/** Split a value from a trailing YAML comment, respecting surrounding quotes. */
function splitComment(text) {
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quote) {
      if (quote === '"' && char === "\\") {
        i++;
        continue;
      }
      if (char === quote) quote = null;
    } else if ((char === '"' || char === "'") && (i === 0 || /\s/.test(text[i - 1]))) {
      quote = char;
    } else if (char === "#" && (i === 0 || /\s/.test(text[i - 1]))) {
      return { value: text.slice(0, i).trimEnd(), comment: text.slice(i).trimEnd() };
    }
  }
  return { value: text.trimEnd(), comment: "" };
}

function unquote(text) {
  const value = text.trim();
  if (value.length >= 2 && value[0] === '"' && value[value.length - 1] === '"') {
    try {
      return JSON.parse(value);
    } catch {
      return value.slice(1, -1);
    }
  }
  if (value.length >= 2 && value[0] === "'" && value[value.length - 1] === "'") {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  return value;
}

function parseScalar(text) {
  const { value } = splitComment(text.trim());
  const trimmed = value.trim();
  if (!trimmed) return null;
  return unquote(trimmed);
}

/** Format a string for this file's YAML subset: bare when safe, otherwise double quoted. */
function formatScalar(value) {
  const text = String(value);
  const reserved = /^(?:true|false|null|yes|no|on|off|~)$/i.test(text);
  const numeric = /^-?\d+(?:\.\d+)?$/.test(text);
  if (/^[A-Za-z0-9_./-]+$/.test(text) && !reserved && !numeric) return text;
  return JSON.stringify(text);
}

function parseEntryLine(index, body) {
  const keyRaw = body.slice(0, body.indexOf(":")).trim();
  const rest = body.slice(body.indexOf(":") + 1).trim();
  const entry = {
    name: unquote(keyRaw),
    keyRaw,
    style: "block",
    startLine: index,
    endLine: index,
    lastFieldLine: null,
    childIndent: null,
    headerComment: "",
    fields: [],
    flow: null,
    scalar: null,
  };

  if (rest === "" || rest.startsWith("#")) {
    entry.headerComment = rest ? splitComment(rest).comment : "";
    return entry;
  }
  if (rest.startsWith("{")) {
    entry.style = "flow";
    const { value, comment } = splitComment(rest);
    entry.headerComment = comment;
    const inner = value.replace(/^\{/, "").replace(/\}$/, "");
    entry.flow = [];
    for (const part of splitFlow(inner)) {
      const at = part.indexOf(":");
      if (at < 0) continue;
      const rawKey = part.slice(0, at).trim();
      const rawValue = part.slice(at + 1).trim();
      entry.flow.push({ key: unquote(rawKey), keyRaw: rawKey, value: parseScalar(rawValue) });
    }
    return entry;
  }
  entry.style = "scalar";
  const { comment } = splitComment(rest);
  entry.headerComment = comment;
  entry.scalar = parseScalar(rest);
  return entry;
}

/** Parse the roles.yaml subset: role -> { field: scalar } blocks, flow maps or scalars. */
function parseRoles(text) {
  const lines = text.split("\n");
  const entries = [];
  let current = null;

  for (let index = 0; index < lines.length; index++) {
    const raw = lines[index];
    const trimmed = raw.trim();
    if (trimmed === "") continue;
    const indent = raw.length - raw.trimStart().length;
    if (trimmed.startsWith("#")) {
      if (current && indent > 0) current.endLine = index;
      continue;
    }

    const body = raw.trim();
    if (indent === 0) {
      const at = body.indexOf(":");
      if (at <= 0) {
        current = null;
        continue;
      }
      current = parseEntryLine(index, body);
      entries.push(current);
      continue;
    }

    if (!current) continue;
    current.endLine = index;
    if (current.style !== "block") continue;
    const at = body.indexOf(":");
    if (at <= 0) {
      current.childIndent = current.childIndent ?? indent;
      continue;
    }
    const keyRaw = body.slice(0, at).trim();
    const rawValue = body.slice(at + 1).trim();
    const { comment } = splitComment(rawValue);
    current.fields.push({
      key: unquote(keyRaw),
      keyRaw,
      indent,
      lineIndex: index,
      value: parseScalar(rawValue),
      comment,
    });
    current.childIndent = current.childIndent ?? indent;
    current.lastFieldLine = index;
  }
  return { lines, entries };
}

function fieldOf(entry, key) {
  if (entry.style === "flow") {
    for (let i = entry.flow.length - 1; i >= 0; i--) {
      if (entry.flow[i].key === key) return entry.flow[i];
    }
    return null;
  }
  if (entry.style === "block") {
    for (let i = entry.fields.length - 1; i >= 0; i--) {
      if (entry.fields[i].key === key) return entry.fields[i];
    }
  }
  return null;
}

function fieldValue(entry, key) {
  const field = fieldOf(entry, key);
  if (!field) return null;
  return field.value === "" ? null : field.value;
}

function finalize(lines) {
  let end = lines.length;
  while (end > 0 && lines[end - 1] === "") end--;
  lines.length = end + 1;
  return lines.join("\n");
}

function renderField(indent, keyRaw, value, comment) {
  const line = " ".repeat(indent) + keyRaw + ": " + formatScalar(value);
  return comment ? line + "  " + comment : line;
}

function renderBlock(keyRaw, fields, headerComment) {
  const first = keyRaw + ":" + (headerComment ? "  " + headerComment : "");
  return [first, ...fields.map(([key, value]) => renderField(2, key, value))];
}

function applyFlowUpdates(lines, entry, updates) {
  const pairs = entry.flow.map((field) => [field.keyRaw, field.value]);
  for (const [key, value] of updates) {
    const existing = pairs.find(([pairKey]) => unquote(pairKey) === key);
    if (existing) existing[1] = value;
    else pairs.push([key, value]);
  }
  const body = "{ " + pairs.map(([key, value]) => key + ": " + formatScalar(value)).join(", ") + " }";
  lines[entry.startLine] = entry.keyRaw + ": " + body + (entry.headerComment ? "  " + entry.headerComment : "");
}

function applyBlockUpdates(lines, entry, updates) {
  const missing = [];
  for (const [key, value] of updates) {
    const field = fieldOf(entry, key);
    if (field) {
      lines[field.lineIndex] = renderField(field.indent, field.keyRaw, value, field.comment);
    } else {
      missing.push([key, value]);
    }
  }
  if (missing.length > 0) {
    const indent = entry.childIndent ?? 2;
    const at = entry.lastFieldLine === null ? entry.startLine + 1 : entry.lastFieldLine + 1;
    lines.splice(at, 0, ...missing.map(([key, value]) => renderField(indent, key, value)));
  }
}

/** Update one existing entry in place. Returns true when the text changed. */
function applyUpdates(parsed, entry, updates) {
  const effective = updates.filter(([key, value]) => fieldValue(entry, key) !== value);
  if (effective.length === 0) return false;

  if (entry.style === "flow") {
    applyFlowUpdates(parsed.lines, entry, effective);
  } else if (entry.style === "scalar") {
    const block = renderBlock(entry.keyRaw, effective, entry.headerComment);
    parsed.lines.splice(entry.startLine, entry.endLine - entry.startLine + 1, ...block);
  } else {
    applyBlockUpdates(parsed.lines, entry, effective);
  }
  return true;
}

function appendEntry(parsed, name, updates) {
  const lines = parsed.lines;
  const block = renderBlock(name, updates, "");
  let end = lines.length;
  while (end > 0 && lines[end - 1] === "") end--;
  lines.length = end;
  if (end > 0) lines.push("");
  lines.push(...block);
  return finalize(lines);
}

function removeEntry(parsed, entry) {
  const lines = parsed.lines;
  const from = entry.startLine;
  lines.splice(from, entry.endLine - from + 1);
  while (from > 0 && from < lines.length && lines[from - 1] === "" && lines[from] === "") {
    lines.splice(from, 1);
  }
  const text = lines.join("\n");
  return text.trim() ? text.replace(/\n*$/, "\n") : "";
}

function readRolesFile(file) {
  if (!fs.existsSync(file)) return parseRoles(HEADER);
  return parseRoles(fs.readFileSync(file, "utf8"));
}

function writeRolesFile(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

/**
 * Append any missing built-in role entries to an existing roles.yaml. Every existing
 * line - including comments, edits and extra roles - is left exactly where it was.
 */
export function backfillBuiltinRoles(file) {
  if (!fs.existsSync(file)) return { changed: false, added: [] };
  let text = fs.readFileSync(file, "utf8");
  const added = [];
  for (const name of BUILTIN_ROLES) {
    const parsed = parseRoles(text);
    if (parsed.entries.some((entry) => entry.name === name)) continue;
    text = appendEntry(parsed, name, [["prompt", ".hive/roles/" + name + ".md"]]);
    added.push(name);
  }
  if (added.length > 0) writeRolesFile(file, text);
  return { changed: added.length > 0, added };
}

function repoRoot(cwd) {
  const git = capture("git", ["rev-parse", "--show-toplevel"], { cwd });
  if (git.code !== 0) {
    throw new RolesError("not inside a git repository; run hive init in a git repository first", 1);
  }
  return git.stdout.trim();
}

function locate(cwd) {
  const repo = repoRoot(cwd);
  const hive = path.join(repo, ".hive");
  let isDirectory = false;
  try {
    isDirectory = fs.statSync(hive).isDirectory();
  } catch {
    isDirectory = false;
  }
  if (!isDirectory) {
    throw new RolesError("no .hive directory in " + repo + "; run hive init first", 1);
  }
  return { repo, file: path.join(hive, "roles.yaml"), rolesDir: path.join(hive, "roles") };
}

function validateName(name) {
  if (!NAME_RE.test(name)) {
    throw new RolesError('invalid role name "' + name + '" (expected names like "reviewer": ^[a-z][a-z0-9-]{1,31}$)', 2);
  }
}

function normalizeDescription(value) {
  const text = value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).join(" ").replace(/ {2,}/g, " ").trim();
  if (!text) {
    throw new RolesError("description is empty", 2);
  }
  if ([...text].length > 2000) {
    throw new RolesError("description is too long (" + [...text].length + " characters; the limit is 2000)", 2);
  }
  return text;
}

function usageError(message) {
  return new RolesError(message + "\n\n" + USAGE, 2);
}

const ADD_FLAGS = new Set(["--force", "--adapter", "--model", "--prompt", "--description", "-h", "--help"]);

function valueOf(argv, index, flag) {
  const value = argv[index + 1];
  if (value === undefined || value === "" || value.startsWith("-")) {
    throw usageError(flag + " needs a value");
  }
  return value;
}

function relativePath(repo, file) {
  return path.relative(repo, file).split(path.sep).join("/");
}

function roleRows(repo, entries) {
  return entries.map((entry) => {
    const prompt = fieldValue(entry, "prompt");
    return {
      name: entry.name,
      adapter: fieldValue(entry, "adapter"),
      model: fieldValue(entry, "model"),
      prompt,
      promptExists: prompt ? fs.existsSync(path.resolve(repo, prompt)) : false,
      builtin: isBuiltinRole(entry.name),
    };
  });
}

function listCommand(cwd, argv) {
  let json = false;
  for (const arg of argv) {
    if (arg === "--json") json = true;
    else if (arg === "-h" || arg === "--help") {
      stdout(USAGE + "\n");
      return 0;
    } else throw usageError("list: unexpected argument: " + arg);
  }

  const located = locate(cwd);
  const parsed = readRolesFile(located.file);
  const rows = roleRows(located.repo, parsed.entries);

  if (json) {
    stdout(JSON.stringify(rows, null, 2) + "\n");
    return 0;
  }
  if (rows.length === 0) {
    stdout("no roles in " + relativePath(located.repo, located.file) + "\n");
    return 0;
  }

  const cells = rows.map((row) => [
    row.name,
    row.adapter ?? "-",
    row.model ?? "-",
    row.prompt ? row.prompt + (row.promptExists ? "" : " (missing)") : "-",
    row.builtin ? "yes" : "-",
  ]);
  const header = ["NAME", "ADAPTER", "MODEL", "PROMPT", "BUILTIN"];
  const widths = header.map((title, index) =>
    Math.max(title.length, ...cells.map((row) => row[index].length)));
  const render = (row) => row.map((cell, index) =>
    index === row.length - 1 ? cell : cell.padEnd(widths[index] + 2)).join("");
  stdout(render(header) + "\n");
  for (const row of cells) stdout(render(row) + "\n");
  return 0;
}

function addCommand(cwd, argv) {
  let name = null;
  const options = { adapter: null, model: null, prompt: null, description: null, force: false };

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--force") {
      options.force = true;
    } else if (arg === "-h" || arg === "--help") {
      stdout(USAGE + "\n");
      return 0;
    } else if (arg === "--description") {
      const value = argv[index + 1];
      if (value === undefined || value === "" || ADD_FLAGS.has(value)) {
        throw usageError(arg + " needs a value");
      }
      options.description = value;
      index++;
    } else if (arg === "--adapter" || arg === "--model" || arg === "--prompt") {
      options[arg.slice(2)] = valueOf(argv, index, arg);
      index++;
    } else if (arg.startsWith("-")) {
      throw usageError("add: unknown option: " + arg);
    } else if (name !== null) {
      throw usageError("add: unexpected argument: " + arg);
    } else {
      name = arg;
    }
  }

  if (name === null) throw usageError("add needs a role name");
  validateName(name);
  const description = options.description === null ? null : normalizeDescription(options.description);

  const located = locate(cwd);
  const parsed = readRolesFile(located.file);
  const existing = parsed.entries.find((entry) => entry.name === name) ?? null;
  if (existing && !options.force) {
    throw new RolesError('role "' + name + '" already exists; use --force to update it', 2);
  }

  const updates = [];
  const adapter = options.adapter ?? (existing ? fieldValue(existing, "adapter") : DEFAULT_ADAPTER);
  if (adapter !== null) updates.push(["adapter", adapter]);
  const model = options.model ?? (existing ? fieldValue(existing, "model") : null);
  if (model !== null) updates.push(["model", model]);
  const prompt = options.prompt ?? (existing ? fieldValue(existing, "prompt") : null) ?? ".hive/roles/" + name + ".md";
  if (prompt !== null) updates.push(["prompt", prompt]);

  if (existing) {
    if (applyUpdates(parsed, existing, updates)) {
      writeRolesFile(located.file, finalize(parsed.lines));
    }
  } else {
    writeRolesFile(located.file, appendEntry(parsed, name, updates));
  }

  fs.mkdirSync(located.rolesDir, { recursive: true });
  const contract = path.join(located.rolesDir, name + ".md");
  fs.writeFileSync(contract, roleTemplate(name, description));

  stdout((existing ? "updated" : "added") + " role " + name + " in " + relativePath(located.repo, located.file) + "\n");
  stdout("wrote " + relativePath(located.repo, contract) + "\n");
  return 0;
}

function removeCommand(cwd, argv) {
  let name = null;
  let keepFile = false;

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--keep-file") {
      keepFile = true;
    } else if (arg === "-h" || arg === "--help") {
      stdout(USAGE + "\n");
      return 0;
    } else if (arg.startsWith("-")) {
      throw usageError("rm: unknown option: " + arg);
    } else if (name !== null) {
      throw usageError("rm: unexpected argument: " + arg);
    } else {
      name = arg;
    }
  }

  if (name === null) throw usageError("rm needs a role name");
  validateName(name);
  if (isBuiltinRole(name)) {
    throw new RolesError("内置角色不可删除，可新增或改名（" + name + "）", 2);
  }

  const located = locate(cwd);
  const parsed = readRolesFile(located.file);
  const existing = parsed.entries.find((entry) => entry.name === name) ?? null;
  if (!existing) {
    throw new RolesError('role "' + name + '" not found in ' + relativePath(located.repo, located.file), 2);
  }

  writeRolesFile(located.file, removeEntry(parsed, existing));
  stdout("removed role " + name + " from " + relativePath(located.repo, located.file) + "\n");

  const contract = path.join(located.rolesDir, name + ".md");
  if (!keepFile && fs.existsSync(contract)) {
    stdout("kept " + relativePath(located.repo, contract) + " (pass --keep-file to silence)\n");
  }
  return 0;
}

/** A generic contract for a newly added role; force-add overwrites it. */
export function roleTemplate(name, description = null) {
  const title = name.split("-").filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1)).join(" ");
  return [
    "# " + title,
    "",
    "- Read the card, its scope and its acceptance command before you start.",
    "- Touch only the paths in the card scope; a resource key means ask first, not touch.",
    "- Commit before you exit; an exit without a commit is a failure.",
    "- If the work needs more than the card allows, stop and say so; the queen will re-slice.",
    "",
    "## Contract",
    "",
    description || "Describe what this role owns, what it must not do, and how it proves its work.",
    "",
  ].join("\n");
}

/** hive roles <list|add|rm>; returns the process exit code. */
export function roles(argv, cwd = process.cwd()) {
  try {
    const [sub, ...rest] = argv;
    if (sub === undefined) {
      stderr(USAGE + "\n");
      return 2;
    }
    if (sub === "-h" || sub === "--help" || sub === "help") {
      stdout(USAGE + "\n");
      return 0;
    }
    if (sub === "list") return listCommand(cwd, rest);
    if (sub === "add") return addCommand(cwd, rest);
    if (sub === "rm" || sub === "remove") return removeCommand(cwd, rest);
    stderr("hive roles: unknown subcommand: " + sub + "\n\n" + USAGE + "\n");
    return 2;
  } catch (error) {
    if (error instanceof RolesError) {
      stderr("hive roles: " + error.message + "\n");
      return error.code;
    }
    stderr("hive roles: " + (error && error.message ? error.message : String(error)) + "\n");
    return 1;
  }
}
