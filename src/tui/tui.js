import { createTheme, detectColor } from "./theme.js";
import { messages, pickLanguage } from "./i18n.js";
import { demoState } from "./demo.js";
import { adapterStatus, findAdapter } from "./adapters.js";
import { loadLiveState } from "./live.js";
import { renderFrame } from "./panes.js";
import { createInput, handleKey } from "./input.js";
import { configureWidth } from "./text.js";
import { createQueen } from "./queen.js";
import { createMonitor } from "./monitor.js";

const ALT_ON = "\u001b[?1049h";
const ALT_OFF = "\u001b[?1049l";
const CURSOR_OFF = "\u001b[?25l";
const CURSOR_ON = "\u001b[?25h";
const SYNC_ON = "\u001b[?2026h";
const SYNC_OFF = "\u001b[?2026l";

function parseArgs(argv) {
  const options = { demo: false, once: false, monitor: true, width: null, height: null, lang: null, color: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--once") options.once = true;
    else if (arg === "--demo") options.demo = true;
    else if (arg === "--no-monitor") options.monitor = false;
    else if (arg === "--no-color") options.color = "none";
    else if (arg === "--lang") options.lang = argv[++i] ?? null;
    else if (arg === "--width") options.width = Number(argv[++i]);
    else if (arg === "--height") options.height = Number(argv[++i]);
    else if (arg === "--box") options.box = argv[++i] ?? null;
  }
  return options;
}

function clampSize(value, fallback, low) {
  return Number.isFinite(value) && value >= low ? Math.floor(value) : fallback;
}

/**
 * CJK-configured terminals commonly render box-drawing characters as
 * double-width cells, which makes a rule wrapped from single cells take two
 * lines. ASCII borders are one cell everywhere, so CJK locales default to them;
 * HIVE_TUI_BOX or --box overrides either way.
 */
export function pickBox({ env = process.env, override } = {}) {
  const explicit = override || env.HIVE_TUI_BOX;
  if (explicit === "ascii" || explicit === "unicode") return explicit;
  const tag = env.LC_ALL || env.LC_CTYPE || env.LANG || "";
  return /^(zh|ja|ko)/i.test(tag) ? "ascii" : "unicode";
}

