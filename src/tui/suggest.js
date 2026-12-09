/** Slash-command names, in the order the palette lists them. */
export const COMMAND_NAMES = ["help", "board", "events", "collapse", "think", "adapter", "install", "quit"];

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
