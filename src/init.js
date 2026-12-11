import fs from "node:fs";
import path from "node:path";
import { capture, runInherit } from "./exec.js";
import { resolveCore } from "./route.js";
import { syncAgentsMd } from "./agents-md.js";
import { installClaudeHook } from "./hooks.js";
import { BUILTIN_ROLES, backfillBuiltinRoles } from "./roles.js";
import { installService } from "./service-install.js";
import { addGitExcludes, displayPath, isTracked } from "./stealth.js";

const ROLE_FILES = BUILTIN_ROLES;

function template(name) {
  return path.resolve(import.meta.dirname, "..", "templates", name);
}

function writeIfMissing(target, content, force) {
  if (fs.existsSync(target) && !force) return false;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
  return true;
}

// Host bindings: Claude Code slash command + subagent, and the Codex equivalents.
// Template-managed like the role contracts: a plain init keeps an existing file, --force
// refreshes it. Paths are repository-relative so they land where each host looks for them.
const BINDINGS = [
  ["commands/queen.md", ".claude/commands/queen.md"],
  ["agents/hive-worker.md", ".claude/agents/hive-worker.md"],
  ["codex/prompts/queen.md", ".codex/prompts/queen.md"],
  ["codex/agents/hive-worker.toml", ".codex/agents/hive-worker.toml"],
];

/**
 * Add the hive MCP server to an existing .mcp.json without touching anything else.
 * A file that cannot be parsed is left byte-for-byte alone (even with --force): merging
 * user configuration always beats overwriting it. Returns the step note.
 */
function mergeMcpServer(target, entry) {
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(target, "utf8"));
  } catch {
    return "skipped (unreadable JSON)";
  }
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) return "skipped (not a JSON object)";
  const servers = doc.mcpServers ?? {};
  if (servers === null || typeof servers !== "object" || Array.isArray(servers)) {
    return "skipped (mcpServers is not an object)";
  }
  if (servers.hive) return "kept (hive MCP server present)";
  doc.mcpServers = { ...servers, hive: entry };
  fs.writeFileSync(target, JSON.stringify(doc, null, 2) + "\n");
  return "merged (hive MCP server added)";
}

/** Has this repository already been wired (roles are the marker init writes)? */
export function isInitialized(repo) {
  try {
    return fs.existsSync(path.join(repo, ".hive", "roles.yaml"));
  } catch {
    return false;
  }
}

/** Runtime state hive generates: ignored by the baseline commit, never staged. */
const BASELINE_IGNORES = ['.hive/runs/', '.hive/events.jsonl'];

/**
 * git init alone leaves an unborn branch: workers and merge-on-commit need a HEAD, and a
 * new project has no .gitignore (so a blanket add would swallow user docs and hive state).
 * Create ONE empty baseline commit instead of staging anything, and add the hive runtime
 * entries to .gitignore when the file exists or has to be created. Idempotent: a repo
 * that already has a commit is left alone.
 *
 * @returns {{ created: boolean, note: string }}
 */
