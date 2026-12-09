import test from "node:test";
import assert from "node:assert/strict";
import { charWidth, configureWidth, stripAnsi, truncate, width, wrap } from "../src/tui/text.js";
import { BOARD_MAX_ROWS, CHAT_MIN_ROWS, computeLayout } from "../src/tui/layout.js";
import { createTheme } from "../src/tui/theme.js";
import { renderFrame } from "../src/tui/panes.js";
import { demoState } from "../src/tui/demo.js";
import { messages } from "../src/tui/i18n.js";
import { normalizeCommand, suggest } from "../src/tui/suggest.js";
import { paintRows, parseCursorReport } from "../src/tui/tui.js";
import { findTask, readLimits, setLimit, setPaused, splitArgs } from "../src/tui/actions.js";
import { deepSearchAdapter, findNamedAdapter, getPreferredAdapter, setPreferredAdapter } from "../src/tui/adapters.js";
import { firstSelectable, groupTasks, nextSelectable } from "../src/tui/actions.js";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findAdapter, setAdapter } from "../src/tui/adapters.js";
import { createInput, handleKey } from "../src/tui/input.js";
import { mapTask, readChat, readEvents, relativeAge } from "../src/tui/live.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("punctuation stays one cell on every locale; ideographs stay wide", () => {
  configureWidth({ cjk: false });
  assert.equal(width("·✔"), 2);
  configureWidth({ cjk: true });
  assert.equal(width("·✔"), 2);
  assert.equal(width("↑↓"), 2);
  assert.equal(width("中文"), 4);
  configureWidth({ cjk: false });
});

test("CJK and latin measure in cells", () => {
  assert.equal(width("中文"), 4);
  assert.equal(width("a中b"), 4);
  assert.equal(width(""), 0);
});

test("truncate never overflows and marks the cut", () => {
  assert.ok(width(truncate("中文中文中文", 6)) <= 6);
  assert.match(truncate("abcdef", 4), /\.\.\.$/);
  assert.ok(width(truncate("abcdef", 4)) <= 4);
  assert.equal(truncate("ab", 4), "ab");
});

test("wrap breaks CJK per character and latin at spaces", () => {
  assert.deepEqual(wrap("中文中文中文", 4).map((line) => width(line)), [4, 4, 4]);
  assert.deepEqual(wrap("hello world", 6), ["hello", "world"]);
});

test("layout keeps the 20-row preview and the chat floor", () => {
  assert.equal(computeLayout({ height: 80 }).board.rows, BOARD_MAX_ROWS);
  const short = computeLayout({ height: 30 });
  assert.ok(short.board.rows >= 3 && short.board.rows <= BOARD_MAX_ROWS);
  assert.ok(short.chat.height >= CHAT_MIN_ROWS);
  assert.equal(computeLayout({ height: 14 }).board.rows, 3);
});

test("a frame fills the terminal and never overflows it", () => {
  const theme = createTheme("none");
  for (const lang of ["en", "zh-CN"]) {
    for (const [cols, rows] of [[80, 24], [120, 40], [40, 14]]) {
      const lines = renderFrame({ state: demoState(), theme, cols, rows, t: messages(lang), flags: {} });
      assert.equal(lines.length, rows);
      for (const line of lines) assert.ok(width(stripAnsi(line)) <= cols, lang + " " + cols + " overflow");
    }
  }
});

/** Cell offsets of the lane separators, independent of CJK character indices. */
function barCells(line) {
  const cells = [];
  let x = 0;
  for (const ch of line) {
    if (ch === "|" || ch === "│") cells.push(x);
    x += charWidth(ch);
  }
  return cells;
}

