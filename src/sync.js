import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { capture } from "./exec.js";

/** Local hive ref namespace. */
const NS = "refs/hive/v1";
/** Remote state is mirrored here before a push is leased against it. */
const MIRROR = "refs/hive/sync/remote";
const CONFIG = ".hive/sync.json";
const ROLES = ["hub", "worker"];
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const KEY_LEAF = "__key__";
const DEFAULT_INTERVAL_SEC = 30;

/** Refs only the hub may write; a worker fetches them and never pushes them. */
const HUB_ONLY = [NS + "/tasks", NS + "/mode"];

const SYNC_USAGE = [
  "hive sync — distributed git-ref sync (hub + headless workers)",
  "",
  "USAGE",
  "  hive sync init --role hub|worker --remote <ssh> [--name NAME]",
  "  hive sync once                       fetch remote refs, push local refs with CAS",
  "  hive sync loop [--interval SECONDS]  foreground sync loop (no daemon)",
  "",
  "  There is no heartbeat ref. Presence is derived from leases/board by",
  "  \"hive nodes list\". The hub is the only writer of task definitions (tasks,",
  "  mode); workers sync lease/board/run refs with force-with-lease CAS.",
  "  Configuration: " + CONFIG + ".",
].join("\n");

const NODES_USAGE = [
  "hive nodes — nodes derived from refs/hive/v1/lease and board",
  "",
  "USAGE",
  "  hive nodes list [--json]",
  "",
  "  online = the node holds at least one unexpired lease. current task and last",
  "  activity come from the lease/board blobs; runningTasks counts claimed tasks",
  "  whose owner is the node (or starts with \"<name>/\" / \"<name>:\").",
].join("\n");

class SyncError extends Error {
  constructor(message, code) {
    super(message);
    this.name = "SyncError";
    this.code = code;
  }
}

function fail(message, code) {
  throw new SyncError(message, code);
}

function git(cwd, args, options = {}) {
  return capture("git", args, { cwd, input: options.input });
}

function tail(text, limit = 500) {
  const value = String(text || "").trim();
  return value.length > limit ? "..." + value.slice(-limit) : value;
}

function unique(values) {
  return [...new Set(values)];
}

function repoTop(cwd) {
  const result = git(cwd, ["rev-parse", "--show-toplevel"]);
  if (result.code !== 0) {
    fail("not inside a git repository; distributed sync reads and writes git refs", 1);
  }
  return result.stdout.trim();
}

function configPath(top) {
  return path.join(top, CONFIG);
}

// ---------------------------------------------------------------- ref plumbing

function refSha(cwd, ref) {
  const result = git(cwd, ["rev-parse", "--verify", "--quiet", ref + "^{object}"]);
  return result.code === 0 ? result.stdout.trim() : null;
}

function listRefs(cwd, prefix) {
  const result = git(cwd, ["for-each-ref", "--format=%(refname) %(objectname)", prefix]);
  const refs = new Map();
  for (const line of result.stdout.split("\n")) {
    const at = line.indexOf(" ");
    if (at <= 0) continue;
    refs.set(line.slice(0, at), line.slice(at + 1).trim());
  }
  return refs;
}

function updateRef(cwd, ref, sha) {
  const result = git(cwd, ["update-ref", ref, sha]);
  if (result.code !== 0) fail("cannot update " + ref + ": " + tail(result.stderr), 1);
}

