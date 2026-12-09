import { createTheme, detectColor } from "./theme.js";
import { messages, pickLanguage } from "./i18n.js";
import { demoState } from "./demo.js";
import { spawn } from "node:child_process";
import { ADAPTER_ORDER, INSTALL_PACKAGES, adapterStatus, findAdapter, isExecutable, setAdapter } from "./adapters.js";
import { loadLiveState } from "./live.js";
import { inputCursorX, renderFrame } from "./panes.js";
import { promptRow } from "./layout.js";
import { createInput, handleKey } from "./input.js";
import { COMMAND_NAMES, suggest } from "./suggest.js";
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
  let foundAdapter = findAdapter({ repo });
  // No adapter is a first-run state, not an error: say what to do about it.
  if (!options.demo && !foundAdapter) state.chat.push({ role: "queen", text: t.adapterHelp });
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
  // Autowrap off: an accidental write in the last column (or an IME preedit
  // wider than the remaining cells) must never scroll the whole frame up.
  const draw = () => {
    // The palette opens on "/" and closes once arguments are typed.
    const closedFor = flags.input.text === flags.menuClosedFor;
    flags.menu = closedFor ? null : suggest(flags.input.text);
    if (flags.menu && flags.menu.length > 0) {
      flags.menuIndex = Math.min(Math.max(0, flags.menuIndex || 0), flags.menu.length - 1);
    } else {
      flags.menuIndex = 0;
    }
    const body = frame().split("\n").map((line) => line + "\u001b[K").join("\r\n");
    const cursorX = inputCursorX(flags.input, size.cols, t);
    // Park the real cursor on the prompt: the IME draws its preedit there.
    write(SYNC_ON + "\u001b[H" + body
      + "\u001b[" + (promptRow(size.rows) + 1) + ";" + (cursorX + 1) + "H" + CURSOR_ON + SYNC_OFF);
  };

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
    write("\u001b[?7h" + CURSOR_ON + ALT_OFF);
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
    }).finally(() => {
      busy = false;
      // Show what the queen just planned, then let the monitor dispatch it
      // without waiting for the next scheduled round.
      try {
        const fresh = loadLiveState(repo);
        state.counts = fresh.counts;
        state.more = fresh.more;
        state.tasks = fresh.tasks;
        state.events = fresh.events;
      } catch {
        // a board that cannot be read keeps the previous frame
      }
      draw();
      void monitor?.tick();
    });
  };

  const focusOrder = ["chat", "board", "events"];
  /** Re-detect the adapter and restart the monitor with the new executor. */
  const refreshAdapter = () => {
    foundAdapter = findAdapter({ repo });
    const status = adapterStatus(foundAdapter);
    state.status.adapter = status.label;
    state.status.adapterHint = status.hint;
    if (!options.demo && options.monitor) {
      monitor?.stop();
      monitor = null;
      startMonitor();
    }
  };
  /** /adapter <claude|codex|dsh> <path> — remember the binary in .hive/adapters.json */
  const setAdapterCommand = (arg) => {
    const parts = arg.trim().split(/\s+/);
    const name = parts[0];
    const binPath = parts.slice(1).join(" ");
    if (!ADAPTER_ORDER.includes(name) || binPath === "") {
      state.chat.push({ role: "error", text: t.adapterUsage });
      return;
    }
    if (!isExecutable(binPath)) {
      state.chat.push({ role: "error", text: t.adapterBad(binPath) });
      return;
    }
    setAdapter(repo, name, binPath);
    refreshAdapter();
    state.chat.push({ role: "queen", text: t.adapterSet(name, binPath) });
  };
  /** /install <claude|codex|dsh> — npm install -g in the background, then re-detect. */
  const installCommand = (arg) => {
    const name = arg.trim().toLowerCase();
    const pkg = INSTALL_PACKAGES[name];
    if (!pkg) {
      state.chat.push({ role: "error", text: t.installUsage });
      return;
    }
    state.chat.push({ role: "queen", text: t.installStart(pkg) });
    draw();
    const npm = process.platform === "win32" ? "npm.cmd" : "npm";
    const child = spawn(npm, ["install", "-g", pkg], { stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout?.on("data", (chunk) => { output += chunk; });
    child.stderr?.on("data", (chunk) => { output += chunk; });
    child.on("error", (error) => {
      state.chat.push({ role: "error", text: t.installFail(error.message) });
      draw();
    });
    child.on("close", (code) => {
      if (code !== 0) {
        const tail = output.trim().split("\n").slice(-2).join(" ");
        state.chat.push({ role: "error", text: t.installFail(tail || "npm exited " + code) });
        draw();
        return;
      }
      refreshAdapter();
      state.chat.push({
        role: "queen",
        text: foundAdapter ? t.installDone(foundAdapter.adapter) : t.installFail("npm finished but no adapter is on PATH"),
      });
      draw();
    });
  };
  const helpText = () => {
    const lines = COMMAND_NAMES.map((name) => "/" + name + "  " + (t.commands[name] || ""));
    return lines.join("\n") + "\n" + t.hint;
  };
  const COMMANDS = {
    help: () => state.chat.push({ role: "queen", text: helpText() }),
    board: () => { flags.fullBoard = !flags.fullBoard; },
    events: () => { flags.eventsExpanded = !flags.eventsExpanded; },
    collapse: () => { flags.chatCollapsed = !flags.chatCollapsed; },
    think: () => { flags.thinkingExpanded = !flags.thinkingExpanded; },
    quit: () => { cleanup(); process.exit(0); },
    adapter: (arg) => setAdapterCommand(arg),
    install: (arg) => installCommand(arg),
  };
  /** Slash commands only: every plain letter is text, so nothing is eaten. */
  const runCommand = (line) => {
    const trimmed = line.trim();
    const [, name, ...rest] = trimmed.match(/^(\S+)\s*(.*)$/s) || [];
    const command = COMMANDS[(name || "").toLowerCase()];
    if (!command) {
      state.chat.push({ role: "error", text: t.unknownCommand(name || "") });
      return;
    }
    command(rest.join(" "));
  };
  const onKey = (data) => {
    const key = data.toString();
    // While the palette is open it owns the arrows, Tab, Enter and Escape.
    if (flags.menu && flags.menu.length > 0) {
      if (key === "\u001b[A" || key === "\u001b[B") {
        const delta = key === "\u001b[A" ? -1 : 1;
        flags.menuIndex = (flags.menuIndex + delta + flags.menu.length) % flags.menu.length;
        draw();
        return;
      }
      if (key === "\t" || key === "\r" || key === "\u001b[C") {
        const name = flags.menu[flags.menuIndex];
        const text = "/" + name + " ";
        flags.input = { text, cursor: text.length, history: flags.input.history, historyIndex: -1 };
        flags.menu = null;
        flags.menuIndex = 0;
        draw();
        return;
      }
      if (key === "\u001b") {
        flags.menuClosedFor = flags.input.text;
        draw();
        return;
      }
    }
    // Escape leaves the full-board view (the palette above consumes it first).
    if (key === "\u001b" && flags.fullBoard) {
      flags.fullBoard = false;
      draw();
      return;
    }
    const result = handleKey(flags.input, key);
    flags.input = result.state;
    const action = result.action;
    if (action && action.type === "quit") { cleanup(); process.exit(0); return; }
    if (action && action.type === "cycle-focus") {
      flags.focus = focusOrder[(focusOrder.indexOf(flags.focus) + 1) % focusOrder.length];
    } else if (action && action.type === "submit") {
      if (action.text.startsWith("/")) {
        runCommand(action.text.slice(1));
      } else {
        state.chat.push({ role: "user", text: action.text });
        submit(action.text);
      }
    } else if (key === "\r") {
      // Enter on an empty prompt still expands or hides the thinking block.
      flags.thinkingExpanded = !flags.thinkingExpanded;
    }
    draw();
  };

  flags.cursorBlock = false;
  process.stdout.write(ALT_ON + "\u001b[?7l" + "\u001b[2J" + CURSOR_OFF);
  process.stdin.setRawMode?.(true);
  process.stdin.resume();
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", onKey);
  const onResize = () => {
    size.cols = clampSize(process.stdout.columns ? process.stdout.columns - 1 : size.cols, size.cols, 40);
    size.rows = clampSize(process.stdout.rows || size.rows, size.rows, 12);
    // Clear first: a terminal may reflow its own buffer on resize, and a full
    // repaint over reflowed rows is how boxes end up shifted by a cell.
    write("\u001b[2J");
    draw();
  };
  process.stdout.on("resize", onResize);
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.once(signal, () => { cleanup(); process.exit(0); });
  }
  draw();

  /** Create the supervisor loop for the current adapter (hoisted for /adapter). */
  function startMonitor() {
    if (options.demo || !options.monitor || monitor !== null) return;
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
  startMonitor();
  process.once("exit", () => { monitor?.stop(); });
  await new Promise((resolve) => process.stdin.once("end", resolve));
  cleanup();
  return 0;
}