test("boxes and lane rules never drift, whatever the size or glyphs", () => {
  const theme = createTheme("none");
  for (const lang of ["en", "zh-CN"]) {
    for (const cols of [60, 80, 100, 140]) {
      for (const rows of [14, 24, 37]) {
        const state = demoState();
        // Hostile content: emoji, ZWJ, combining marks and a long fullwidth run.
        state.tasks[0] = { ...state.tasks[0], title: "🔥👩‍💻 cafe\u0301 中文 e\u0301 " + "宽".repeat(40) };
        const lines = renderFrame({ state, theme, cols, rows, t: messages(lang), flags: {} }).map(stripAnsi);
        assert.equal(lines.length, rows, lang + " " + cols + "x" + rows + " line count");
        for (const line of lines) assert.ok(width(line) <= cols, lang + " " + cols + "x" + rows + " overflow");

        const bottom = lines[rows - 1];
        assert.equal(width(bottom), cols, "bottom border spans the frame");
        assert.match(bottom, /^[+└]/, "bottom border starts with a corner");
        assert.match(bottom, /[+┘]$/, "bottom border ends with a corner");

        const boardStart = lines.findIndex((line) => /^[+┌] (看板|Tasks)/.test(line));
        assert.ok(boardStart >= 0, "board rule present");
        const queenStart = lines.findIndex((line, index) => index > boardStart && /^[+├] (女王|Queen)/.test(line));
        assert.ok(queenStart > boardStart, "queen rule follows the board");
        const rules = lines.slice(boardStart + 1, queenStart).map(barCells).filter((cells) => cells.length > 0);
        assert.ok(rules.length > 0, "lane separators are drawn");
        const reference = JSON.stringify(rules[0]);
        for (const cells of rules) {
          assert.equal(JSON.stringify(cells), reference, lang + " " + cols + "x" + rows + " lane rules drifted");
        }
      }
    }
  }
});

test("an explicit adapter choice beats the default order", (t) => {
  const repo = mkdtempSync(join(tmpdir(), "hive-pref-"));
  t.after(() => { try { rmSync(repo, { recursive: true, force: true }); } catch { /* gone */ } });
  const bin = join(repo, ".local", "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "claude"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  writeFileSync(join(bin, "codex"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const env = { HOME: repo, PATH: "" };
  assert.equal(deepSearchAdapter({ repo, env }).adapter, "claude");
  // The picker stores the choice; detection and the thorough search honour it.
  setPreferredAdapter(repo, "codex");
  assert.equal(getPreferredAdapter(repo), "codex");
  assert.equal(deepSearchAdapter({ repo, env }).adapter, "codex");
  assert.equal(deepSearchAdapter({ repo, env, adapter: "codex" }).path, join(bin, "codex"));
});

test("a named lookup returns that executor's own path", (t) => {
  const repo = mkdtempSync(join(tmpdir(), "hive-named-"));
  t.after(() => { try { rmSync(repo, { recursive: true, force: true }); } catch { /* gone */ } });
  const binDir = join(repo, "bin");
  mkdirSync(binDir, { recursive: true });
  const claudeBin = join(binDir, "fake-claude");
  const codexBin = join(binDir, "fake-codex");
  for (const file of [claudeBin, codexBin]) writeFileSync(file, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const dir = join(repo, ".hive");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "adapters.json"), JSON.stringify({ claude: claudeBin, codex: codexBin }));
  setPreferredAdapter(repo, "claude");
  assert.equal(findNamedAdapter("codex", { repo }).path, codexBin);
  assert.equal(deepSearchAdapter({ repo, adapter: "codex" }).path, codexBin);
  assert.equal(deepSearchAdapter({ repo }).adapter, "claude");
});