function readBlobJson(cwd, sha) {
  if (!sha) return null;
  const result = git(cwd, ["cat-file", "-p", sha]);
  if (result.code !== 0) return null;
  try {
    const value = JSON.parse(result.stdout);
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

/** Fetch remote refs/hive/v1/* into the local mirror. Returns canonical ref -> sha. */
function fetchRemote(top, remote) {
  const result = git(top, ["fetch", "--prune", "--no-tags", remote, "+" + NS + "/*:" + MIRROR + "/*"]);
  if (result.code !== 0) {
    fail("cannot reach remote " + remote + ": " + tail(result.stderr), 1);
  }
  const refs = new Map();
  for (const [ref, sha] of listRefs(top, MIRROR + "/")) {
    refs.set(NS + ref.slice(MIRROR.length), sha);
  }
  return refs;
}

function pushRef(top, remote, ref, sha, expected) {
  const lease = ref + ":" + (expected || "");
  const result = git(top, ["push", "--porcelain", "--force-with-lease=" + lease, remote, sha + ":" + ref]);
  if (result.code === 0) return { ok: true };
  return { ok: false, message: tail(result.stderr || result.stdout) };
}

// --------------------------------------------------------------------- config

function normalizeConfig(value, code) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail("invalid sync configuration: expected a JSON object; re-run hive sync init", code);
  }
  if (value.v !== 1) fail("unsupported sync configuration version " + value.v + "; re-run hive sync init", code);
  if (!ROLES.includes(value.role)) fail('invalid sync role "' + value.role + '": expected hub or worker', code);
  if (typeof value.remote !== "string" || value.remote.trim() === "") {
    fail("sync configuration needs a remote (ssh address); re-run hive sync init", code);
  }
  if (typeof value.name !== "string" || !NAME_RE.test(value.name)) {
    fail('invalid node name "' + value.name + '"; use letters, digits, ".", "_" or "-" (max 64)', code);
  }
  return { v: 1, role: value.role, remote: value.remote.trim(), name: value.name };
}

function readConfig(top) {
  const file = configPath(top);
  if (!fs.existsSync(file)) {
    fail("no " + CONFIG + "; run hive sync init --role hub|worker --remote <ssh> first", 1);
  }
  let value;
  try {
    value = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    fail("invalid " + CONFIG + " (not JSON); re-run hive sync init", 1);
  }
  return normalizeConfig(value, 1);
}

// ------------------------------------------------------------------- keyed refs

/** Decode refs/<kind>/<encoded key>/__key__ into [{ key, ref, sha, value }]. */
function listKeyedRefs(cwd, kind) {
  const prefix = NS + "/" + kind + "/";
  const entries = [];
  for (const [ref, sha] of listRefs(cwd, prefix)) {
    const rest = ref.slice(prefix.length);
    const raw = rest.endsWith("/" + KEY_LEAF) ? rest.slice(0, -1 * (KEY_LEAF.length + 1)) : rest;
    let key;
    try {
      key = raw.split("/").map((part) => decodeURIComponent(part)).join("/");
    } catch {
      key = raw;
    }
    entries.push({ key, ref, sha, value: readBlobJson(cwd, sha) });
  }
  return entries;
}

function parseTime(value) {
  if (typeof value !== "string") return NaN;
  return Date.parse(value);
}

// ------------------------------------------------------------------- once flow

function runOnce(top, config) {
  const remoteState = fetchRemote(top, config.remote);
  const localState = listRefs(top, NS + "/");
  const pushed = [];
  const skipped = [];
  const forbidden = config.role === "worker" ? new Set(HUB_ONLY) : new Set();

  for (const [ref, sha] of localState) {
    if (forbidden.has(ref)) {
      skipped.push({ ref, reason: "task definitions are written by the hub" });
      continue;
    }
    const expected = remoteState.get(ref) || null;
    if (expected === sha) continue;
    const result = pushRef(top, config.remote, ref, sha, expected);
    if (!result.ok) {
      // Re-read the remote so the next run starts from the truth, then stop loudly.
      try {
        fetchRemote(top, config.remote);
      } catch {
        // keep the original push error; the next sync reports an unreachable remote
      }
      fail(
        "push rejected for " + ref + ": " + result.message + "\n" +
        "  the remote moved while this node was writing; re-read it with hive sync once and retry",
        2,
      );
    }
    pushed.push(ref);
    remoteState.set(ref, sha);
  }

  // Refs this node did not push are adopted from the remote (workers follow the
  // hub's task definitions and mode; every node sees the shared lease/board refs).
  for (const [ref, sha] of remoteState) {
    if (pushed.includes(ref)) continue;
    if (localState.get(ref) === sha) continue;
    updateRef(top, ref, sha);
  }

  return {
    role: config.role,
    name: config.name,
    fetched: [...remoteState.keys()].sort(),
    pushed: pushed.sort(),
    skipped,
  };
}

