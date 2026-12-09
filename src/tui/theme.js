/**
 * Terminal colour capability and the one palette the whole TUI uses.
 *
 * Rules this encodes:
 *  - NO_COLOR / FORCE_COLOR=0 / TERM=dumb / a non-TTY all disable colour;
 *  - 256-colour terminals get soft, low-saturation tones (pure ANSI blue is too
 *    dark on black and varies between terminals);
 *  - everything else falls back to the 16 basic colours with the same meaning.
 *
 * The palette is deliberately small: one accent (focus/information), three
 * semantic states, and two greys. Colour never carries meaning alone — panes
 * also differ by position, title and glyphs.
 */

const STYLES_256 = {
  text: "38;5;252",
  dim: "38;5;245",
  border: "38;5;240",
  accent: "38;5;75",
  accentSoft: "38;5;69",
  ok: "38;5;114",
  warn: "38;5;179",
  err: "38;5;174",
  bright: "1",
  reverse: "7",
  boldAccent: "1;38;5;75",
};

const STYLES_16 = {
  text: "",
  dim: "90",
  border: "90",
  accent: "36",
  accentSoft: "36",
  ok: "32",
  warn: "33",
  err: "31",
  bright: "1",
  reverse: "7",
  boldAccent: "1;36",
};

/** none | 16 | 256 */
export function detectColor({ env = process.env, stream = process.stdout } = {}) {
  if (env.NO_COLOR !== undefined && env.NO_COLOR !== "") return "none";
  if (env.FORCE_COLOR === "0") return "none";
  if (env.TERM === "dumb") return "none";
  if (stream && stream.isTTY === false) return "none";
  if (["truecolor", "24bit"].includes(env.COLORTERM ?? "")) return "256";
  if (/256color/.test(env.TERM ?? "")) return "256";
  if (!env.TERM) return "none";
  return "16";
}

/** Build the palette for one run. `level` is none|16|256. */
export function createTheme(level = detectColor(), { light = process.env.HIVE_THEME === "light" } = {}) {
  const base = light
    ? { ...STYLES_256, text: "38;5;236", border: "38;5;250", dim: "38;5;243" }
    : STYLES_256;
  const table = level === "256" ? base : level === "16" ? STYLES_16 : null;
  const sgr = (name) => {
    if (table === null || level === "none") return "";
    return table[name] ?? "";
  };
  const paint = (text, name) => {
    const code = sgr(name);
    if (!code) return String(text ?? "");
    return "\u001b[" + code + "m" + text + "\u001b[0m";
  };
  return {
    level,
    sgr,
    paint,
    /** Colour names a task state maps to; shared by board rows and counts. */
    stateStyle(state) {
      if (state === "done") return "ok";
      if (state === "failed") return "err";
      if (state === "claimed") return "warn";
      return "text";
    },
  };
}