test("the executor search reaches beyond PATH", (t) => {
  const home = mkdtempSync(join(tmpdir(), "hive-search-"));
  t.after(() => { try { rmSync(home, { recursive: true, force: true }); } catch { /* gone */ } });
  const bin = join(home, ".local", "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "claude"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const found = deepSearchAdapter({ repo: join(home, "repo"), env: { HOME: home, PATH: "" } });
  assert.equal(found && found.adapter, "claude");
  assert.equal(deepSearchAdapter({ repo: join(home, "repo"), env: { HOME: join(home, "empty"), PATH: "", HIVE_ADAPTER_DIRS: join(home, "empty") } }), null);
});

test("card lookup matches by id or unique title fragment", () => {
  const tasks = [
    { id: "t-1", title: "Add pagination" },
    { id: "t-2", title: "Fix token refresh" },
  ];
  assert.deepEqual(findTask(tasks, "T-1"), { kind: "one", task: tasks[0] });
  assert.deepEqual(findTask(tasks, "pagination"), { kind: "one", task: tasks[0] });
  assert.equal(findTask(tasks, "fix").kind, "one");
  assert.equal(findTask(tasks, "zzz").kind, "none");
  assert.equal(findTask([...tasks, { id: "t-3", title: "Fix uploads" }], "fix").kind, "many");
  assert.equal(findTask(tasks, "").kind, "none");
});

test("command tails split into argv with quotes", () => {
  assert.deepEqual(splitArgs("add --title 'two words' --role coder"), ["add", "--title", "two words", "--role", "coder"]);
  assert.deepEqual(splitArgs('a "b c" d'), ["a", "b c", "d"]);
  assert.deepEqual(splitArgs("   "), []);
});

test("role caps and dispatch pause land in .hive", (t) => {
  const repo = mkdtempSync(join(tmpdir(), "hive-tui-actions-"));
  t.after(() => { try { rmSync(repo, { recursive: true, force: true }); } catch { /* gone */ } });
  setLimit(repo, "coder", 3);
  setLimit(repo, "tester", 0);
  assert.deepEqual(readLimits(repo), { coder: 3, tester: 0 });
  assert.equal(setPaused(repo, true, "release").paused, true);
  assert.equal(JSON.parse(readFileSync(join(repo, ".hive", "supervise", "paused.json"), "utf8")).reason, "release");
  assert.equal(setPaused(repo, false).paused, false);
  assert.equal(existsSync(join(repo, ".hive", "supervise", "paused.json")), false);
});

test("every palette command has a description in both languages", () => {
  for (const lang of ["en", "zh-CN"]) {
    const t = messages(lang);
    for (const name of suggest("/")) {
      assert.ok(typeof t.commands[name] === "string" && t.commands[name].length > 0, lang + " /" + name + " needs a description");
    }
  }
});

test("a leading slash is normalized exactly once", () => {
  assert.equal(normalizeCommand("/events"), "events");
  assert.equal(normalizeCommand("//events"), "events");
  assert.equal(normalizeCommand("  /task  "), "task");
  assert.equal(normalizeCommand("task"), "task");
});

test("the slash palette lists and filters commands", () => {
  const all = suggest("/");
  for (const name of ["add", "claim", "done", "fail", "retry", "rm", "limit", "pause", "resume", "archive", "doctor", "watch"]) {
    assert.ok(all.includes(name), name + " is exposed");
  }
  for (const name of ["tasks", "supervise", "service", "run", "mode", "plan", "intervene", "review", "init", "install", "stats"]) {
    assert.ok(!all.includes(name), name + " stays on the CLI");
  }
  assert.deepEqual(suggest("/bo"), ["board"]);
  assert.deepEqual(suggest("/ada"), ["adapter"]);
  assert.equal(suggest("hello"), null);
  assert.equal(suggest("/adapter claude"), null, "arguments close the palette");
});

test("the conversation scrolls with an offset and says so", () => {
  const theme = createTheme("none");
  const state = demoState();
  state.chat = Array.from({ length: 40 }, (_, i) => ({ role: "queen", text: "message " + i }));
  const base = { input: { text: "", cursor: 0 } };
  const bottom = renderFrame({ state, theme, cols: 90, rows: 30, t: messages("zh-CN"), flags: { ...base } }).join("\n");
  assert.match(bottom, /message 39/);
  const up = renderFrame({ state, theme, cols: 90, rows: 30, t: messages("zh-CN"), flags: { ...base, chatScroll: 5 } }).join("\n");
  assert.match(up, /已上翻 5 行/);
  assert.doesNotMatch(up, /message 39/);
});

test("the empty-board hint stays inside the first lane", () => {
  const theme = createTheme("none");
  const state = demoState();
  state.tasks = [];
  state.counts = { pending: 0, claimed: 0, done: 0, failed: 0 };
  state.more = 0;
  const lines = renderFrame({ state, theme, cols: 80, rows: 24, t: messages("en"), flags: { input: { text: "", cursor: 0 } } });
  const hintRow = lines.find((line) => line.includes("no tasks yet"));
  assert.ok(hintRow, "the hint is rendered");
  const separators = barCells(hintRow);
  assert.ok(separators.length >= 3, "lane rules are drawn");
  // Nothing of the hint may sit between the first and second lane rules.
  const cells = [];
  for (const ch of hintRow) {
    const w = charWidth(ch);
    cells.push(ch);
    for (let i = 1; i < w; i += 1) cells.push("");
  }
  const between = cells.slice(separators[0] + 1, separators[1]).join("").trim();
  assert.equal(between, "", "the hint must stay left of the first lane rule");
});

test("a poisoned state renders a fallback frame instead of throwing", () => {
  const theme = createTheme("none");
  const state = {
    repo: "demo",
    status: {},
    counts: {},
    tasks: [null, { id: null, title: undefined, state: "pending", role: null, age: undefined }],
    more: 0,
    chat: [{ role: "queen", text: undefined }, null],
    events: [],
  };
  const lines = renderFrame({ state, theme, cols: 80, rows: 24, t: messages("en"), flags: { input: { text: "", cursor: 0 } } });
  assert.equal(lines.length, 24);
  for (const line of lines) assert.ok(width(line) <= 80);
});

test("long English text never exceeds its width", () => {
  const text = "supercalifragilisticexpialidocious ".repeat(4) + "中".repeat(40);
  for (const max of [5, 12, 30, 71]) {
    assert.ok(wrap(text, max).every((line) => width(line) <= max), "wrap max " + max);
  }
});

test("the status bar drops whole segments instead of half words", () => {
  const theme = createTheme("none");
  const state = demoState();
  state.status.adapter = "claude";
  state.status.anomalies = 3;
  for (const lang of ["en", "zh-CN"]) {
    for (const cols of [50, 70, 90, 120]) {
      const lines = renderFrame({ state, theme, cols, rows: 20, t: messages(lang), flags: { input: { text: "", cursor: 0 } } });
      for (const line of lines) assert.ok(width(line) <= cols, lang + " " + cols + " overflow: " + line);
    }
  }
});

test("the task picker groups cards in board order", () => {
  const labels = { pending: "pending", claimed: "In progress", done: "done", failed: "failed" };
  const tasks = [
    { id: "a", title: "A", state: "failed" },
    { id: "b", title: "B", state: "claimed" },
    { id: "c", title: "C", state: "pending" },
    { id: "d", title: "D", state: "done" },
    { id: "e", title: "E", state: "pending" },
  ];
  const entries = groupTasks(tasks, labels);
  assert.deepEqual(entries.map((entry) => (entry.kind === "header" ? "#" + entry.state : entry.task.id)), [
    "#pending", "c", "e",
    "#claimed", "b",
    "#done", "d",
    "#failed", "a",
  ]);
  const first = firstSelectable(entries);
  assert.equal(entries[first].task.id, "c");
  assert.equal(entries[nextSelectable(entries, first, 1)].task.id, "e");
  assert.equal(entries[nextSelectable(entries, entries.length - 1, 1)].kind, "task");
});

test("a task sub-session is unmistakable and escape returns", () => {
  const theme = createTheme("none");
  const state = demoState();
  const flags = { input: { text: "", cursor: 0 }, subTask: state.tasks[0] };
  const lines = renderFrame({ state, theme, cols: 90, rows: 24, t: messages("zh-CN"), flags });
  assert.match(lines[0], /子会话：Cover the export flow/);
  const text = lines.join("\n");
  assert.match(text, /esc 返回女王/);
  assert.match(text, /\n > /, "the prompt keeps its plain prefix");
  assert.ok(!/待办 6/.test(text), "the board is hidden inside a sub-session");
  assert.ok(!/^[├┌] 女王/m.test(text), "the queen rule is gone inside a sub-session");
  assert.ok(suggest("/").includes("task"), "/task opens the sub-session");
});

test("the frame draws the palette above the prompt", () => {
  const theme = createTheme("none");
  const flags = { input: { text: "/", cursor: 1 }, menu: suggest("/"), menuIndex: 0 };
  const text = renderFrame({ state: demoState(), theme, cols: 90, rows: 26, t: messages("zh-CN"), flags }).join("\n");
  assert.match(text, /\/help/);
  assert.match(text, /全屏看板/);
});

test("the demo queen decides instead of asking permission", () => {
  const chat = demoState().chat.map((message) => message.text).join(" ");
  assert.ok(!/要我|要不要|should I|shall I/i.test(chat), "the queen must not ask whether to split work");
});

test("the frame shows board, queen, counts and input", () => {
  const theme = createTheme("none");
  const text = renderFrame({ state: demoState(), theme, cols: 100, rows: 30, t: messages("en"), flags: {} }).join("\n");
  assert.match(text, /Tasks/);
  assert.match(text, /pending 6/);
  assert.match(text, /Queen/);
  assert.match(text, /> _/);
});

test("relative age is compact", () => {
  const now = Date.parse("2026-12-08T07:00:00Z");
  assert.equal(relativeAge("2026-12-08T06:59:52Z", now), "8s");
  assert.equal(relativeAge("2026-12-08T06:48:00Z", now), "12m");
  assert.equal(relativeAge("2026-12-08T05:00:00Z", now), "2h");
  assert.equal(relativeAge("2026-12-05T07:00:00Z", now), "3d");
  assert.equal(relativeAge("not a date", now), "");
});

test("events and chat are read from .hive", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hive-live-"));
  fs.mkdirSync(path.join(dir, ".hive", "queen"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".hive", "events.jsonl"),
    JSON.stringify({ ts: "2026-12-08T06:51:20.574Z", kind: "task_fail", task: "dsl-400", reason: "boom" }) + "\n");
  fs.writeFileSync(path.join(dir, ".hive", "queen", "chat.jsonl"),
    JSON.stringify({ role: "queen", text: "hi" }) + "\n");
  assert.deepEqual(readEvents(dir), [{ ts: "06:51", kind: "task_fail", text: "boom" }]);
  assert.ok(!readEvents(dir)[0].text.includes("dsl-400"), "task ids stay out of the user-facing event line");
  assert.deepEqual(readChat(dir), [{ role: "queen", text: "hi" }]);
  assert.equal(mapTask({ id: "t1", role: "coder", state: "pending", title: "x" }).id, "t1");
});