function printResult(result) {
  const list = (values) => (values.length > 0 ? values.join(" ") : "(none)");
  process.stdout.write("fetched: " + list(result.fetched) + "\n");
  process.stdout.write("pushed: " + list(result.pushed) + "\n");
  process.stdout.write("skipped: " + (result.skipped.length > 0
    ? result.skipped.map((entry) => entry.ref + " (" + entry.reason + ")").join(", ")
    : "(none)") + "\n");
}

// ----------------------------------------------------------------------- init

function onlineNodeNames(top, mirrorRemote) {
  const names = new Set();
  const now = Date.now();
  const prefix = MIRROR + "/lease/";
  for (const [ref, sha] of listRefs(top, prefix)) {
    const value = readBlobJson(top, sha);
    if (!value) continue;
    const expiresAt = parseTime(value.expiresAt);
    if (Number.isFinite(expiresAt) && expiresAt > now && typeof value.agent === "string") {
      names.add(value.agent);
    }
  }
  return names;
}

function initCommand(cwd, argv) {
  let role = null;
  let remote = null;
  let name = null;
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "-h" || arg === "--help") {
      process.stdout.write(SYNC_USAGE + "\n");
      return 0;
    }
    if (arg === "--role" || arg === "--remote" || arg === "--name") {
      const value = argv[index + 1];
      if (value === undefined || value === "" || value.startsWith("--")) {
        fail("sync init: " + arg + " needs a value", 2);
      }
      if (arg === "--role") role = value;
      else if (arg === "--remote") remote = value;
      else name = value;
      index++;
      continue;
    }
    if (arg.startsWith("-")) fail("sync init: unknown option: " + arg, 2);
    fail("sync init: unexpected argument: " + arg, 2);
  }

  if (role === null) fail("sync init needs --role hub|worker", 2);
  if (!ROLES.includes(role)) fail('invalid --role "' + role + '": expected hub or worker', 2);
  if (remote === null) fail("sync init needs --remote <ssh>", 2);
  if (name === null) name = os.hostname();
  if (!NAME_RE.test(name)) {
    fail('invalid node name "' + name + '": use letters, digits, ".", "_" or "-" (max 64), or pass --name', 2);
  }

  const top = repoTop(cwd);
  fetchRemote(top, remote);
  const file = configPath(top);
  let previous = null;
  if (fs.existsSync(file)) {
    try {
      previous = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      previous = null;
    }
  }
  const sameNode = previous && previous.name === name && previous.remote === remote;
  if (!sameNode && onlineNodeNames(top).has(name)) {
    fail('node name "' + name + '" is already active on ' + remote + "; choose another with --name", 2);
  }

  const config = normalizeConfig({ v: 1, role, remote, name }, 2);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(config, null, 2) + "\n");
  process.stdout.write("wrote " + CONFIG + " (role=" + config.role + " name=" + config.name + " remote=" + config.remote + ")\n");
  return 0;
}

// ----------------------------------------------------------------------- once CLI

function onceCommand(cwd, argv) {
  if (argv.length > 0) {
    if (argv[0] === "-h" || argv[0] === "--help") {
      process.stdout.write(SYNC_USAGE + "\n");
      return 0;
    }
    fail("sync once: unexpected argument: " + argv[0], 2);
  }
  const top = repoTop(cwd);
  const config = readConfig(top);
  printResult(runOnce(top, config));
  return 0;
}

// ----------------------------------------------------------------------- loop