export function ensureBaselineCommit(repo) {
  const head = capture("git", ["rev-parse", "--verify", "--quiet", "HEAD"], { cwd: repo });
  if (head.code === 0) return { created: false, note: "kept (HEAD present)" };
  // Write the ignore entries but never stage anything: the baseline is a pure empty-tree
  // commit, so files the user (or a previous hive run) staged can never leak into it.
  const ignorePath = path.join(repo, ".gitignore");
  let ignore = "";
  try {
    ignore = fs.readFileSync(ignorePath, "utf8");
  } catch {
    ignore = "";
  }
  const missing = BASELINE_IGNORES.filter((entry) => !ignore.split(/\r?\n/).includes(entry));
  if (missing.length > 0) {
    const prefix = ignore === "" || ignore.endsWith("\n") ? ignore : ignore + "\n";
    fs.writeFileSync(ignorePath, prefix + missing.join("\n") + "\n");
  }
  const tree = capture("git", ["hash-object", "-t", "tree", "/dev/null"], { cwd: repo });
  const treeSha = tree.code === 0 ? tree.stdout.trim() : "";
  if (treeSha === "") return { created: false, note: "skipped (cannot build an empty tree)" };
  const message = "chore: hive baseline";
  let made = capture("git", ["commit-tree", treeSha, "-m", message], { cwd: repo });
  if (made.code !== 0) {
    // A fresh machine may lack user.name/user.email; the baseline is hive's own commit.
    made = capture("git", [
      "-c", "user.name=Hive", "-c", "user.email=hive@localhost",
      "commit-tree", treeSha, "-m", message,
    ], { cwd: repo });
  }
  const sha = made.code === 0 ? made.stdout.trim() : "";
  if (sha === "") return { created: false, note: "skipped (" + (made.stderr.trim() || "git commit-tree failed") + ")" };
  const updated = capture("git", ["update-ref", "HEAD", sha], { cwd: repo });
  if (updated.code !== 0) return { created: false, note: "skipped (" + (updated.stderr.trim() || "git update-ref failed") + ")" };
  return { created: true, note: missing.length > 0 ? "created (empty commit + .gitignore)" : "created (empty commit)" };
}
export function init(repo, { force = false, quiet = false, stealth = false, service = false } = {}) {
  const steps = [];
  const stateDir = path.join(repo, ".hive");
  const excluded = [];
  const skipped = [];

  // Every init path needs git: rerere is a local git config, and stealth additionally
  // writes .git/info/exclude and checks tracked-ness.
  const git = capture("git", ["rev-parse", "--show-toplevel"], { cwd: repo });
  if (git.code !== 0) {
    process.stderr.write(stealth
      ? "hive init: --stealth needs a git repository (it writes .git/info/exclude)\n"
      : "hive init: not inside a git repository; run git init first\n");
    return 1;
  }

  // Conflict reuse: record each conflict's pre/post images and the resolution so the
  // same conflict is filled in automatically next time. Only rerere.enabled is set —
  // rerere.autoupdate stays unset so a reuse never stages files silently. Idempotent.
  const rerereBefore = capture("git", ["config", "--local", "--get", "rerere.enabled"], { cwd: repo });
  const rerereWas = rerereBefore.code === 0 && rerereBefore.stdout.trim() === "true";
  const rerereSet = rerereWas ? { code: 0 } : capture("git", ["config", "--local", "rerere.enabled", "true"], { cwd: repo });
  steps.push({
    label: "git rerere",
    code: rerereSet.code === 0 ? 0 : 1,
    note: rerereSet.code !== 0 ? "could not enable rerere" : rerereWas ? "already enabled" : "enabled (conflict reuse)",
  });

  // merge-on-commit installs last: it chains whatever hook is already there, so
  // running it before hive-consensus would let consensus overwrite the merge hook.
  for (const [name, label] of [["board", "hive-consensus"], ["tasks", "hive-tasks"], ["commit", "merge-on-commit"]]) {
    const binary = resolveCore(name, repo);
    const code = runInherit(binary.command, [...binary.args, "init"], { cwd: repo });
    steps.push({ label: label + " init", code });
  }

  const rolesPath = path.join(stateDir, "roles.yaml");
  const wroteRoles = writeIfMissing(rolesPath, fs.readFileSync(template("roles.yaml"), "utf8"));
  // --force only repairs the scaffolding: it appends built-in roles an older init did not
  // write and refreshes their contracts below, but never rewrites roles.yaml entries.
  const backfilled = !wroteRoles && force ? backfillBuiltinRoles(rolesPath).added : [];
  steps.push({
    label: displayPath(repo, rolesPath),
    code: 0,
    note: wroteRoles ? "created" : backfilled.length > 0 ? "added " + backfilled.join(", ") : "kept",
  });

  // Built-in contracts are template-managed: a plain init keeps an existing file, while
  // --force rewrites it so an older repository picks up contract fixes. Custom role
  // files are never in ROLE_FILES, so they are never touched.
  for (const role of ROLE_FILES) {
    const target = path.join(stateDir, "roles", role + ".md");
    const fresh = fs.readFileSync(template(path.join("roles", role + ".md")), "utf8");
    const existed = fs.existsSync(target);
    writeIfMissing(target, fresh, force);
    steps.push({ label: displayPath(repo, target), code: 0, note: existed ? (force ? "rewritten" : "kept") : "created" });
  }

  // The Chinese queen contract ships as a reference translation next to the
  // active English one (the queen injects .hive/roles/queen.md); --force refreshes it too.
  const queenZh = path.join(stateDir, "roles", "queen.zh-CN.md");
  const zhFresh = fs.readFileSync(template(path.join("roles", "queen.zh-CN.md")), "utf8");
  const zhExisted = fs.existsSync(queenZh);
  writeIfMissing(queenZh, zhFresh, force);
  steps.push({ label: displayPath(repo, queenZh), code: 0, note: zhExisted ? (force ? "rewritten" : "kept") : "created" });

  // DSH project skill: normally <repo>/.dsh/skills/<name>/SKILL.md. Stealth keeps every
  // generated artifact under .hive/, which is excluded as a whole.
  const skillTarget = stealth
    ? path.join(stateDir, "skills", "hive-queen", "SKILL.md")
    : path.join(repo, ".dsh", "skills", "hive-queen", "SKILL.md");
  const wroteSkill = writeIfMissing(skillTarget, fs.readFileSync(template(path.join("skills", "hive-queen", "SKILL.md")), "utf8"), force);
  steps.push({ label: displayPath(repo, skillTarget), code: 0, note: wroteSkill ? "created" : "kept" });

  // Queen takeover bindings: /queen and the hive-worker subagent for Claude Code, the
  // prompt and agent file for Codex. Stealth writes them untracked and excludes them.
  for (const [source, rel] of BINDINGS) {
    const target = path.join(repo, rel);
    if (stealth && isTracked(repo, rel)) {
      skipped.push(rel + " (tracked)");
      steps.push({ label: rel, code: 0, note: "skipped (tracked)" });
      continue;
    }
    const existed = fs.existsSync(target);
    writeIfMissing(target, fs.readFileSync(template(source), "utf8"), force);
    steps.push({ label: rel, code: 0, note: existed ? (force ? "rewritten" : "kept") : "created" });
    if (stealth) excluded.push(rel);
  }

  // .mcp.json is merged, never replaced: the hive server is added beside the owner's
  // servers, an existing hive entry is kept, and unreadable JSON is left alone.
  const mcpRel = ".mcp.json";
  const mcpTarget = path.join(repo, mcpRel);
  const mcpHive = JSON.parse(fs.readFileSync(template("mcp.json"), "utf8")).mcpServers.hive;
  if (stealth && isTracked(repo, mcpRel)) {
    skipped.push(mcpRel + " (tracked)");
    steps.push({ label: mcpRel, code: 0, note: "skipped (tracked)" });
  } else {
    let mcpNote;
    if (fs.existsSync(mcpTarget)) {
      mcpNote = mergeMcpServer(mcpTarget, mcpHive);
    } else {
      fs.mkdirSync(path.dirname(mcpTarget), { recursive: true });
      fs.writeFileSync(mcpTarget, JSON.stringify({ mcpServers: { hive: mcpHive } }, null, 2) + "\n");
      mcpNote = "created";
    }
    steps.push({ label: mcpRel, code: 0, note: mcpNote });
    if (stealth) excluded.push(mcpRel);
  }

  if (stealth) {
    // Guard hook: the local settings file is untracked and excluded below, so the host
    // still runs hive guard without a tracked .claude/settings.json change.
    if (isTracked(repo, ".claude/settings.json")) skipped.push(".claude/settings.json (tracked)");
    if (isTracked(repo, ".claude/settings.local.json")) {
      skipped.push(".claude/settings.local.json (tracked)");
      steps.push({ label: ".claude/settings.local.json (hive guard)", code: 0, note: "skipped (tracked)" });
    } else {
      const local = installClaudeHook(repo, { local: true });
      steps.push({ label: ".claude/settings.local.json (hive guard)", code: 0, note: local.note });
    }
  } else {
    const claude = installClaudeHook(repo);
    steps.push({ label: ".claude/settings.json (hive guard)", code: 0, note: claude.note });
  }

  const agentsBlock = fs.readFileSync(template("AGENTS.md"), "utf8");
  // Both host files carry the SAME managed block: Codex/DSH read AGENTS.md, Claude Code
  // reads CLAUDE.md. Keeping one block source in both files prevents divergent rules.
  for (const hostFile of ["AGENTS.md", "CLAUDE.md"]) {
    if (stealth && isTracked(repo, hostFile)) {
      skipped.push(hostFile + " (tracked)");
      steps.push({ label: hostFile, code: 0, note: "skipped (tracked)" });
      continue;
    }
    const agents = syncAgentsMd(repo, agentsBlock, hostFile);
    steps.push({ label: hostFile, code: 0, note: agents.changed ? "synced" : "kept" });
    if (stealth) excluded.push(hostFile);
  }

  if (stealth) {
    excluded.unshift(".hive/", ".claude/settings.local.json");
    const excludeResult = addGitExcludes(repo, excluded);
    steps.push({
      label: ".git/info/exclude",
      code: excludeResult.file ? 0 : 1,
      note: excludeResult.file ? "excluded " + excluded.length + " path(s)" : "could not resolve .git/info/exclude",
    });
  }

  // --service finishes the headless setup: unit generated, installed into the
  // user's service manager, enabled at boot and started now.
  if (service) {
    const installed = installService({ repo });
    steps.push({ label: "service", code: installed.ok ? 0 : 1, note: installed.platform + " " + installed.unitPath });
  }

  // A repository without HEAD blocks every worker: make the baseline commit once, here,
  // instead of asking the human to stage and commit (which would stage their docs and
  // hive state too). Stealth promises nothing tracked is modified, so it opts out.
  if (!stealth) {
    const baseline = ensureBaselineCommit(repo);
    steps.push({ label: "git baseline", code: 0, note: baseline.note });
  }

  if (!quiet) {
    for (const step of steps) {
      process.stdout.write((step.code === 0 ? "ok   " : "fail ") + step.label + (step.note ? " (" + step.note + ")" : "") + "\n");
    }
    if (stealth) {
      process.stdout.write("\nstealth: local-only install, nothing tracked was modified\n");
      for (const entry of excluded) process.stdout.write("excluded  " + entry + "\n");
      for (const entry of skipped) process.stdout.write("skipped   " + entry + "\n");
    }
    process.stdout.write("\nnext: hive-tasks add --title \"first task\" --role coder --scope <path>\n");
    process.stdout.write("      hive board\n");
  }

  return steps.some((step) => step.code !== 0) ? 1 : 0;
}