test("a saved adapter path wins and unexecutable paths are ignored", () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "hive-adapter-cfg-"));
  const bin = path.join(repo, "claude");
  fs.writeFileSync(bin, "#!/bin/sh\n", { mode: 0o755 });
  setAdapter(repo, "claude", bin);
  const found = findAdapter({ repo, env: { PATH: "/nonexistent" } });
  assert.equal(found.adapter, "claude");
  assert.equal(found.source, "config");
  setAdapter(repo, "claude", path.join(repo, "missing"));
  assert.equal(findAdapter({ repo, env: { PATH: "/nonexistent" } }), null);
});

test("adapter resolution prefers the env override, then claude before codex", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hive-adapters-"));
  const make = (name) => fs.writeFileSync(path.join(dir, name), "#!/bin/sh\n", { mode: 0o755 });
  make("codex");
  assert.equal(findAdapter({ env: { PATH: dir } }).adapter, "codex");
  make("claude");
  assert.equal(findAdapter({ env: { PATH: dir } }).adapter, "claude");
  const override = findAdapter({ env: { PATH: dir, HIVE_CLAUDE_BIN: "/custom/claude" } });
  assert.equal(override.source, "env");
  assert.equal(override.path, "/custom/claude");
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), "hive-none-"));
  assert.equal(findAdapter({ env: { PATH: empty } }), null);
});

