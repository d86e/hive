import { Canvas, titledRule } from "./canvas.js";
import { computeLayout } from "./layout.js";
import { charWidth, padEnd, padStart, truncate, width, wrap } from "./text.js";

// DSH panel cards show only the task name; the lane already carries the state.

/**
 * Border glyphs. CJK-configured terminals often render box-drawing characters
 * as double-width cells, so a rule measured in single cells wraps and takes two
 * lines; ASCII is one cell everywhere. The caller picks the set.
 */
export const BOX = {
  unicode: { h: "─", v: "│", tl: "┌", tr: "┐", ml: "├", mr: "┤", bl: "└", br: "┘" },
  ascii: { h: "-", v: "|", tl: "+", tr: "+", ml: "+", mr: "+", bl: "+", br: "+" },
};

function boxOf(flags) {
  return flags.box === "ascii" ? BOX.ascii : BOX.unicode;
}

/** Gate phase in words, so the strip reads like a sentence, not a debug dump. */
function gateWord(t, phase) {
  if (phase === "base") return t.gateBase;
  if (phase === "group") return t.gateGroup;
  if (phase === "overall") return t.gateOverall;
  if (phase === "released") return t.gateReleased;
  if (phase === "no-overall") return t.gateNoOverall;
  return null;
}

function renderStatus(canvas, state, cols, t, flags) {
  const s = state.status;
  // Mirrors the DSH panel top bar: repo, supervisor state, task total, the
  // oldest waiting card, then the actionable "ready to release" badge.
  const total = state.counts.pending + state.counts.claimed + state.counts.done + state.counts.failed;
  const parts = [];
  if (flags && flags.subTask) parts.push(t.subBadge(flags.subTask.title));
  parts.push(state.repo, t.supervisorLabel + " " + (s.state === "running" ? t.stateRunning : t.stateIdle));
  // Optional segments, lowest value last: they are dropped whole when the bar
  // is too narrow, so English never gets cut mid-word.
  const optional = [];
  if (total > 0) optional.push(t.cards(total));
  if (s.oldestPending) optional.push(t.oldest(t.duration(Math.max(0, Date.now() - Date.parse(s.oldestPending)))));
  if (s.phase === "released") optional.push(t.gateReleased);
  // Right group, lowest value first so it can be dropped when the window is
  // narrow: the queen's conversation matters more than the executor's name.
  const rightParts = [];
  if (s.adapter) rightParts.push(t.adapterLabel + " " + s.adapter);
  if (s.anomalies) rightParts.push(t.anomaly(s.anomalies));
  const renderLeft = () => " " + [...parts, ...optional].join(" · ");
  const right = () => rightParts.join(" · ");
  // Drop whole optional segments, then whole right segments, until the bar fits.
  while (optional.length > 0 && width(renderLeft()) + (right() ? width(right()) + 2 : 0) > cols) optional.pop();
  while (rightParts.length > 0 && width(renderLeft()) + width(right()) + 2 > cols) rightParts.shift();
  const rightText = right();
  const leftMax = rightText ? Math.max(0, cols - width(rightText) - 4) : cols;
  canvas.text(0, 0, truncate(renderLeft(), leftMax), "boldAccent", leftMax);
  canvas.text(Math.max(0, cols - width(rightText) - 2), 0, rightText, "dim", cols);
}

/**
 * Lane order is frozen by the DSH panel (dsh-hive-panel LANE_ORDER): pending,
 * claimed, done, failed. The CLI must not invent its own order — a user moves
 * between the panel and the terminal and expects the same board.
 */
const BOARD_STATES = ["pending", "claimed", "done", "failed"];

function stateLabel(t, key) {
  if (key === "failed") return t.failed;
  if (key === "claimed") return t.claimed;
  if (key === "pending") return t.pending;
  return t.done;
}

/**
 * Kanban lanes: failed / claimed / pending / done side by side, one column per
 * state, newest cards at the top of each column. Every card is two lines (id,
 * then title) so a narrow column still says what the card is about.
 */
