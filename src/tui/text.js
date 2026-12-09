/**
 * Width-aware text for the terminal.
 *
 * A terminal cell is not a character: CJK, Hangul, kana, fullwidth forms and
 * most emoji occupy two cells. Everything that draws must measure in cells or
 * the right border drifts on any Chinese title.
 *
 * The wide ranges are the standard East Asian Wide/Fullwidth set (and the emoji
 * planes); zero-width controls are dropped. This is deliberately a small table
 * rather than a dependency.
 */

const WIDE = [
  [0x1100, 0x115f], [0x2e80, 0x303e], [0x3041, 0x33ff], [0x3400, 0x4dbf],
  [0x4e00, 0x9fff], [0xa000, 0xa4cf], [0xa960, 0xa97f], [0xac00, 0xd7a3],
  [0xf900, 0xfaff], [0xfe10, 0xfe19], [0xfe30, 0xfe6f], [0xff00, 0xff60],
  [0xffe0, 0xffe6], [0x1f300, 0x1f64f], [0x1f900, 0x1f9ff],
  [0x1fa70, 0x1faff], [0x20000, 0x2fffd], [0x30000, 0x3fffd],
];

/**
 * East Asian Ambiguous characters are one cell on a Western terminal and two
 * on a CJK-configured one (box drawing, ·, …, ○, ●, ✔, ✖, ▸, arrows). The
 * terminal in front of a zh/ja/ko user renders them double, so they must be
 * measured double or every rule and hint line overflows and wraps.
 */
let ambiguousWide = false;

export function configureWidth({ cjk = false } = {}) {
  ambiguousWide = cjk === true;
}

export function isCjkWidth() {
  return ambiguousWide;
}

const AMBIGUOUS = [
  [0x00a1, 0x00ff], [0x2000, 0x206f], [0x2100, 0x21ff], [0x2300, 0x23ff],
  [0x2500, 0x259f], [0x25a0, 0x27bf], [0x2b00, 0x2bff], [0x3000, 0x303e],
];

function isAmbiguous(code) {
  for (const [start, end] of AMBIGUOUS) {
    if (code >= start && code <= end) return true;
  }
  return false;
}

/** Control characters (and DEL) contribute no cell. */
function isZeroWidth(code) {
  if (code < 0x20 || (code >= 0x7f && code < 0xa0)) return true;
  // Combining marks, joiners, variation selectors and emoji modifiers overlay
  // the previous cell; counting them would break every alignment below them.
  if (code >= 0x0300 && code <= 0x036f) return true;
  if (code >= 0x1ab0 && code <= 0x1aff) return true;
  if (code >= 0x1dc0 && code <= 0x1dff) return true;
  if (code >= 0x20d0 && code <= 0x20ff) return true;
  if (code >= 0xfe20 && code <= 0xfe2f) return true;
  if (code >= 0x200b && code <= 0x200f) return true;
  if (code >= 0x2060 && code <= 0x2064) return true;
  if (code >= 0xfe00 && code <= 0xfe0f) return true;
  if (code === 0xfeff) return true;
  if (code >= 0x1f3fb && code <= 0x1f3ff) return true;
  return false;
}

function isWide(code) {
  for (const [start, end] of WIDE) {
    if (code >= start && code <= end) return true;
  }
  return false;
}

/** One code point's cell width: 0 for controls, 2 for wide, 1 otherwise. */
export function charWidth(ch) {
  const code = ch.codePointAt(0);
  if (code === undefined || isZeroWidth(code)) return 0;
  if (isWide(code)) return 2;
  // Box drawing, block elements and arrows are East-Asian *ambiguous* on paper,
  // but terminals draw them one cell wide; counting them as two shears the
  // border (a corner would lose its continuation cell to the next cell's write).
  if (code >= 0x2190 && code <= 0x21ff) return 1;
  if (code >= 0x2500 && code <= 0x259f) return 1;
  // East-Asian *ambiguous* punctuation (·, …, —, ▸, ✓) is drawn one cell wide by
  // modern terminals, including CJK locales on macOS. Counting it as two made
  // every truncated English card drift left by a cell (ragged lanes) and sheared
  // the rules; only genuinely wide ideographs/emoji stay two cells.
  return 1;
}