test("zh-CN renders the same frame in Chinese", () => {
  const theme = createTheme("none");
  const text = renderFrame({ state: demoState(), theme, cols: 100, rows: 30, t: messages("zh-CN"), flags: {} }).join("\n");
  assert.match(text, /看板/);
  assert.match(text, /待办 6/);
  // Lane order is frozen by the DSH panel: pending, claimed, done, failed.
  assert.ok(text.indexOf("待办 6") < text.indexOf("进行中 2"));
  assert.ok(text.indexOf("进行中 2") < text.indexOf("已完成 97"));
  assert.ok(text.indexOf("已完成 97") < text.indexOf("失败 2"));
  assert.match(text, /女王/);
});

/** Type a string one key at a time (the terminal sends one character per key). */
function typeKeys(state, text) {
  let current = state;
  for (const ch of text) current = handleKey(current, ch).state;
  return current;
}

test("input: typing inserts at the cursor and survives CJK", () => {
  let state = typeKeys(createInput(), "abc");
  assert.equal(state.text, "abc");
  assert.equal(state.cursor, 3);
  state = handleKey(state, "\u001b[D").state;
  state = handleKey(state, "\u001b[D").state;
  assert.equal(state.cursor, 1);
  state = handleKey(state, "中").state;
  assert.equal(state.text, "a中bc");
  // The cursor counts code points, not UTF-16 units, so a wide CJK character
  // is one step and the cursor never lands inside a surrogate pair.
  assert.equal(state.cursor, 2);
  assert.equal(handleKey(state, "\u001b[D").state.cursor, 1);
  assert.equal(handleKey(state, "\u001b[C").state.cursor, 3);
});

