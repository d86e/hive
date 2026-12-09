/** Every slash command the TUI accepts, in palette order. */
export const COMMAND_NAMES = [
  // views
  "help", "board", "events", "collapse", "think", "quit",
  // adapters
  "adapter",
  // card actions (by title or id)
  "add", "claim", "done", "fail", "retry", "rm",
  // governance
  "limit", "pause", "resume", "archive", "init", "roles",
  // hive passthrough
  "tasks", "intervene", "review", "anomalies", "supervise", "service",
  "run", "plan", "gc", "lesson", "mode", "guard", "release", "renew",
  "verdict", "recall", "commit", "stats", "doctor", "sync", "nodes", "watch",
];

/** hive subcommands exposed 1:1 as /<name> <args>. */
export const PASSTHROUGH = {
  tasks: ["tasks"],
  intervene: ["intervene"],
  review: ["review"],
  anomalies: ["anomalies"],
  supervise: ["supervise"],
  service: ["service"],
  run: ["run"],
  plan: ["plan"],
  gc: ["gc"],
  lesson: ["lesson"],
  mode: ["mode"],
  guard: ["guard"],
  release: ["release"],
  renew: ["renew"],
  verdict: ["verdict"],
  recall: ["recall"],
  commit: ["commit"],
  stats: ["stats"],
  doctor: ["doctor"],
  sync: ["sync"],
  nodes: ["nodes"],
  watch: ["watch"],
  roles: ["roles"],
  init: ["init"],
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