/** Display width of a string in terminal cells. */
/** ASCII control bytes never reach a cell; tabs become one space. */
export function sanitize(text) {
  let out = "";
  for (const ch of String(text ?? "")) {
    const code = ch.codePointAt(0);
    if (code === 9) { out += " "; continue; }
    if (code === 0xa0) { out += " "; continue; }
    if (code < 0x20 || code === 0x7f) continue;
    if (code >= 0xd800 && code <= 0xdfff) { out += "?"; continue; }
    out += ch;
  }
  return out;
}

export function width(text) {
  let total = 0;
  for (const ch of String(text ?? "")) total += charWidth(ch);
  return total;
}

/**
 * Cut to at most `max` cells, appending an ellipsis when content was dropped.
 * Never splits a wide character: one spare cell is left empty instead.
 */
export function truncate(text, max) {
  const source = String(text ?? "");
  if (max <= 0) return "";
  if (width(source) <= max) return source;
  // "…" is itself a cell (two on CJK terminals): reserve its real width.
  // ASCII dots: the Unicode ellipsis is East-Asian *ambiguous* and terminals
  // disagree on its width, which sheared every truncated English card row.
  const ellipsis = "...";
  const ellipsisWidth = width(ellipsis);
  if (max < ellipsisWidth) return "";
  const limit = max - ellipsisWidth;
  let used = 0;
  let out = "";
  for (const ch of source) {
    const w = charWidth(ch);
    if (used + w > limit) break;
    out += ch;
    used += w;
  }
  return out + ellipsis;
}

/** Right-pad with spaces to `max` cells (truncating when longer). */
export function padEnd(text, max) {
  const cut = truncate(text, max);
  return cut + " ".repeat(Math.max(0, max - width(cut)));
}

/** Left-pad with spaces to `max` cells. */
export function padStart(text, max) {
  const cut = truncate(text, max);
  return " ".repeat(Math.max(0, max - width(cut))) + cut;
}

/** Center within `max` cells (extra space goes right). */
export function center(text, max) {
  const cut = truncate(text, max);
  const spare = Math.max(0, max - width(cut));
  const left = Math.floor(spare / 2);
  return " ".repeat(left) + cut + " ".repeat(spare - left);
}

/**
 * Greedy wrap to `max` cells. Latin text prefers the last space on the line;
 * CJK has no spaces, so it breaks between characters. A word longer than the
 * line is hard-broken rather than overflowed.
 */
export function wrap(text, max) {
  const source = String(text ?? "").replace(/\s+/g, " ").trim();
  if (source === "") return [""];
  if (max <= 0) return [source];
  const lines = [];
  let line = "";
  let used = 0;
  let lastSpace = -1;
  for (const ch of source) {
    const w = charWidth(ch);
    if (used + w > max && line !== "") {
      if (ch === " ") continue;
      if (lastSpace > 0) {
        lines.push(line.slice(0, lastSpace));
        line = line.slice(lastSpace + 1) + ch;
        used = width(line);
      } else {
        lines.push(line);
        line = ch;
        used = w;
      }
      lastSpace = -1;
      continue;
    }
    line += ch;
    used += w;
    if (ch === " ") lastSpace = line.length - 1;
  }
  if (line !== "") lines.push(line);
  // Safety net: a single glyph or a zero-width run can still exceed max in edge
  // cases; hard-split so no rendered line is ever wider than the budget.
  const safe = [];
  for (const entry of lines) {
    if (width(entry) <= max) {
      safe.push(entry);
      continue;
    }
    let chunk = "";
    let used = 0;
    for (const ch of entry) {
      const w = charWidth(ch);
      if (used + w > max && chunk !== "") {
        safe.push(chunk);
        chunk = ch;
        used = w;
        continue;
      }
      chunk += ch;
      used += w;
    }
    if (chunk !== "") safe.push(chunk);
  }
  return safe.length > 0 ? safe : [""];
}

/** Strip ANSI escapes (tests and the plain (non-TTY) renderer). */
export function stripAnsi(text) {
  return String(text ?? "").replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "");
}