async function loopCommand(cwd, argv) {
  let interval = null;
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "-h" || arg === "--help") {
      process.stdout.write(SYNC_USAGE + "\n");
      return 0;
    }
    if (arg === "--interval") {
      const value = argv[index + 1];
      if (value === undefined) fail("sync loop: --interval needs a value", 2);
      interval = Number(value);
      index++;
      continue;
    }
    if (arg.startsWith("-")) fail("sync loop: unknown option: " + arg, 2);
    fail("sync loop: unexpected argument: " + arg, 2);
  }

  const top = repoTop(cwd);
  const config = readConfig(top);
  const seconds = interval === null ? DEFAULT_INTERVAL_SEC : interval;
  if (!Number.isFinite(seconds) || seconds <= 0) fail("sync loop: --interval must be a positive number of seconds", 2);

  process.stdout.write("sync loop: role=" + config.role + " name=" + config.name + " remote=" + config.remote + " interval=" + seconds + "s (foreground, no daemon)\n");
  process.on("SIGINT", () => {
    process.stdout.write("\nsync loop: stopped\n");
    process.exit(0);
  });

  for (;;) {
    try {
      printResult(runOnce(top, config));
    } catch (error) {
      if (!(error instanceof SyncError)) throw error;
      process.stderr.write("hive sync: " + error.message.replace(/\n/g, "\n  ") + "\n");
    }
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  }
}

// ----------------------------------------------------------------------- nodes

function readTasks(top) {
  const sha = refSha(top, NS + "/tasks");
  if (!sha) return [];
  const listing = git(top, ["ls-tree", "-r", sha]);
  if (listing.code !== 0) return [];
  const tasks = [];
  for (const line of listing.stdout.split("\n")) {
    const tab = line.indexOf("\t");
    if (tab <= 0) continue;
    const meta = line.slice(0, tab).trim().split(/\s+/);
    if (meta.length < 3 || meta[1] !== "blob") continue;
    const task = readBlobJson(top, meta[2]);
    if (task) tasks.push(task);
  }
  return tasks;
}

function ownerMatches(owner, name) {
  return owner === name || owner.startsWith(name + "/") || owner.startsWith(name + ":");
}

function deriveNodes(top, now = Date.now()) {
  const nodes = new Map();
  const touch = (name) => {
    if (!nodes.has(name)) {
      nodes.set(name, {
        name,
        online: false,
        currentTask: "",
        lastActivity: null,
        tasks: new Set(),
        boardTask: "",
      });
    }
    return nodes.get(name);
  };
  const later = (node, iso) => {
    const at = parseTime(iso);
    if (!Number.isFinite(at)) return;
    const current = node.lastActivity ? Date.parse(node.lastActivity) : NaN;
    if (!Number.isFinite(current) || at > current) node.lastActivity = new Date(at).toISOString();
  };

  for (const entry of listKeyedRefs(top, "lease")) {
    const value = entry.value;
    if (!value) continue;
    const agent = typeof value.agent === "string" && value.agent ? value.agent : entry.key;
    const node = touch(agent);
    const expiresAt = parseTime(value.expiresAt);
    if (Number.isFinite(expiresAt) && expiresAt > now) node.online = true;
    if (typeof value.task === "string" && value.task) node.tasks.add(value.task);
    later(node, value.startedAt);
  }

  for (const entry of listKeyedRefs(top, "board")) {
    const value = entry.value;
    if (!value) continue;
    const agent = typeof value.agent === "string" && value.agent ? value.agent : entry.key;
    const node = touch(agent);
    if (typeof value.task === "string" && value.task && value.state !== "idle") node.boardTask = value.task;
    later(node, value.updatedAt);
  }

  const tasks = readTasks(top);
  const rows = [];
  for (const node of nodes.values()) {
    const mine = tasks.filter((task) => task && task.state === "claimed" && typeof task.owner === "string" && ownerMatches(task.owner, node.name));
    const roles = unique(mine.map((task) => task.role).filter((role) => typeof role === "string" && role));
    const active = [...node.tasks];
    rows.push({
      name: node.name,
      role: roles.length === 1 ? roles[0] : "-",
      online: node.online,
      currentTask: node.boardTask || active.sort().at(-1) || "",
      lastActivity: node.lastActivity,
      runningTasks: mine.length,
    });
  }
  rows.sort((left, right) => left.name.localeCompare(right.name));
  return rows;
}

