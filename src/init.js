import fs from "node:fs";
import path from "node:path";
import { runInherit } from "./exec.js";
import { resolveCore } from "./route.js";
import { syncAgentsMd } from "./agents-md.js";
import { installClaudeHook } from "./hooks.js";
import { BUILTIN_ROLES, backfillBuiltinRoles } from "./roles.js";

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

export function init(repo, { force = false, quiet = false } = {}) {
  const steps = [];
  const stateDir = path.join(repo, ".hive");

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
    label: ".hive/roles.yaml",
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
    steps.push({ label: ".hive/roles/" + role + ".md", code: 0, note: existed ? (force ? "rewritten" : "kept") : "created" });
  }

  // The Chinese queen contract ships as a reference translation next to the
  // active English one (the queen injects .hive/roles/queen.md); --force refreshes it too.
  const queenZh = path.join(stateDir, "roles", "queen.zh-CN.md");
  const zhFresh = fs.readFileSync(template(path.join("roles", "queen.zh-CN.md")), "utf8");
  const zhExisted = fs.existsSync(queenZh);
  writeIfMissing(queenZh, zhFresh, force);
  steps.push({ label: ".hive/roles/queen.zh-CN.md", code: 0, note: zhExisted ? (force ? "rewritten" : "kept") : "created" });

  // DSH project skill: discovered from <repo>/.dsh/skills/<name>/SKILL.md, so the
  // queen can load the responsibility checklist and command examples on demand.
  const skillTarget = path.join(repo, ".dsh", "skills", "hive-queen", "SKILL.md");
  const wroteSkill = writeIfMissing(skillTarget, fs.readFileSync(template(path.join("skills", "hive-queen", "SKILL.md")), "utf8"), force);
  steps.push({ label: ".dsh/skills/hive-queen/SKILL.md", code: 0, note: wroteSkill ? "created" : "kept" });

  const claude = installClaudeHook(repo);
  steps.push({ label: ".claude/settings.json (hive guard)", code: 0, note: claude.note });

  const agentsBlock = fs.readFileSync(template("AGENTS.md"), "utf8");
  const agents = syncAgentsMd(repo, agentsBlock);
  steps.push({ label: "AGENTS.md", code: 0, note: agents.changed ? "synced" : "kept" });

  if (!quiet) {
    for (const step of steps) {
      process.stdout.write((step.code === 0 ? "ok   " : "fail ") + step.label + (step.note ? " (" + step.note + ")" : "") + "\n");
    }
    process.stdout.write("\nnext: hive-tasks add --title \"first task\" --role coder --scope <path>\n");
    process.stdout.write("      hive board\n");
  }

  return steps.some((step) => step.code !== 0) ? 1 : 0;
}