test("input: backspace deletes one code point and stops at the start", () => {
  let state = typeKeys(createInput(), "ab中");
  state = handleKey(state, "\u007f").state;
  assert.equal(state.text, "ab");
  assert.equal(state.cursor, 2);
  const empty = handleKey(createInput(), "\u007f").state;
  assert.equal(empty.text, "");
  assert.equal(empty.cursor, 0);
});

test("input: left and right clamp at the edges", () => {
  let state = typeKeys(createInput(), "ab");
  assert.equal(handleKey(state, "\u001b[C").state.cursor, 2);
  state = handleKey(state, "\u001b[D").state;
  state = handleKey(state, "\u001b[D").state;
  state = handleKey(state, "\u001b[C").state;
  assert.equal(state.cursor, 1);
  state = handleKey(state, "\u001b[D").state;
  state = handleKey(state, "\u001b[D").state;
  assert.equal(state.cursor, 0);
});

test("input: enter submits and clears, enter on empty is a no-op", () => {
  const typed = typeKeys(createInput(), "hello");
  const submitted = handleKey(typed, "\r");
  assert.deepEqual(submitted.action, { type: "submit", text: "hello" });
  assert.equal(submitted.state.text, "");
  assert.equal(submitted.state.cursor, 0);
  assert.deepEqual(submitted.state.history, ["hello"]);
  const empty = handleKey(submitted.state, "\r");
  assert.equal(empty.action, null);
  assert.equal(empty.state.text, "");
});

test("input: up/down browse history and consecutive duplicates collapse", () => {
  let state = createInput();
  state = handleKey(typeKeys(state, "first"), "\r").state;
  state = handleKey(typeKeys(state, "first"), "\r").state;
  state = handleKey(typeKeys(state, "second"), "\r").state;
  assert.deepEqual(state.history, ["first", "second"]);
  state = handleKey(state, "\u001b[A").state;
  assert.equal(state.text, "second");
  assert.equal(state.cursor, 6);
  state = handleKey(state, "\u001b[A").state;
  assert.equal(state.text, "first");
  assert.equal(handleKey(state, "\u001b[A").state.text, "first");
  state = handleKey(state, "\u001b[B").state;
  assert.equal(state.text, "second");
  state = handleKey(state, "\u001b[B").state;
  assert.equal(state.text, "");
  assert.equal(handleKey(state, "\u001b[B").state.text, "");
});