function renderBoard(canvas, region, cols, state, t, theme, flags, box) {
  const groups = { failed: [], claimed: [], pending: [], done: [] };
  for (const task of state.tasks) {
    if (groups[task.state]) groups[task.state].push(task);
  }
  const shown = BOARD_STATES.reduce((sum, key) => sum + groups[key].length, 0);
  const total = state.counts.pending + state.counts.claimed + state.counts.failed + state.counts.done;
  const hidden = Math.max(0, total - shown);
  const title = t.tasks + (hidden > 0 ? " · +" + hidden + " (" + t.boardAll + ")" : "");
  titledRule(canvas, region.y, cols, truncate(title, cols - 2), { focused: flags.focus === "board", left: box.tl, right: box.tr, h: box.h });

  const top = region.y + 1;
  const bottom = region.y + region.height - 1;
  const lanes = BOARD_STATES.length;
  // Lane i starts at 2 + i*(cell+2) and is followed by one space, the separator
  // and one more space, so the columns never touch the vertical rule.
  const cell = Math.max(8, Math.floor((cols - 14) / lanes));
  BOARD_STATES.forEach((key, index) => {
    const x = 3 + index * (cell + 3);
    const style = theme.stateStyle(key);
    canvas.text(x, top, truncate(stateLabel(t, key) + " " + state.counts[key], cell), style, cell);
    let y = top + 1;
    for (const task of groups[key]) {
      if (y > bottom) break;
      // Only the name, like the panel; the lane already says the state.
      canvas.text(x, y, truncate(task.title || t.unknownTitle, cell), "text", cell);
      y += 1;
    }
    if (index < lanes - 1) {
      const separator = x + cell + 1;
      // one empty cell on each side of the rule
      for (let vy = top; vy <= bottom; vy++) canvas.set(separator, vy, box.v || "|", "border");
    }
  });
  if (shown === 0) {
    // New repository: keep the pane tall but say why it is empty — inside the
    // first lane, never across the lane rules.
    const room = Math.max(4, cell - 2);
    canvas.text(3, top + 1, truncate(t.emptyBoard, room), "dim", room);
  }
}

function chatLines(state, cols, t, flags) {
  const inner = Math.max(1, cols - 4);
  const out = [];
  for (const message of state.chat) {
    if (message.role === "thinking") {
      if (flags.thinkingExpanded) {
        const body = wrap(message.text, inner - 2);
        out.push({ text: "▸ " + body[0], style: "dim" });
        for (const line of body.slice(1)) out.push({ text: "  " + line, style: "dim" });
      } else {
        const seconds = Number.isFinite(message.seconds) ? message.seconds : null;
        const segments = Number.isFinite(message.segments) ? message.segments : null;
        out.push({ text: seconds !== null && segments !== null ? t.thinking(seconds, segments) : t.thinkingUnknown, style: "dim" });
      }
      continue;
    }
    if (message.role === "waiting") {
      out.push({ text: t.thinkingLive, style: "dim" });
      continue;
    }
    if (message.role === "output") {
      for (const line of wrap(message.text, inner - 2)) out.push({ text: "  " + line, style: "dim" });
      continue;
    }
    if (message.role === "error") {
      for (const line of wrap("! " + message.text, inner)) out.push({ text: line, style: "err" });
      continue;
    }
    const label = message.role === "queen" ? t.queen : t.you;
    const body = wrap(message.text, inner - width(label) - 1);
    const style = message.role === "queen" ? "text" : "dim";
    out.push({ text: label + " " + body[0], style });
    for (const line of body.slice(1)) out.push({ text: " ".repeat(width(label) + 1) + line, style });
  }
  return out;
}

/**
 * Draw the prompt line: the "> " prefix, the buffer, and the cursor block.
 * The buffer scrolls horizontally so the cursor stays visible however long the
 * line gets; one cell is reserved for the cursor block itself.
 */
