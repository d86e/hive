import fs from "node:fs";
import path from "node:path";
import { capture } from "./exec.js";

/** Markers for the local-exclude block; rewriting the block is idempotent. */
export const BEGIN = "# hive stealth begin (local-only state; added by hive init --stealth)";
export const END = "# hive stealth end";

/** Is a repo-relative path tracked by git? */
export function isTracked(repo, relPath) {
  return capture("git", ["ls-files", "--error-unmatch", "--", relPath], { cwd: repo }).code === 0;
}

/** Absolute path of this checkout's .git/info/exclude (worktrees included). */
export function excludeFile(repo) {
  const result = capture("git", ["rev-parse", "--git-path", "info/exclude"], { cwd: repo });
  if (result.code !== 0) return null;
  const value = result.stdout.trim();
  return path.isAbsolute(value) ? value : path.resolve(repo, value);
}

/**
 * Put one marked block in .git/info/exclude listing the local-only paths stealth mode
 * writes. The user's own exclude lines are preserved; re-running rewrites the block only.
 * Returns { file, entries } (file is null when the git path cannot be resolved).
 */
export function addGitExcludes(repo, entries) {
  const file = excludeFile(repo);
  if (!file) return { file: null, entries: [] };
  const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const block = [BEGIN, ...entries, END].join("\n");

  const begin = current.indexOf(BEGIN);
  const end = current.indexOf(END);
  let next;
  if (begin >= 0 && end > begin) {
    next = current.slice(0, begin) + block + current.slice(end + END.length);
  } else {
    const separator = current === "" || current.endsWith("\n") ? "" : "\n";
    const lead = current === "" ? "" : "\n";
    next = current + separator + lead + block + "\n";
  }

  if (next !== current) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, next);
  }
  return { file, entries };
}

/** Relative path with POSIX separators, for output. */
export function displayPath(repo, target) {
  return path.relative(repo, target).split(path.sep).join("/");
}