export async function runTui(argv = [], { repo = process.cwd() } = {}) {
  const options = parseArgs(argv);
  const lang = pickLanguage({ override: options.lang });
  // Same locale signal as the border choice: CJK terminals render ambiguous
  // width characters double, so measure them double as well.
  const cjkLocale = /^(zh|ja|ko)/i.test(process.env.LC_ALL || process.env.LC_CTYPE || process.env.LANG || "");
  configureWidth({ cjk: cjkLocale });
  const t = messages(lang);
  const theme = createTheme(options.color ?? detectColor());
  let state;
  if (options.demo) {
    state = demoState();
  } else {
    try {
      state = loadLiveState(repo);
    } catch (error) {
      process.stderr.write("hive tui: " + error.message + "\n");
      return 1;
    }
    if (state.chat.length === 0) state.chat.push({ role: "queen", text: t.welcome(state.counts) });
  }
  const foundAdapter = findAdapter();
  const adapter = adapterStatus(foundAdapter);
  state.status.adapter = adapter.label;
  state.status.adapterHint = adapter.hint;
  const flags = {
    focus: "chat",
    thinkingExpanded: false,
    eventsExpanded: false,
    chatCollapsed: false,
    fullBoard: false,
    input: createInput(),
    box: pickBox({ override: options.box }),
  };
  // One column short of the terminal: a line that exactly fills the last cell
  // can wrap on terminals that wrap eagerly, scrolling the whole frame up.
  // Never exceed the terminal: a frame as wide as the last column wraps on
  // terminals that wrap eagerly and scrolls the whole screen up.
  const ttyCols = process.stdout.columns || 0;
  const ttyRows = process.stdout.rows || 0;
  const frameCols = () => (ttyCols ? ttyCols - 1 : 80);
  const size = {
    cols: clampSize(Math.min(options.width ?? frameCols(), frameCols()), frameCols(), 40),
    rows: clampSize(Math.min(options.height ?? (ttyRows || 24), ttyRows || 24), ttyRows || 24, 12),
  };

  const frame = () => renderFrame({ state, theme, cols: size.cols, rows: size.rows, t, flags }).join("\n");

  if (options.once || !process.stdin.isTTY || !process.stdout.isTTY) {
    process.stdout.write(frame() + "\n");
    return 0;
  }

  let done = false;
  const write = (chunk) => process.stdout.write(chunk);
  // In raw mode a bare LF does not return to column 0; emit CRLF explicitly.
  const draw = () => write(SYNC_ON + "\u001b[H"
    + frame().split("\n").map((line) => line + "\u001b[K").join("\r\n")
    + SYNC_OFF);

  // The monitor is created only after the first frame, so a slow first round
  // never delays the initial screen. cleanup() is the single stop point for
  // quit keys and signals.
  let monitor = null;
  const cleanup = () => {
    if (done) return;
    done = true;
    monitor?.stop();
    monitor = null;
    process.stdin.setRawMode?.(false);
    process.stdin.pause();
    write(CURSOR_ON + ALT_OFF);
  };

  let busy = false;
  let queen = null;
  /** One adapter turn per submit; the reply is appended when it resolves. */
  const submit = (text) => {
    if (options.demo) { state.chat.push({ role: "error", text: t.demoHint }); return; }
    if (!foundAdapter) { state.chat.push({ role: "error", text: t.noAdapter }); return; }
    if (busy) { state.chat.push({ role: "error", text: t.busy }); return; }
    busy = true;
    state.chat.push({ role: "waiting" });
    draw();
    queen ??= createQueen({ repo, adapter: foundAdapter.adapter, bin: foundAdapter.path });
    queen.send(text).then(({ text: answer, thinking }) => {
      const at = state.chat.findIndex((message) => message.role === "waiting");
      if (at >= 0) state.chat.splice(at, 1);
      if (answer) state.chat.push({ role: "queen", text: answer });
      if (thinking) {
        state.chat.push({
          role: "thinking",
          text: thinking,
          seconds: 0,
          segments: thinking.split("\n").length,
        });
      }
    }).catch((error) => {
      const at = state.chat.findIndex((message) => message.role === "waiting");
      if (at >= 0) state.chat.splice(at, 1);
      state.chat.push({ role: "error", text: String(error && error.message ? error.message : error) });
    }).finally(() => { busy = false; draw(); });
  };

  const focusOrder = ["chat", "board", "events"];
  const onKey = (data) => {
    const key = data.toString();
    // Single-letter commands only fire on an empty prompt, so b/e/c/q are
    // ordinary text once the user starts typing (and q no longer quits).
    const idle = flags.input.text === "";
    if (idle && key === "q") { cleanup(); process.exit(0); return; }
    if (idle && key === "b") flags.fullBoard = !flags.fullBoard;
    else if (idle && key === "e") flags.eventsExpanded = !flags.eventsExpanded;
    else if (idle && key === "c") flags.chatCollapsed = !flags.chatCollapsed;
    else {
      const result = handleKey(flags.input, key);
      flags.input = result.state;
      const action = result.action;
      if (action && action.type === "quit") { cleanup(); process.exit(0); return; }
      if (action && action.type === "cycle-focus") {
        flags.focus = focusOrder[(focusOrder.indexOf(flags.focus) + 1) % focusOrder.length];
      } else if (action && action.type === "submit") {
        state.chat.push({ role: "user", text: action.text });
        submit(action.text);
      } else if (key === "\r") {
        // Enter on an empty prompt keeps its old job: expand or hide the
        // most recent thinking block.
        flags.thinkingExpanded = !flags.thinkingExpanded;
      }
    }
    draw();
  };

  process.stdout.write(ALT_ON + "\u001b[2J" + CURSOR_OFF);
  process.stdin.setRawMode?.(true);
  process.stdin.resume();
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", onKey);
  const onResize = () => {
    size.cols = clampSize(process.stdout.columns ? process.stdout.columns - 1 : size.cols, size.cols, 40);
    size.rows = clampSize(process.stdout.rows || size.rows, size.rows, 12);
    draw();
  };
  process.stdout.on("resize", onResize);
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.once(signal, () => { cleanup(); process.exit(0); });
  }
  draw();
  if (!options.demo && options.monitor) {
    monitor = createMonitor({
      repo,
      // Use the CLI the user actually has (claude/codex/dsh) as the executor.
      adapter: foundAdapter ? foundAdapter.adapter : undefined,
      onTick: (fresh, round) => {
        // Chat belongs to this session: a tick refreshes the board and events but
        // never replaces what the user and queen have said.
        state.counts = fresh.counts;
        state.more = fresh.more;
        state.tasks = fresh.tasks;
        state.events = fresh.events;
        state.status.phase = round.phase ?? null;
        state.status.lastRound = {
          dispatched: round.dispatched ?? 0,
          done: round.done ?? 0,
          failed: round.failed ?? 0,
          reconciled: Array.isArray(round.reconciled) ? round.reconciled.length : 0,
        };
        draw();
      },
      // createMonitor dedupes identical messages, so this stays one line per
      // distinct failure instead of a frame-by-frame flood.
      onError: (error) => {
        state.chat.push({ role: "error", text: "monitor: " + error.message });
        draw();
      },
    });
    monitor.start();
  }
  process.once("exit", () => { monitor?.stop(); });
  await new Promise((resolve) => process.stdin.once("end", resolve));
  cleanup();
  return 0;
}