/**
 * Horizontal layout of the prompt: prefix, scroll window and the absolute cell
 * of the text cursor. Shared by the renderer and by the real terminal cursor,
 * so an IME preedit (which the terminal draws at the hardware cursor) lands on
 * the prompt instead of the bottom-right corner.
 */
function inputLayout(input, cols, t, prefixOverride) {
  const prefix = prefixOverride || t.input;
  const prefixWidth = width(prefix);
  const viewWidth = Math.max(1, cols - 2 - prefixWidth - 1);
  const chars = Array.from(typeof input.text === "string" ? input.text : "");
  const cursor = Math.max(0, Math.min(chars.length, Number.isInteger(input.cursor) ? input.cursor : chars.length));
  let cursorCell = 0;
  for (let i = 0; i < cursor; i++) cursorCell += charWidth(chars[i]);
  let start = 0;
  let startCell = 0;
  while (start < cursor && cursorCell - startCell >= viewWidth) {
    startCell += charWidth(chars[start]);
    start++;
  }
  return { prefix, prefixWidth, viewWidth, chars, cursor, start, startCell, cursorOffset: cursorCell - startCell };
}

/** 0-based screen column of the prompt cursor (the row is the last line). */
export function inputCursorX(input, cols, t) {
  const layout = inputLayout(input, cols, t);
  return 1 + layout.prefixWidth + layout.cursorOffset;
}

function renderInput(canvas, y, cols, input, t, { block = true, prefix = null } = {}) {
  const layout = inputLayout(input, cols, t, prefix);
  canvas.text(1, y, layout.prefix, "accentSoft", cols - 2);
  const x = 1 + layout.prefixWidth;
  let used = 0;
  let drawn = false;
  for (let i = layout.start; i < layout.chars.length; i++) {
    const w = charWidth(layout.chars[i]);
    if (used + w > layout.viewWidth) break;
    canvas.set(x + used, y, layout.chars[i], i === layout.cursor ? "reverse" : "text");
    if (i === layout.cursor) drawn = true;
    used += w;
  }
  // The real terminal cursor is shown during interactive use, so the block is
  // only painted for the one-shot snapshot.
  if (block && !drawn) canvas.text(x + layout.cursorOffset, y, t.inputCursor || "_", "accent", 1);
}

function renderChat(canvas, region, cols, state, t, flags, box) {
  // In a task sub-session the top bar already says which card this is, so the
  // queen rule disappears and the conversation owns the region.
  const rule = !flags.subTask;
  if (rule) {
    titledRule(canvas, region.y, cols, t.queen, { focused: flags.focus === "chat", left: box.ml, right: box.mr, h: box.h });
  }
  const area = Math.max(0, region.height - (rule ? 1 : 0));
  const lines = chatLines(state, cols, t, flags);
  // Scroll offset counts lines above the bottom; 0 stays pinned to the newest.
  const maxOffset = Math.max(0, lines.length - area);
  const offset = Math.min(Math.max(0, Number(flags.chatScroll) || 0), maxOffset);
  const end = lines.length - offset;
  const visible = lines.slice(Math.max(0, end - area), end);
  visible.forEach((line, index) => {
    canvas.text(1, region.y + (rule ? 1 : 0) + index, truncate(line.text, cols - 2), line.style);
  });
}

function renderEvents(canvas, region, cols, state, t, flags, box) {
  const last = state.events[state.events.length - 1];
  if (region.height <= 1) {
    const text = last ? "· " + t.events + "  " + last.ts + " " + last.kind + " " + last.text : "";
    canvas.text(1, region.y, truncate(text, cols - 2), "dim");
    return;
  }
  titledRule(canvas, region.y, cols, t.events, { focused: flags.focus === "events", left: box.ml, right: box.mr, h: box.h });
  const rows = Math.max(0, region.height - 1);
  state.events.slice(-rows).forEach((event, index) => {
    const y = region.y + 1 + index;
    canvas.text(1, y, event.ts, "dim");
    canvas.text(10, y, padEnd(event.kind, 12), "accentSoft", 12);
    canvas.text(23, y, truncate(event.text, Math.max(0, cols - 24)), "text");
  });
}

