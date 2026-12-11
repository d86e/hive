import fs from "node:fs";
import path from "node:path";

export const START = "<!-- hive:start -->";
export const END = "<!-- hive:end -->";

/**
 * Keep one marked block in AGENTS.md in sync. Existing content outside the markers is
 * never touched; a missing file gets the block appended.
 */
export function syncAgentsMd(repoTop, block, filename = "AGENTS.md") {
  const file = path.join(repoTop, filename);
  const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const start = current.indexOf(START);
  const end = current.indexOf(END);

  let next;
  if (start >= 0 && end > start) {
    next = current.slice(0, start) + block.trimEnd() + current.slice(end + END.length);
  } else {
    next = (current.trimEnd() ? current.trimEnd() + "\n\n" : "") + block.trimEnd() + "\n";
  }

  if (next === current) return { changed: false, file };
  fs.writeFileSync(file, next);
  return { changed: true, file };
}
