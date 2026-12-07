import fs from "node:fs";
import path from "node:path";
import { capture } from "./exec.js";
import { resolveCore } from "./route.js";
import { checkClaudeHook } from "./hooks.js";

export function doctor(repo) {
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok, detail });

  const git = capture("git", ["rev-parse", "--show-toplevel"], { cwd: repo });
  add("git repository", git.code === 0, git.code === 0 ? git.stdout.trim() : "not a git repository");

  const head = capture("git", ["rev-parse", "--verify", "--quiet", "HEAD"], { cwd: repo });
  add("HEAD exists", head.code === 0, head.code === 0 ? head.stdout.trim().slice(0, 12) : "no commits yet");

  for (const name of ["tasks", "board", "run", "commit"]) {
    const binary = resolveCore(name, repo);
    const version = capture(binary.command, [...binary.args, "--version"], { cwd: repo });
    add(name + " binary", version.code === 0, version.code === 0 ? version.stdout.trim() : "not found: " + binary.command);
  }

  const rerere = capture("git", ["config", "--local", "--get", "rerere.enabled"], { cwd: repo });
  const rerereEnabled = rerere.code === 0 && rerere.stdout.trim() === "true";
  add("git rerere", rerereEnabled, rerereEnabled ? "enabled (conflict reuse)" : "disabled (run hive init)");

  const tasksRef = capture("git", ["rev-parse", "--verify", "--quiet", "refs/hive/v1/tasks"], { cwd: repo });
  add("task ref", tasksRef.code === 0, tasksRef.code === 0 ? "refs/hive/v1/tasks" : "empty (run hive-tasks add)");

  const rolesPath = path.join(repo, ".hive", "roles.yaml");
  add("roles.yaml", fs.existsSync(rolesPath), fs.existsSync(rolesPath) ? rolesPath : "missing (run hive init)");

  let hook = null;
  const hookPath = capture("git", ["rev-parse", "--git-path", "hooks/pre-commit"], { cwd: repo });
  if (hookPath.code === 0) {
    hook = path.resolve(repo, hookPath.stdout.trim());
    add("pre-commit hook", fs.existsSync(hook), fs.existsSync(hook) ? hook : "missing (run moc init)");
  }

  const claude = checkClaudeHook(repo);
  add("guard hook", claude.ok, claude.detail);

  for (const check of checks) process.stdout.write((check.ok ? "ok   " : "warn ") + check.name.padEnd(18) + check.detail + "\n");
  return checks.every((check) => check.ok) ? 0 : 1;
}
