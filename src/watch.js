import fs from "node:fs";
import path from "node:path";
import { capture } from "./exec.js";

const WATCH_FILE = path.join(".hive", "watch.json");

const USAGE = [
  "hive watch — read-only cross-repository subscriptions in .hive/watch.json",
  "",
  "USAGE",
  "  hive watch list [--json]",
  "  hive watch add --name NAME --repo /path --ref REF --paths a,b [--create-tasks] [--force]",
  "  hive watch rm --name NAME",
  "",
  "  The file is read by the resident supervisor (dsh-hive-runner) and the watched",
  "  repository is never written. add validates that --repo is a git repository and",
  "  that --paths is not empty; a duplicate --name errors unless --force replaces it.",
  "  Unknown fields in the JSON file are preserved.",
].join("\n");

class WatchError extends Error {
  constructor(message, code) {
    super(message);
    this.name = "WatchError";
    this.code = code;
  }
}

function fail(message, code) {
  throw new WatchError(message, code);
}

function stdout(text) {
  process.stdout.write(text);
}

function stderr(text) {
  process.stderr.write(text);
}

function repoRoot(cwd) {
  const result = capture("git", ["rev-parse", "--show-toplevel"], { cwd });
  if (result.code !== 0) fail("not inside a git repository; run hive watch from a repository", 1);
  return result.stdout.trim();
}

function watchPath(root) {
  return path.join(root, WATCH_FILE);
}

function readWatchFile(root) {
  const file = watchPath(root);
  if (!fs.existsSync(file)) return { file, data: { watches: [] }, exists: false };
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    fail("invalid " + WATCH_FILE + " (not JSON); fix or remove the file", 1);
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    fail("invalid " + WATCH_FILE + " (expected a JSON object with a watches array)", 1);
  }
  if (!Array.isArray(data.watches)) data.watches = [];
  return { file, data, exists: true };
}

function writeWatchFile(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
}

function watchEntries(data) {
  return data.watches.filter((entry) => entry !== null && typeof entry === "object" && !Array.isArray(entry));
}

function takeValue(argv, index, flag) {
  const value = argv[index + 1];
  if (value === undefined || value === "" || value.startsWith("--")) {
    fail("watch: " + flag + " needs a value", 2);
  }
  return value;
}

function parsePaths(raw) {
  const seen = new Set();
  const paths = [];
  for (const part of String(raw).split(",")) {
    const item = part.trim();
    if (item === "" || seen.has(item)) continue;
    seen.add(item);
    paths.push(item);
  }
  if (paths.length === 0) fail("watch add: --paths needs at least one path (comma separated)", 2);
  return paths;
}

function resolveTarget(cwd, value) {
  const target = path.resolve(cwd, value);
  let stat = null;
  try {
    stat = fs.statSync(target);
  } catch {
    stat = null;
  }
  if (!stat || !stat.isDirectory()) fail("watch add: --repo is not a directory: " + target, 2);
  const git = capture("git", ["rev-parse", "--git-dir"], { cwd: target });
  if (git.code !== 0) fail("watch add: --repo is not a git repository: " + target, 2);
  return target;
}

function renderTable(rows, header) {
  const widths = header.map((title, column) => Math.max(title.length, ...rows.map((row) => row[column].length)));
  const render = (row) => row.map((cell, column) => (column === row.length - 1 ? cell : cell.padEnd(widths[column] + 2))).join("");
  stdout(render(header) + "\n");
  for (const row of rows) stdout(render(row) + "\n");
}

function listCommand(root, argv) {
  let json = false;
  for (const arg of argv) {
    if (arg === "--json") json = true;
    else if (arg === "-h" || arg === "--help") {
      stdout(USAGE + "\n");
      return 0;
    } else fail("watch list: unexpected argument: " + arg, 2);
  }

  const { data } = readWatchFile(root);
  if (json) {
    stdout(JSON.stringify(data, null, 2) + "\n");
    return 0;
  }

  const watches = watchEntries(data);
  if (watches.length === 0) {
    stdout("no watches in " + WATCH_FILE + "\n");
    return 0;
  }
  const rows = watches.map((watch) => [
    typeof watch.name === "string" ? watch.name : "-",
    typeof watch.repo === "string" ? watch.repo : "-",
    typeof watch.ref === "string" ? watch.ref : "-",
    Array.isArray(watch.paths) ? watch.paths.join(", ") : "-",
    watch.createTasks === true ? "yes" : "no",
  ]);
  renderTable(rows, ["NAME", "TARGET", "REF", "PATHS", "CREATE TASKS"]);
  return 0;
}

