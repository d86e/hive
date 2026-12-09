/**
 * Single-line editor reducer for the chat prompt.
 *
 * Keys arrive as whole strings, exactly as the terminal reports them: one
 * character for a keystroke, an escape sequence for an arrow key, or a longer
 * chunk for a paste. The reducer is pure: it maps (state, key) to the next
 * state plus at most one semantic action, and never touches the screen, the
 * chat log, or an adapter.
 *
 * The cursor is a code point index, not a UTF-16 index. CJK, emoji and other
 * astral characters are inserted and deleted as one unit and left/right move
 * over a whole character, so the cursor can never land inside a surrogate pair.
 *
 * Pasted text may contain newlines. A single-line editor cannot hold them, so
 * the first line is inserted and the rest is dropped; when the chunk contained
 * a complete line (i.e. a newline), the completed line is submitted through
 * { type: "submit", text } exactly as if it had been typed and Enter pressed.
 * This keeps "paste one line, it sends" behaviour without ever rendering a
 * multi-line buffer.
 */

/** A fresh, empty buffer: no text, cursor at 0, no history. */
export function createInput() {
  return { text: "", cursor: 0, history: [], historyIndex: 0 };
}

/** Text split into code points, the unit the cursor moves over. */
const points = (text) => Array.from(text);

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

/** Controls and DEL never reach the buffer; they are keys, not text. */
function isPrintable(chunk) {
  for (const ch of chunk) {
    const code = ch.codePointAt(0);
    if (code < 0x20 || code === 0x7f) return false;
  }
  return true;
}

function insert(state, chunk) {
  const chars = points(state.text);
  const added = points(chunk);
  chars.splice(state.cursor, 0, ...added);
  return {
    ...state,
    text: chars.join(""),
    cursor: state.cursor + added.length,
    historyIndex: state.history.length,
  };
}

function backspace(state) {
  if (state.cursor === 0) return state;
  const chars = points(state.text);
  chars.splice(state.cursor - 1, 1);
  return {
    ...state,
    text: chars.join(""),
    cursor: state.cursor - 1,
    historyIndex: state.history.length,
  };
}

function moveCursor(state, delta) {
  const cursor = clamp(state.cursor + delta, 0, points(state.text).length);
  return cursor === state.cursor ? state : { ...state, cursor };
}

/**
 * Submit the buffer: empty input is a no-op, otherwise the line is recorded in
 * history (collapsing a consecutive duplicate) and the buffer is cleared.
 */
function submit(state) {
  if (state.text.length === 0) return { state, action: null };
  const text = state.text;
  const history = state.history[state.history.length - 1] === text
    ? state.history.slice()
    : [...state.history, text];
  return {
    state: { text: "", cursor: 0, history, historyIndex: history.length },
    action: { type: "submit", text },
  };
}

/**
 * Up/down browse the history. The fresh line sits past the last entry, so
 * down at the newest entry clears back to an empty buffer.
 */
function historyMove(state, delta) {
  if (state.history.length === 0) return state;
  const current = clamp(state.historyIndex, 0, state.history.length);
  const next = clamp(current + delta, 0, state.history.length);
  if (next === current) return state;
  const text = next === state.history.length ? "" : state.history[next];
  return { ...state, text, cursor: points(text).length, historyIndex: next };
}

/**
 * Apply one key string to the input state.
 * @returns {{ state: object, action: null | { type: "submit", text: string } | { type: "quit" } | { type: "cycle-focus" } }}
 */
export function handleKey(state, key) {
  if (typeof key !== "string" || key === "") return { state, action: null };
  switch (key) {
    case "\u0003": return { state, action: { type: "quit" } };
    case "\t": return { state, action: { type: "cycle-focus" } };
    case "\r":
    case "\n": return submit(state);
    case "\u007f":
    case "\b": return { state: backspace(state), action: null };
    case "\u001b[D": return { state: moveCursor(state, -1), action: null };
    case "\u001b[C": return { state: moveCursor(state, 1), action: null };
    case "\u001b[A": return { state: historyMove(state, -1), action: null };
    case "\u001b[B": return { state: historyMove(state, 1), action: null };
    default: break;
  }
  // A chunk containing a newline is a multi-line paste: keep only its first
  // line and submit it when the chunk completed that line.
  if (/[\r\n]/.test(key)) {
    const head = key.split(/\r\n|\r|\n/)[0];
    const next = insert(state, head);
    if (next.text.length === 0) return { state, action: null };
    return submit(next);
  }
  // Unknown escape sequences and other controls are ignored.
  if (!isPrintable(key)) return { state, action: null };
  return { state: insert(state, key), action: null };
}