function nodesList(cwd, argv) {
  let json = false;
  for (const arg of argv) {
    if (arg === "--json") json = true;
    else if (arg === "-h" || arg === "--help") {
      process.stdout.write(NODES_USAGE + "\n");
      return 0;
    } else fail("nodes list: unexpected argument: " + arg, 2);
  }

  const top = repoTop(cwd);
  const rows = deriveNodes(top);
  if (json) {
    process.stdout.write(JSON.stringify(rows, null, 2) + "\n");
    return 0;
  }
  if (rows.length === 0) {
    process.stdout.write("no nodes: no leases or board entries in " + NS + "\n");
    return 0;
  }

  const cells = rows.map((row) => [
    row.name,
    row.role,
    row.online ? "yes" : "no",
    row.currentTask || "-",
    row.lastActivity || "-",
    String(row.runningTasks),
  ]);
  const header = ["NAME", "ROLE", "ONLINE", "CURRENT TASK", "LAST ACTIVITY", "RUNNING"];
  const widths = header.map((title, column) => Math.max(title.length, ...cells.map((row) => row[column].length)));
  const render = (row) => row.map((cell, column) => (column === row.length - 1 ? cell : cell.padEnd(widths[column] + 2))).join("");
  process.stdout.write(render(header) + "\n");
  for (const row of cells) process.stdout.write(render(row) + "\n");
  return 0;
}

// ----------------------------------------------------------------------- dispatch

function handleSyncError(error) {
  if (error instanceof SyncError) {
    process.stderr.write("hive sync: " + error.message.replace(/\n/g, "\n  ") + "\n");
    return error.code;
  }
  process.stderr.write("hive sync: " + (error && error.message ? error.message : String(error)) + "\n");
  return 1;
}

/** hive sync <init|once|loop>; returns the process exit code. */
export async function sync(argv, cwd = process.cwd()) {
  const [sub, ...rest] = argv;
  if (sub === undefined) {
    process.stderr.write(SYNC_USAGE + "\n");
    return 2;
  }
  if (sub === "-h" || sub === "--help" || sub === "help") {
    process.stdout.write(SYNC_USAGE + "\n");
    return 0;
  }
  try {
    if (sub === "init") return initCommand(cwd, rest);
    if (sub === "once") return onceCommand(cwd, rest);
    if (sub === "loop") return await loopCommand(cwd, rest);
    process.stderr.write("hive sync: unknown subcommand: " + sub + "\n\n" + SYNC_USAGE + "\n");
    return 2;
  } catch (error) {
    return handleSyncError(error);
  }
}

/** hive nodes list [--json]; returns the process exit code. */
export function nodes(argv, cwd = process.cwd()) {
  const [sub, ...rest] = argv;
  if (sub === undefined) {
    process.stderr.write(NODES_USAGE + "\n");
    return 2;
  }
  if (sub === "-h" || sub === "--help" || sub === "help") {
    process.stdout.write(NODES_USAGE + "\n");
    return 0;
  }
  try {
    if (sub === "list") return nodesList(cwd, rest);
    process.stderr.write("hive nodes: unknown subcommand: " + sub + "\n\n" + NODES_USAGE + "\n");
    return 2;
  } catch (error) {
    if (error instanceof SyncError) {
      process.stderr.write("hive nodes: " + error.message.replace(/\n/g, "\n  ") + "\n");
      return error.code;
    }
    process.stderr.write("hive nodes: " + (error && error.message ? error.message : String(error)) + "\n");
    return 1;
  }
}