test("input: paste inserts text and submits the first complete pasted line", () => {
  const state = typeKeys(createInput(), "hi");
  const plain = handleKey(state, " there");
  assert.equal(plain.action, null);
  assert.equal(plain.state.text, "hi there");
  // A single-line editor cannot hold the rest of the paste: only the first
  // line is kept, and it is submitted as if Enter had followed it.
  const multi = handleKey(plain.state, "world\nsecond line");
  assert.deepEqual(multi.action, { type: "submit", text: "hi thereworld" });
  assert.equal(multi.state.text, "");
  assert.deepEqual(multi.state.history, ["hi thereworld"]);
  // A lone newline with an empty buffer completes nothing.
  assert.equal(handleKey(createInput(), "\n").action, null);
});

test("input: ctrl-c quits and tab cycles focus without touching the buffer", () => {
  const state = typeKeys(createInput(), "abc");
  const quit = handleKey(state, "\u0003");
  assert.deepEqual(quit.action, { type: "quit" });
  assert.equal(quit.state.text, "abc");
  const tab = handleKey(state, "\t");
  assert.deepEqual(tab.action, { type: "cycle-focus" });
  assert.equal(tab.state.text, "abc");
});

test("a long input line scrolls and never widens the frame", () => {
  const theme = createTheme("none");
  for (const lang of ["en", "zh-CN"]) {
    for (const cols of [40, 80, 120]) {
      const base = { state: demoState(), theme, cols, rows: 24, t: messages(lang) };
      const inputs = [
        { text: "x".repeat(200), cursor: 200 },
        { text: "中".repeat(200), cursor: 200 },
        { text: "y".repeat(200), cursor: 0 },
      ];
      for (const input of inputs) {
        const lines = renderFrame({ ...base, flags: { input } });
        assert.equal(lines.length, 24);
        for (const line of lines) {
          assert.ok(width(stripAnsi(line)) <= cols, lang + " " + cols + " input overflow");
        }
      }
    }
  }
  // The tail of a long line stays visible together with the cursor block.
  const lines = renderFrame({
    state: demoState(),
    theme,
    cols: 60,
    rows: 24,
    t: messages("en"),
    flags: { input: { text: "abcdefghij".repeat(20), cursor: 200 } },
  });
  const prompt = lines.map(stripAnsi).find((line) => line.startsWith(" > "));
  assert.ok(prompt, "prompt row is drawn");
  assert.match(prompt, /fghij/);
  assert.match(prompt, /_/);
  assert.equal(width(prompt), 60);
});

test("English demo lanes keep the separators in the same cells on every row", () => {
  const theme = createTheme("none");
  for (const cols of [96, 104, 110]) {
    configureWidth({ cjk: false });
    const lines = renderFrame({ state: demoState("en"), theme, cols, rows: 40, t: messages("en"), flags: { box: "unicode", input: { text: "", cursor: 0 } } });
    const bar = String.fromCharCode(0x2502);
    const cellOfBars = (line) => {
      let x = 0;
      const out = [];
      for (const ch of line) {
        if (ch === bar) out.push(x);
        x += charWidth(ch);
      }
      return out;
    };
    const rows = [2, 3, 4, 5, 6].map((i) => cellOfBars(lines[i]));
    for (const row of rows) assert.deepEqual(row, rows[0]);
    for (const line of lines) assert.ok(width(line) <= cols);
  }
  configureWidth({ cjk: true });
});

test("hostile task text cannot shear the frame or throw", () => {
  const theme = createTheme("none");
  const state = demoState("en");
  const esc = String.fromCharCode(0x1b);
  const lone = String.fromCharCode(0xd800);
  const nasty = [
    String.fromCharCode(0) + esc + "[31mred",
    lone + " lone surrogate",
    "emoji ZWJ",
    "RTL text",
    "e" + String.fromCharCode(0x301) + " combining",
    "a" + String.fromCharCode(9) + "b",
    "line" + String.fromCharCode(10) + "break",
    "x".repeat(400),
  ];
  state.tasks = nasty.map((title, index) => ({ id: "t-" + index, role: "coder", state: index % 2 ? "pending" : "done", title, age: "1m" }));
  for (const cols of [60, 104]) {
    let lines;
    assert.doesNotThrow(() => {
      lines = renderFrame({ state, theme, cols, rows: 30, t: messages("en"), flags: { box: "unicode", input: { text: "", cursor: 0 } } });
    });
    assert.equal(lines.length, 30);
    for (const line of lines) {
      assert.ok(width(line) <= cols, "row wider than the terminal");
      assert.ok(!line.includes(esc), "escape sequence reached the frame");
    }
  }
});

