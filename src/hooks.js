import fs from "node:fs";
import path from "node:path";

/** The matcher and command hive installs into a host's pre-tool-use hook list. */
export const MATCHER = "Write|Edit|MultiEdit";
/**
 * Portable hook command: a global install runs directly, an npx-only install
 * falls back to npx. The guard is announce-only, so a failed fallback (offline)
 * must not block the tool call — hence the trailing `|| true`.
 */
export const COMMAND = "command -v hive >/dev/null 2>&1 && hive guard --from-stdin || npx -y @d86e/hive guard --from-stdin; true";

function settingsPath(repo) {
  return path.join(repo, ".claude", "settings.json");
}

/** Local-only settings file: untracked in normal repos and excluded by --stealth. */
function localSettingsPath(repo) {
  return path.join(repo, ".claude", "settings.local.json");
}

function readSettings(file) {
  if (!fs.existsSync(file)) return { ok: true, value: {} };
  try {
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    if (value === null || typeof value !== "object" || Array.isArray(value)) return { ok: false };
    return { ok: true, value };
  } catch {
    return { ok: false };
  }
}

function carriesGuard(entry) {
  const hooks = Array.isArray(entry?.hooks) ? entry.hooks : [];
  return hooks.some((hook) => typeof hook?.command === "string" && hook.command.includes("hive guard"));
}

/**
 * Teach a coding host to run hive guard before it writes a file.
 * Merges into .claude/settings.json (or .claude/settings.local.json with local: true):
 * other keys, other hook kinds and other tools' entries are left exactly as they were.
 * Unreadable JSON is never overwritten; the caller reports it instead.
 */
export function installClaudeHook(repo, { local = false } = {}) {
  const file = local ? localSettingsPath(repo) : settingsPath(repo);
  const current = readSettings(file);
  if (!current.ok) return { changed: false, file, note: "unreadable, left alone" };

  const settings = current.value;
  settings.hooks = settings.hooks && typeof settings.hooks === "object" ? settings.hooks : {};
  const list = Array.isArray(settings.hooks.PreToolUse) ? settings.hooks.PreToolUse : [];
  if (list.some(carriesGuard)) return { changed: false, file, note: "kept" };

  list.push({ matcher: MATCHER, hooks: [{ type: "command", command: COMMAND }] });
  settings.hooks.PreToolUse = list;

  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(settings, null, 2) + "\n");
  return { changed: true, file, note: "installed" };
}

/** Doctor view: is a hive guard command registered for write tools (normal or local settings)? */
export function checkClaudeHook(repo) {
  for (const file of [settingsPath(repo), localSettingsPath(repo)]) {
    const current = readSettings(file);
    if (!current.ok) return { ok: false, file, detail: "unreadable JSON" };
    const list = Array.isArray(current.value.hooks?.PreToolUse) ? current.value.hooks.PreToolUse : [];
    const hit = list.find(carriesGuard);
    if (hit) return { ok: true, file, detail: file + " (" + hit.matcher + ")" };
  }
  return { ok: false, file: settingsPath(repo), detail: "missing (run hive init)" };
}