/**
 * Bottom block: a separator rule carrying the key hints and the repo name, then
 * the prompt as the very last row. Nothing sits under the input, so typed text
 * never mixes with status lines.
 */
function renderFooter(canvas, region, cols, t, state, box, flags) {
  const ruleY = region.y;
  const inputY = region.y + 2;
  const missing = state.status.adapter === "no adapter" && state.status.adapterHint;
  const sub = flags.subTask || null;
  const scrolled = Number(flags.chatScroll) > 0;
  const baseHint = sub ? t.subHint : (missing ? state.status.adapterHint + " · " + t.hint : t.hint);
  const hint = scrolled ? baseHint + " · " + t.scrollHint(flags.chatScroll) : baseHint;

  // The status bar already names the repository (and the card, in a task
  // sub-session): repeating it on the hint rule is noise, so the rule stays a
  // plain border with only the key hints.
  canvas.set(0, ruleY, box.bl, "border");
  const hintText = truncate(hint, Math.max(0, cols - 6));
  canvas.text(2, ruleY, hintText, "dim");
  for (let x = 2 + width(hintText) + 2; x < cols - 1; x++) canvas.set(x, ruleY, box.h, "border");
  canvas.set(cols - 1, ruleY, box.br, "border");

  const raw = flags.input || { text: "", cursor: 0 };
  renderInput(canvas, inputY, cols, raw, t, {
    block: flags.cursorBlock !== false,
  });

  // Close the input box: the prompt sits between the hint rule and this border.
  const bottomY = region.y + 3;
  canvas.set(0, bottomY, box.bl, "border");
  for (let x = 1; x < cols - 1; x++) canvas.set(x, bottomY, box.h, "border");
  canvas.set(cols - 1, bottomY, box.br, "border");
}

/**
 * A popup panel: clears the rectangle it occupies (so chat text never shows
 * through) and draws a full border around it. Returns the first content row.
 */
function popupPanel(canvas, cols, box, top, rows) {
  const left = 1;
  const right = cols - 2;
  for (let y = top; y <= top + rows + 1; y++) {
    for (let x = left; x <= right; x++) canvas.set(x, y, " ", "text");
  }
  canvas.set(left, top, box.tl, "border");
  canvas.set(right, top, box.tr, "border");
  canvas.set(left, top + rows + 1, box.bl, "border");
  canvas.set(right, top + rows + 1, box.br, "border");
  for (let x = left + 1; x < right; x++) {
    canvas.set(x, top, box.h, "border");
    canvas.set(x, top + rows + 1, box.h, "border");
  }
  for (let y = top + 1; y <= top + rows; y++) {
    canvas.set(left, y, box.v || "|", "border");
    canvas.set(right, y, box.v || "|", "border");
  }
  return top + 1;
}

/** Slash-command palette, drawn just above the prompt. */
function renderMenu(canvas, cols, t, flags, layout, box) {
  const names = flags.menu;
  if (!Array.isArray(names) || names.length === 0) return;
  const rows = Math.min(names.length, 8);
  const index = flags.menuIndex ?? 0;
  // Keep the selection visible while scrolling the (long) command list.
  const start = Math.min(Math.max(0, index - 3), Math.max(0, names.length - rows));
  const panelTop = Math.max(1, layout.footer.y - (rows + 2));
  const top = popupPanel(canvas, cols, box, panelTop, rows);
  for (let i = 0; i < rows; i++) {
    const name = names[start + i];
    if (!name) break;
    const selected = start + i === index;
    const label = (selected ? "▸ " : "  ") + ("/" + name).padEnd(11);
    const description = t.commands && t.commands[name] ? t.commands[name] : "";
    // Long descriptions drop by whole words, so English never shows a half word.
    const room = cols - 6;
    let text = label + description;
    if (width(text) > room) {
      const budget = room - width(label) - 1;
      let kept = "";
      for (const word of description.split(" ")) {
        const next = kept ? kept + " " + word : word;
        if (width(next) > budget) break;
        kept = next;
      }
      text = kept ? label + kept : label.trimEnd();
    }
    canvas.text(3, top + i, truncate(text, room), selected ? "boldAccent" : "dim", room);
  }
}