function addCommand(root, cwd, argv) {
  let name = null;
  let repo = null;
  let ref = null;
  let paths = null;
  let createTasks = false;
  let force = false;

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--create-tasks") {
      createTasks = true;
    } else if (arg === "--force") {
      force = true;
    } else if (arg === "-h" || arg === "--help") {
      stdout(USAGE + "\n");
      return 0;
    } else if (arg === "--name" || arg === "--repo" || arg === "--ref" || arg === "--paths") {
      const value = takeValue(argv, index, arg);
      index++;
      if (arg === "--name") name = value.trim();
      else if (arg === "--repo") repo = value.trim();
      else if (arg === "--ref") ref = value.trim();
      else paths = parsePaths(value);
    } else {
      fail("watch add: unknown option: " + arg, 2);
    }
  }

  if (name === null || name === "") fail("watch add needs --name", 2);
  if (repo === null || repo === "") fail("watch add needs --repo /path/to/repo", 2);
  if (ref === null || ref === "") fail("watch add needs --ref (for example main or refs/heads/main)", 2);
  if (paths === null) fail("watch add needs --paths a,b", 2);

  const target = resolveTarget(cwd, repo);
  const { file, data } = readWatchFile(root);
  const entries = data.watches;
  const index = entries.findIndex((entry) => entry !== null && typeof entry === "object" && entry.name === name);
  if (index >= 0 && !force) {
    fail('watch "' + name + '" already exists; use --force to replace it', 2);
  }

  const entry = index >= 0
    ? { ...entries[index], name, repo: target, ref, paths, createTasks }
    : { name, repo: target, ref, paths, createTasks };
  if (index >= 0) entries[index] = entry;
  else entries.push(entry);
  writeWatchFile(file, data);

  stdout((index >= 0 ? "updated" : "added") + ' watch "' + name + '" (' + target + " @ " + ref +
    ", " + paths.length + " path(s)" + (createTasks ? ", createTasks" : "") + ")\n");
  return 0;
}

function removeCommand(root, argv) {
  let name = null;
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "-h" || arg === "--help") {
      stdout(USAGE + "\n");
      return 0;
    }
    if (arg === "--name") {
      name = takeValue(argv, index, arg).trim();
      index++;
      continue;
    }
    if (arg.startsWith("-")) fail("watch rm: unknown option: " + arg, 2);
    fail("watch rm: unexpected argument: " + arg, 2);
  }
  if (name === null || name === "") fail("watch rm needs --name", 2);

  const { file, data } = readWatchFile(root);
  const index = data.watches.findIndex((entry) => entry !== null && typeof entry === "object" && entry.name === name);
  if (index < 0) fail('watch "' + name + '" not found in ' + WATCH_FILE, 2);
  data.watches.splice(index, 1);
  writeWatchFile(file, data);
  stdout('removed watch "' + name + '" from ' + WATCH_FILE + "\n");
  return 0;
}

/** hive watch <list|add|rm>; returns the process exit code. */
export function watch(argv, cwd = process.cwd()) {
  const [sub, ...rest] = argv;
  if (sub === undefined) {
    stderr(USAGE + "\n");
    return 2;
  }
  if (sub === "-h" || sub === "--help" || sub === "help") {
    stdout(USAGE + "\n");
    return 0;
  }
  if (!["list", "add", "rm", "remove"].includes(sub)) {
    stderr("hive watch: unknown subcommand: " + sub + "\n\n" + USAGE + "\n");
    return 2;
  }
  if (rest.includes("-h") || rest.includes("--help")) {
    stdout(USAGE + "\n");
    return 0;
  }

  try {
    const root = repoRoot(cwd);
    if (sub === "list") return listCommand(root, rest);
    if (sub === "add") return addCommand(root, cwd, rest);
    return removeCommand(root, rest);
  } catch (error) {
    if (error instanceof WatchError) {
      stderr("hive watch: " + error.message + "\n");
      return error.code;
    }
    stderr("hive watch: " + (error && error.message ? error.message : String(error)) + "\n");
    return 1;
  }
}
