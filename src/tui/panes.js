import { Canvas, titledRule } from "./canvas.js";
import { computeLayout } from "./layout.js";
import { charWidth, padEnd, padStart, truncate, width, wrap } from "./text.js";

const GLYPH = { pending: "○", claimed: "●", failed: "✖", done: "✔" };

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

function renderStatus(canvas, state, cols, t) {
  const s = state.status;
  const parts = ["hive", state.repo, s.state === "running" ? "● running" : "· idle"];
  if (s.phase) parts.push("phase " + s.phase);
  // The embedded round is what the monitor just did; the heartbeat counter is
  // only shown before a monitor has produced a round.
  if (s.lastRound) {
    parts.push("round " + [s.lastRound.dispatched, s.lastRound.done, s.lastRound.failed].join("/"));
  } else if (s.round) parts.push("round " + s.round);
  if (s.since) parts.push(s.since + " ago");
  parts.push("queue " + s.queue);
  const rightParts = [];
  if (s.adapter) rightParts.push(s.adapter);
  if (s.coder && s.coder !== "-") rightParts.push("coder " + s.coder);
  if (s.tester && s.tester !== "-") rightParts.push("tester " + s.tester);
  if (s.anomalies) rightParts.push(s.anomalies + " anomaly");
  const left = " " + parts.join(" · ");
  const right = rightParts.join(" · ");
  // The right group owns its cells: truncate the left text so a long status
  // (phase + last round) never gets painted over by the adapter/role group.
  const leftMax = right ? Math.max(0, cols - width(right) - 2) : cols;
  canvas.text(0, 0, truncate(left, leftMax), "boldAccent", leftMax);
  canvas.text(Math.max(0, cols - width(right)), 0, right, "dim", cols);
}

function renderBoard(canvas, region, cols, state, t, theme, flags, box) {
  titledRule(canvas, region.y, cols, t.tasks, { focused: flags.focus === "board", left: box.tl, right: box.tr, h: box.h });
  const labels = [t.pending, t.claimed, t.failed, t.done];
  const keys = ["pending", "claimed", "failed", "done"];
  const slot = Math.floor(cols / 4);
  keys.forEach((key, index) => {
    const text = labels[index] + " " + state.counts[key];
    const x = 1 + index * slot;
    canvas.text(x, region.y + 1, text, theme.stateStyle(key), slot - 1);
  });
  const rows = Math.min(region.rows, state.tasks.length);
  for (let i = 0; i < rows; i++) {
    const task = state.tasks[i];
    const y = region.y + 2 + i;
    const style = theme.stateStyle(task.state);
    canvas.text(1, y, GLYPH[task.state] || "·", style);
    canvas.text(3, y, padEnd(task.id, 14), "text", 14);
    canvas.text(18, y, padEnd(task.role, 7), "dim", 7);
    canvas.text(26, y, truncate(task.title, Math.max(0, cols - 33)), "text");
    canvas.text(Math.max(0, cols - 7), y, padStart(task.age, 5), "dim", 5);
  }
  const hidden = state.more + Math.max(0, state.tasks.length - rows);
  canvas.text(1, region.y + 2 + rows, hidden > 0 ? t.more(hidden) : "", "dim", cols - 2);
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
        out.push({ text: t.thinking(message.seconds, message.segments), style: "dim" });
      }
      continue;
    }
    if (message.role === "waiting") {
      out.push({ text: t.thinkingLive, style: "dim" });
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
function inputLayout(input, cols, t) {
  const prefix = t.input;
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

function renderInput(canvas, y, cols, input, t, { block = true } = {}) {
  const layout = inputLayout(input, cols, t);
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
  titledRule(canvas, region.y, cols, t.queen, { focused: flags.focus === "chat", left: box.ml, right: box.mr, h: box.h });
  const area = Math.max(0, region.height - 1);
  const lines = chatLines(state, cols, t, flags);
  const visible = lines.slice(-area);
  visible.forEach((line, index) => {
    canvas.text(1, region.y + 1 + index, truncate(line.text, cols - 2), line.style);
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
  const hint = missing ? state.status.adapterHint + " · " + t.hint : t.hint;
  const right = state.repo;

  canvas.set(0, ruleY, box.bl, "border");
  const rightX = Math.max(2, cols - width(right) - 2);
  const hintText = truncate(hint, Math.max(0, rightX - 4));
  canvas.text(2, ruleY, hintText, "dim");
  canvas.text(rightX, ruleY, right, "dim");
  for (let x = 2 + width(hintText) + 2; x < rightX - 1; x++) canvas.set(x, ruleY, box.h, "border");
  canvas.set(cols - 1, ruleY, box.br, "border");

  const raw = flags.input || { text: "", cursor: 0 };
  renderInput(canvas, inputY, cols, raw, t, { block: flags.cursorBlock !== false });

  // Close the input box: the prompt sits between the hint rule and this border.
  const bottomY = region.y + 3;
  canvas.set(0, bottomY, box.bl, "border");
  for (let x = 1; x < cols - 1; x++) canvas.set(x, bottomY, box.h, "border");
  canvas.set(cols - 1, bottomY, box.br, "border");
}

/** One full frame as lines (ANSI when the theme allows colour). */
export function renderFrame({ state, theme, cols, rows, t, flags = {} }) {
  // The interactive loop shows the real cursor at the prompt, so the snapshot
  // block is suppressed there (flags.cursorBlock === false).
  const canvas = new Canvas(cols, rows);
  const layout = computeLayout({
    height: rows,
    eventsExpanded: flags.eventsExpanded === true,
    chatCollapsed: flags.chatCollapsed === true,
    fullBoard: flags.fullBoard === true,
    taskCount: Math.min(state.tasks.length, 20),
  });
  const box = boxOf(flags);
  renderStatus(canvas, state, cols, t);
  renderBoard(canvas, layout.board, cols, state, t, theme, flags, box);
  if (!flags.fullBoard) {
    renderChat(canvas, layout.chat, cols, state, t, flags, box);
    renderEvents(canvas, layout.events, cols, state, t, flags, box);
  }
  renderFooter(canvas, layout.footer, cols, t, state, box, flags);
  return canvas.toLines(theme, { color: theme.level !== "none" });
}