/** Task picker: headers per lane (pending first), cards under them. */
function renderPicker(canvas, cols, t, flags, layout, box) {
  const picker = flags.picker;
  if (!picker || !Array.isArray(picker.entries) || picker.entries.length === 0) return;
  const listRows = Math.min(picker.entries.length, 10);
  const index = picker.index ?? 0;
  const start = Math.min(Math.max(0, index - 4), Math.max(0, picker.entries.length - listRows));
  // One extra row for the hint line.
  const rows = listRows + 1;
  const panelTop = Math.max(1, layout.footer.y - (rows + 2));
  const top = popupPanel(canvas, cols, box, panelTop, rows);
  const room = cols - 6;
  canvas.text(3, top, truncate(t.pickerHint, room), "dim", room);
  for (let i = 0; i < listRows; i += 1) {
    const entry = picker.entries[start + i];
    if (!entry) break;
    if (entry.kind === "header") {
      canvas.text(3, top + 1 + i, truncate(entry.text, room), "boldAccent", room);
      continue;
    }
    const selected = start + i === index;
    canvas.text(3, top + 1 + i, truncate((selected ? "▸ " : "  ") + entry.task.title, room), selected ? "boldAccent" : "text", room);
  }
}

/** Minimal frame used when rendering itself fails: the UI must never vanish. */
function fallbackFrame({ cols, rows, t, error }) {
  const lines = [];
  const message = "hive: render error — " + (error && error.message ? error.message : String(error));
  lines.push(truncate(message, Math.max(0, cols - 2)));
  while (lines.length < Math.max(1, rows - 1)) lines.push("");
  const prompt = (t && t.input) || "> ";
  lines.push(truncate(prompt + (t && t.inputCursor ? t.inputCursor : "_"), Math.max(0, cols - 2)));
  return lines.slice(0, Math.max(1, rows));
}

/** One full frame as lines (ANSI when the theme allows colour). */
export function renderFrame(options) {
  try {
    return renderFrameUnsafe(options);
  } catch (error) {
    return fallbackFrame({ cols: options.cols, rows: options.rows, t: options.t, error });
  }
}

function renderFrameUnsafe({ state, theme, cols, rows, t, flags = {} }) {
  // The interactive loop shows the real cursor at the prompt, so the snapshot
  // block is suppressed there (flags.cursorBlock === false).
  const canvas = new Canvas(cols, rows);
  const layout = computeLayout({
    height: rows,
    eventsExpanded: flags.eventsExpanded === true,
    chatCollapsed: flags.chatCollapsed === true,
    fullBoard: flags.fullBoard === true,
    subSession: Boolean(flags.subTask),
    taskCount: Math.min(state.tasks.length, 20),
  });
  const box = boxOf(flags);
  renderStatus(canvas, state, cols, t, flags);
  if (layout.board.height > 0) renderBoard(canvas, layout.board, cols, state, t, theme, flags, box);
  if (!flags.fullBoard) {
    renderChat(canvas, layout.chat, cols, state, t, flags, box);
    renderEvents(canvas, layout.events, cols, state, t, flags, box);
  }
  renderFooter(canvas, layout.footer, cols, t, state, box, flags);
  renderMenu(canvas, cols, t, flags, layout, box);
  renderPicker(canvas, cols, t, flags, layout, box);
  return canvas.toLines(theme, { color: theme.level !== "none" });
}