test("a render failure becomes a fallback frame, never an exception", () => {
  const theme = createTheme("none");
  const broken = { ...demoState("en"), tasks: null };
  let lines;
  assert.doesNotThrow(() => {
    lines = renderFrame({ state: broken, theme, cols: 80, rows: 24, t: messages("en"), flags: {} });
  });
  assert.equal(lines.length, 24);
  assert.ok(lines.join("\n").includes("render error"));
});

test("a paint addresses every row absolutely so it can never scroll the frame", () => {
  const esc = String.fromCharCode(27);
  const paint = paintRows(["status", "board", "chat"]);
  assert.ok(paint.includes(esc + "[1;1Hstatus" + esc + "[K"));
  assert.ok(paint.includes(esc + "[2;1Hboard" + esc + "[K"));
  assert.ok(paint.includes(esc + "[3;1Hchat" + esc + "[K"));
  assert.ok(!paint.includes(String.fromCharCode(10)), "no line feed: a tall frame must clip, not scroll");
  assert.ok(!paint.includes(String.fromCharCode(13)), "no carriage return either");
});

test("cursor-position reports are parsed for the terminal width probe", () => {
  const esc = String.fromCharCode(27);
  assert.deepEqual(parseCursorReport(esc + "[1;143R"), { row: 1, col: 143 });
  assert.deepEqual(parseCursorReport("noise" + esc + "[2;21R"), { row: 2, col: 21 });
  assert.equal(parseCursorReport("plain"), null);
  assert.equal(parseCursorReport(esc + "[1;xR"), null);
});

test("legacy chat history is unwrapped instead of showing raw adapter JSON", () => {
  const dir = mkdtempSync(join(tmpdir(), "hive-chat-legacy-"));
  try {
    mkdirSync(join(dir, ".hive", "queen"), { recursive: true });
    const stream = [
      '{"type":"thread.started","thread_id":"t-1"}',
      '{"type":"item.completed","item":{"type":"error","message":"config warning"}}',
      '{"type":"item.completed","item":{"type":"agent_message","text":"真实回复：已拆成两张卡"}}',
      '{"type":"turn.completed"}',
    ].join("\n");
    writeFileSync(join(dir, ".hive", "queen", "chat.jsonl"), JSON.stringify({ role: "queen", text: stream, ts: 1 }) + "\n");
    const chat = readChat(dir);
    assert.equal(chat.length, 1);
    assert.equal(chat[0].text, "真实回复：已拆成两张卡");
    assert.ok(!chat[0].text.includes('"type"'), "no protocol JSON survives the load");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("thinking lines never render undefined metrics", () => {
  const theme = createTheme("none");
  const state = demoState("zh-CN");
  state.chat = [
    { role: "thinking", text: "noise" },
    { role: "thinking", seconds: 2.3, segments: 3, text: "ok" },
  ];
  const lines = renderFrame({ state, theme, cols: 100, rows: 26, t: messages("zh-CN"), flags: { input: { text: "", cursor: 0 }, box: "unicode" } });
  const text = lines.join("\n");
  assert.ok(!text.includes("undefined"), "no undefined in the thinking line");
  assert.ok(text.includes("2.3s"), "stored metrics still render");
});

test("the hint rule does not repeat the project name already in the status bar", () => {
  const theme = createTheme("none");
  const state = demoState("en");
  state.repo = "queen-sandbox";
  const lines = renderFrame({ state, theme, cols: 100, rows: 28, t: messages("en"), flags: { input: { text: "", cursor: 0 }, box: "unicode" } });
  const hintRow = lines.find((line) => line.includes("commands"));
  assert.ok(hintRow, "hint rule rendered");
  assert.ok(!hintRow.includes("queen-sandbox"), "repository name stays only in the status bar");
});
