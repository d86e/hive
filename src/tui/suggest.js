/** Strip the leading slash(es) so "//events" and "/events" dispatch alike. */
export function normalizeCommand(line) {
  return String(line).trim().replace(/^\/+/, "");
}

/** Every slash command the TUI accepts, in palette order. */
export const COMMAND_NAMES = [
  // views
  "help", "board", "events", "collapse", "think", "quit",
  // executor
  "adapter",
  // card actions (by title or id)
  "task", "add", "claim", "done", "fail", "retry", "rm",
  // governance
  "limit", "pause", "resume", "archive",
  // read-only helpers a human actually runs
  "doctor", "watch",
];

/** Short hive verbs exposed 1:1 as /<name> <args>. */
export const PASSTHROUGH = {
  doctor: ["doctor"],
  watch: ["watch"],
};

/**
 * Commands suggested for the current prompt. Returns null when the palette is
 * closed (no leading "/", or the user already typed arguments).
 */
export function suggest(text) {
  const value = typeof text === "string" ? text : "";
  if (!value.startsWith("/")) return null;
  const token = value.slice(1);
  if (token.includes(" ")) return null;
  const needle = token.toLowerCase();
  return COMMAND_NAMES.filter((name) => name.startsWith(needle));
}
