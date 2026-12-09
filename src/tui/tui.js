import { createTheme, detectColor } from "./theme.js";
import { messages, pickLanguage } from "./i18n.js";
import { demoState } from "./demo.js";
import { spawn } from "node:child_process";
import { ADAPTER_ORDER, adapterStatus, deepSearchAdapter, findAdapter, getPreferredAdapter, isExecutable, setAdapter, setPreferredAdapter } from "./adapters.js";
import { setupAdapter } from "./setup.js";
import { loadLiveState } from "./live.js";
import { inputCursorX, renderFrame } from "./panes.js";
import { promptRow } from "./layout.js";
import { createInput, handleKey } from "./input.js";
import { COMMAND_NAMES, PASSTHROUGH, normalizeCommand, suggest } from "./suggest.js";
import { EXECUTOR_PACKAGES, findTask, firstSelectable, groupTasks, installExecutor, nextSelectable, runHive, setLimit, setPaused, splitArgs } from "./actions.js";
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
    else if (arg === "--adapter") options.adapter = argv[++i] ?? null;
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

/** Parse a Device Status Report (cursor position): ESC [ row ; col R. */
export function parseCursorReport(text) {
  const value = String(text);
  const open = value.lastIndexOf("[");
  if (open === -1) return null;
  const rest = value.slice(open + 1);
  const close = rest.indexOf("R");
  if (close === -1) return null;
  const parts = rest.slice(0, close).split(";").map(Number);
  if (parts.length !== 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) return null;
  return { row: parts[0], col: parts[1] };
}

/**
 * One paint's body: every row is addressed absolutely. LF-joined output would
 * scroll the whole screen when the frame is taller than the terminal (board
 * scrolled off the top); absolute rows clip at the bottom instead.
 */
export function paintRows(lines) {
  return lines.map((line, index) => "\u001b[" + (index + 1) + ";1H" + line + "\u001b[K").join("");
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
  // Without an executor the queen cannot do anything, so the search runs before
  // the full-screen UI: a thorough lookup first, then an install/path choice.
  if (!options.demo && process.stdin.isTTY && process.stdout.isTTY) {
    if (options.adapter) {
      if (!ADAPTER_ORDER.includes(options.adapter)) {
        process.stderr.write("hive tui: --adapter must be claude, codex or dsh\n");
        return 1;
      }
      const wanted = deepSearchAdapter({ repo, adapter: options.adapter });
      if (!wanted) {
        process.stderr.write("hive tui: no " + options.adapter + " binary found; install it or pass /adapter " + options.adapter + " <path>\n");
        return 1;
      }
      setAdapter(repo, options.adapter, wanted.path);
      setPreferredAdapter(repo, options.adapter);
    }
    let found = deepSearchAdapter({ repo });
    // Persist a hit outside PATH: the rest of the TUI resolves the adapter via
    // .hive/adapters.json.
    if (found && found.source !== "config") setAdapter(repo, found.adapter, found.path);
    if (!found) {
      found = await setupAdapter({ repo, t });
      if (!found) {
        process.stderr.write(t.setupQuitMsg + "\n");
        return 1;
      }
    }
  }
  let state;
  if (options.demo) {
    state = demoState(lang);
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
    subTask: null,
    picker: null,
    chatScroll: 0,
    input: createInput(),
    box: pickBox({ override: options.box }),
  };
  // One column short of the terminal: a line that exactly fills the last cell
  // can wrap on terminals that wrap eagerly, scrolling the whole frame up.
  // Never exceed the terminal: a frame as wide as the last column wraps on
  // terminals that wrap eagerly and scrolls the whole screen up.
  const ttyCols = process.stdout.columns || 0;
  const ttyRows = process.stdout.rows || 0;
  // Leave four columns unused on the right: macOS Terminal draws an overlay
  // scrollbar over the last cells and reports columns for the full width, so a
  // label placed on the final columns is clipped ("执行器 cla"). The margin also
  // absorbs fonts where ambiguous glyphs render one cell wider than measured.
  const rightMargin = 6;
  const frameCols = () => (ttyCols ? Math.max(40, ttyCols - rightMargin) : 80);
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
  // The terminal can be resized behind our back (profile restore, tmux, a
  // window manager that does not deliver SIGWINCH). Re-read it on every paint
  // and never trust the size captured at startup.
  const refreshSize = () => {
    const nowCols = process.stdout.columns || 0;
    const nowRows = process.stdout.rows || 0;
    if (nowCols) {
      const usable = Math.max(40, Math.min(nowCols, measuredMaxCols) - rightMargin);
      size.cols = clampSize(Math.min(options.width ?? usable, usable), size.cols, 40);
    }
    if (nowRows) size.rows = clampSize(Math.min(options.height ?? nowRows, nowRows), size.rows, 12);
  };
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
    // A paint failure must never kill the interface: degrade to one plain line.
    try {
      refreshSize();
      const lines = frame().split("\n").slice(0, size.rows);
      const body = paintRows(lines);
      const cursorX = inputCursorX(flags.input, size.cols, t);
      // Park the real cursor on the prompt: the IME draws its preedit there.
      write(SYNC_ON + "\u001b[H" + body
        + "\u001b[" + (promptRow(size.rows) + 1) + ";" + (cursorX + 1) + "H" + CURSOR_ON + SYNC_OFF);
    } catch (error) {
      try {
        write("\u001b[H" + "hive: render error — " + (error && error.message ? error.message : String(error)) + "\u001b[K");
      } catch {
        // the terminal itself is gone; nothing else to do
      }
    }
  };

  // The monitor is created only after the first frame, so a slow first round
  // never delays the initial screen. cleanup() is the single stop point for
  // quit keys and signals.
  let monitor = null;
  const cleanup = () => {
    if (done) return;
    done = true;
    if (onGlobalError) {
      process.removeListener("uncaughtException", onGlobalError);
      process.removeListener("unhandledRejection", onGlobalError);
      onGlobalError = null;
    }
    monitor?.stop();
    monitor = null;
    process.stdin.setRawMode?.(false);
    process.stdin.pause();
    write("\u001b[?7h" + CURSOR_ON + ALT_OFF);
  };

  let busy = false;
  let queen = null;
  let onGlobalError = null;
  /** One adapter turn per submit; the reply is appended when it resolves. */
  const submit = (text) => {
    flags.chatScroll = 0;
    if (options.demo) { state.chat.push({ role: "error", text: t.demoHint }); return; }
    // A pending /adapter path prompt: the next line is the binary path.
    if (flags.pendingAction && flags.pendingAction.kind === "adapterPath") {
      const { name } = flags.pendingAction;
      flags.pendingAction = null;
      const binPath = text.trim();
      state.chat.push({ role: "you", text });
      if (!isExecutable(binPath)) {
        say("error", t.adapterBad(binPath));
        return;
      }
      setAdapter(repo, name, binPath);
      setPreferredAdapter(repo, name);
      refreshAdapter();
      say("queen", t.adapterSet(name, binPath));
      return;
    }
    // A pending /fail picker: the next line is the failure reason.
    if (flags.pendingAction && flags.pendingAction.kind === "fail") {
      const { task } = flags.pendingAction;
      flags.pendingAction = null;
      state.chat.push({ role: "you", text });
      draw();
      void runEcho("hive tasks fail " + task.id, ["tasks", "fail", task.id, "--reason", text]);
      return;
    }
    // Sub-session: the line goes to this task, not to the queen.
    if (flags.subTask) {
      const card = flags.subTask;
      state.chat.push({ role: "you", text });
      draw();
      void runHive(repo, ["intervene", "--action", "guide", "--task", card.id, "--reason", text]).then((guide) => {
        if (guide.code === 0) {
          const body = [guide.stdout.trim(), guide.stderr.trim()].filter(Boolean).join("\n");
          if (body) state.chat.push({ role: "output", text: body });
          state.chat.push({ role: "queen", text: t.subSent(card.title) });
          draw();
          return null;
        }
        return runHive(repo, ["tasks", "reopen", card.id, "--reason", text]).then((reopen) => {
          const body = [reopen.stdout.trim(), reopen.stderr.trim()].filter(Boolean).join("\n");
          if (body) state.chat.push({ role: "output", text: body });
          state.chat.push({ role: "queen", text: reopen.code === 0 ? t.subFallback(card.title) : t.subSent(card.title) });
          draw();
        });
      });
      return;
    }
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
    // The queen process is bound to one adapter/bin at creation time: drop it so
    // the next message starts on the executor the user just picked.
    queen = null;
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
  /** Pick one executor; if it is absent, offer path-or-install. */
  const chooseAdapter = () => {
    const options = ADAPTER_ORDER.map((name) => {
      const found = deepSearchAdapter({ repo, adapter: name });
      return {
        id: name,
        adapter: name,
        path: found ? found.path : null,
        title: name + (found ? t.adapterInstalled : ""),
        state: "pending",
      };
    });
    flags.picker = {
      entries: [{ kind: "header", state: "pending", text: t.adapterPickHeader }].concat(
        options.map((option) => ({ kind: "task", state: "pending", task: option })),
      ),
      index: 1,
      run: (option) => {
        if (option.path) {
          setAdapter(repo, option.adapter, option.path);
          setPreferredAdapter(repo, option.adapter);
          refreshAdapter();
          say("queen", t.adapterSet(option.adapter, option.path));
          return;
        }
        flags.picker = {
          entries: [
            { kind: "header", state: "pending", text: t.adapterNotFound(option.adapter) },
            { kind: "task", state: "pending", task: { mode: "path", adapter: option.adapter, title: t.adapterChoicePath } },
            { kind: "task", state: "pending", task: { mode: "install", adapter: option.adapter, title: t.adapterChoiceInstall } },
          ],
          index: 1,
          run: (choice) => {
            if (choice.mode === "path") {
              flags.pendingAction = { kind: "adapterPath", name: choice.adapter };
              say("queen", t.adapterPathPrompt(choice.adapter));
              return;
            }
            say("queen", t.adapterInstallStart(EXECUTOR_PACKAGES[choice.adapter]));
            void installExecutor(choice.adapter).then((result) => {
              if (result.code !== 0) {
                say("error", t.adapterInstallFail(String(result.output || "").trim().split("\n").pop() || "npm exited " + result.code));
                return;
              }
              const found = deepSearchAdapter({ repo, adapter: choice.adapter });
              if (!found) {
                say("error", t.adapterInstallFail("npm finished but no binary was found"));
                return;
              }
              setAdapter(repo, choice.adapter, found.path);
              setPreferredAdapter(repo, choice.adapter);
              refreshAdapter();
              say("queen", t.adapterInstallDone(choice.adapter, found.path));
            });
          },
        };
        draw();
      },
    };
    draw();
  };
  const setAdapterCommand = (arg) => {
    const parts = arg.trim().split(/\s+/).filter(Boolean);
    const name = parts[0];
    const binPath = parts.slice(1).join(" ");
    if (parts.length === 0) {
      chooseAdapter();
      return;
    }
    if (!ADAPTER_ORDER.includes(name)) {
      state.chat.push({ role: "error", text: t.adapterUsage });
      return;
    }
    // "/adapter codex" alone means "use codex": find it and remember the choice.
    if (binPath === "") {
      const found = deepSearchAdapter({ repo, adapter: name });
      if (!found) {
        state.chat.push({ role: "error", text: t.adapterMissing(name) });
        return;
      }
      setAdapter(repo, name, found.path);
      setPreferredAdapter(repo, name);
      refreshAdapter();
      state.chat.push({ role: "queen", text: t.adapterSet(name, found.path) });
      return;
    }
    if (!isExecutable(binPath)) {
      state.chat.push({ role: "error", text: t.adapterBad(binPath) });
      return;
    }
    setAdapter(repo, name, binPath);
    setPreferredAdapter(repo, name);
    refreshAdapter();
    state.chat.push({ role: "queen", text: t.adapterSet(name, binPath) });
  };

  /** Help is one chat line per command: wrapping never merges two commands. */
  const helpMessages = () => {
    const messages = COMMAND_NAMES.map((name) => ({ role: "output", text: "/" + name + "  " + (t.commands[name] || "") }));
    messages.push({ role: "output", text: t.hint });
    return messages;
  };
  /** Append a line to the chat and repaint. */
  const say = (role, text) => {
    if (text === "" || text == null) return;
    state.chat.push({ role, text });
    draw();
  };

  /** Run one hive subcommand and echo its output as a dim block. */
  const runEcho = async (label, argv) => {
    say("output", "› " + label);
    const result = await runHive(repo, argv);
    const body = [result.stdout.trim(), result.stderr.trim()].filter(Boolean).join("\n") || t.noOutput;
    const prefix = result.code === 0 ? "" : "[" + (result.code ?? "error") + "] ";
    say("output", prefix + body);
  };

  /** Resolve a card by id or unique title fragment. */
  const findCard = async (needle) => {
    const result = await runHive(repo, ["tasks", "list", "--json", "--limit", "200"]);
    let tasks = [];
    try {
      const parsed = JSON.parse(result.stdout);
      tasks = Array.isArray(parsed) ? parsed : parsed.items || [];
    } catch {
      say("error", result.stderr.trim() || t.boardUnreadable);
      return null;
    }
    const found = findTask(tasks, needle);
    if (found.kind === "one") return found.task;
    if (found.kind === "many") {
      say("error", t.ambiguousCard(found.tasks.slice(0, 5).map((task) => task.title).join(" / ")));
      return null;
    }
    say("error", t.noSuchCard(needle));
    return null;
  };

  const cardCommand = (verb, build) => async (arg) => {
    const needle = (arg || "").trim();
    if (!needle) return say("error", t.cmdCardNeedle);
    const task = await findCard(needle);
    if (task) await runEcho("hive tasks " + verb + " " + task.id, build(task));
  };

  const splitOnBar = (arg) => (arg || "").split("|").map((part) => part.trim());

  /** Load cards, filter by state and open the picker with a per-card action. */
  const pickAndRun = async (states, run) => {
    const result = await runHive(repo, ["tasks", "list", "--json", "--limit", "200"]);
    let tasks = [];
    try {
      const parsed = JSON.parse(result.stdout);
      tasks = Array.isArray(parsed) ? parsed : parsed.items || [];
    } catch {
      return say("error", result.stderr.trim() || t.boardUnreadable);
    }
    const entries = groupTasks(tasks, t, 60, states);
    if (!entries.some((entry) => entry.kind === "task")) return say("error", t.noTasks);
    flags.picker = { entries, index: firstSelectable(entries), run };
    draw();
  };

  /** Enter one card's sub-session (marked in the top bar and the prompt). */
  const openSubTask = (card) => {
    flags.subTask = card;
    say("queen", t.subOpened(card.title));
    void runHive(repo, ["tasks", "show", card.id, "--json"]).then((detail) => {
      if (detail.code !== 0 || !detail.stdout.trim()) return;
      let parsed = null;
      try { parsed = JSON.parse(detail.stdout); } catch { /* keep raw below */ }
      if (!parsed || typeof parsed !== "object") {
        say("output", detail.stdout.trim());
        return;
      }
      const scope = Array.isArray(parsed.scope) ? parsed.scope.join(", ") : parsed.scope;
      const lines = [
        t.detailState(parsed.state || "") + (parsed.role ? " · " + t.detailRole(parsed.role) : ""),
        scope ? t.detailScope(scope) : null,
        parsed.acceptance ? t.detailAcceptance(parsed.acceptance) : null,
        parsed.reason ? t.detailReason(parsed.reason) : null,
      ].filter(Boolean);
      for (const line of lines) say("output", line);
    });
  };

  const COMMANDS = {
    help: () => {
      for (const message of helpMessages()) state.chat.push(message);
      draw();
    },
    board: () => { flags.fullBoard = !flags.fullBoard; draw(); },
    events: () => { flags.eventsExpanded = !flags.eventsExpanded; draw(); },
    collapse: () => { flags.chatCollapsed = !flags.chatCollapsed; draw(); },
    think: () => { flags.thinkingExpanded = !flags.thinkingExpanded; draw(); },
    quit: () => { cleanup(); process.exit(0); },
    adapter: (arg) => setAdapterCommand(arg),
    task: async (arg) => {
      const needle = (arg || "").trim();
      if (needle) {
        const card = await findCard(needle);
        if (!card) return;
        openSubTask(card);
        return;
      }
      await pickAndRun(null, openSubTask);
    },
    add: async (arg) => {
      const [title, acceptance] = splitOnBar(arg);
      if (!title || !acceptance) return say("error", t.cmdAddUsage);
      await runEcho("hive tasks add", ["tasks", "add", "--title", title, "--acceptance", acceptance]);
    },
    claim: async (arg) => {
      if ((arg || "").trim()) return cardCommand("claim", (task) => ["tasks", "claim", task.id, "--agent", "queen-tui"])(arg);
      await pickAndRun(["pending"], (task) => {
        void runEcho("hive tasks claim " + task.id, ["tasks", "claim", task.id, "--agent", "queen-tui"]);
      });
    },
    done: async (arg) => {
      if ((arg || "").trim()) return cardCommand("done", (task) => ["tasks", "done", task.id])(arg);
      await pickAndRun(["claimed"], (task) => {
        void runEcho("hive tasks done " + task.id, ["tasks", "done", task.id]);
      });
    },
    retry: async (arg) => {
      if ((arg || "").trim()) return cardCommand("retry", (task) => ["tasks", "retry", task.id])(arg);
      await pickAndRun(["failed"], (task) => {
        void runEcho("hive tasks retry " + task.id, ["tasks", "retry", task.id]);
      });
    },
    rm: async (arg) => {
      if ((arg || "").trim()) return cardCommand("rm", (task) => ["tasks", "rm", task.id])(arg);
      await pickAndRun(null, (task) => {
        void runEcho("hive tasks rm " + task.id, ["tasks", "rm", task.id]);
      });
    },
    fail: async (arg) => {
      if ((arg || "").trim()) {
        const [title, reason] = splitOnBar(arg);
        if (!title || !reason) return say("error", t.cmdFailUsage);
        const task = await findCard(title);
        if (task) await runEcho("hive tasks fail " + task.id, ["tasks", "fail", task.id, "--reason", reason]);
        return;
      }
      await pickAndRun(["claimed"], (task) => {
        flags.pendingAction = { kind: "fail", task };
        say("queen", t.failReasonPrompt(task.title));
      });
    },
    limit: (arg) => {
      const [role, value] = splitArgs(arg);
      const n = Number(value);
      if (!role || !Number.isInteger(n) || n < 0) return say("error", t.cmdLimitUsage);
      setLimit(repo, role, n);
      say("queen", t.limitSet(role, n));
    },
    pause: (arg) => {
      setPaused(repo, true, (arg || "").trim());
      say("queen", t.paused((arg || "").trim()));
    },
    resume: () => { setPaused(repo, false); say("queen", t.resumed); },
    archive: () => runEcho("hive tasks gc --archive", ["tasks", "gc", "--archive", "--before", new Date().toISOString()]),
  };

  /** Slash commands only: every plain letter is text, so nothing is eaten. */
  const runCommand = (line) => {
    // The palette hands over "/name"; the prompt hands over bare text. Strip the
    // leading slash exactly once so both paths reach the same command table.
    const trimmed = normalizeCommand(line);
    const [, name, ...rest] = trimmed.match(/^(\S+)\s*(.*)$/s) || [];
    const key = (name || "").toLowerCase();
    const command = COMMANDS[key];
    if (command) {
      try {
        const result = command(rest.join(" "));
        if (result && typeof result.then === "function") result.catch(reportInternal);
      } catch (error) {
        reportInternal(error);
      }
      return;
    }
    const passthrough = PASSTHROUGH[key];
    if (passthrough) {
      try {
        const args = splitArgs(rest.join(" "));
        void runEcho("hive " + [key, ...args].join(" "), [...passthrough, ...args]).catch(reportInternal);
      } catch (error) {
        reportInternal(error);
      }
      return;
    }
    state.chat.push({ role: "error", text: t.unknownCommand(name || "") });
  };
  /** Any handler failure is reported in the chat, never fatal to the TUI. */
  const reportInternal = (error) => {
    try {
      state.chat.push({ role: "error", text: "internal error: " + (error && error.message ? error.message : String(error)) });
      draw();
    } catch {
      // keep the last good frame
    }
  };

  const onKey = (data) => {
    try {
      onKeyEvent(data);
    } catch (error) {
      reportInternal(error);
    }
  };

  const onKeyEvent = (data) => {
    const key = data.toString();
    // A terminal may deliver a whole typed/pasted line (or an arrow plus Enter)
    // in one chunk; split it so keys still do what they say.
    if (key.length > 1) {
      // "[X" is exactly one key; only longer chunks contain a key plus more.
      if (key.startsWith("\u001b[") && key.length > 3) {
        onKey(Buffer.from(key.slice(0, 3)));
        onKey(Buffer.from(key.slice(3)));
        return;
      }
      if (!key.startsWith("\u001b")) {
        for (const ch of key) onKey(Buffer.from(ch));
        return;
      }
    }
    // The task picker owns the keys while it is open.
    if (flags.picker) {
      const picker = flags.picker;
      if (key === "\u001b[A" || key === "\u001b[B") {
        picker.index = nextSelectable(picker.entries, picker.index, key === "\u001b[A" ? -1 : 1);
        draw();
        return;
      }
      if (key === "\r") {
        const entry = picker.entries[picker.index];
        flags.picker = null;
        if (entry && entry.kind === "task") picker.run(entry.task);
        draw();
        return;
      }
      if (key === "\u001b") {
        flags.picker = null;
        draw();
        return;
      }
      return;
    }
    // While the palette is open it owns the arrows, Tab, Enter and Escape.
    if (flags.menu && flags.menu.length > 0) {
      if (key === "\u001b[A" || key === "\u001b[B") {
        const delta = key === "\u001b[A" ? -1 : 1;
        flags.menuIndex = (flags.menuIndex + delta + flags.menu.length) % flags.menu.length;
        draw();
        return;
      }
      if (key === "\r") {
        // Enter runs the highlighted command: no two-step "complete then enter".
        const selected = flags.menu[flags.menuIndex];
        flags.input = createInput();
        flags.menu = null;
        runCommand("/" + selected);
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
    // Escape leaves the task sub-session first, then the full board.
    if (key === "\u001b" && flags.subTask) {
      state.chat.push({ role: "queen", text: t.subLeft ? t.subLeft : "back to the queen" });
      flags.subTask = null;
      draw();
      return;
    }
    if (key === "\u001b" && flags.fullBoard) {
      flags.fullBoard = false;
      draw();
      return;
    }
    // Arrows scroll the conversation when the prompt is empty; PageUp/PageDown
    // always scroll. Typing text keeps the usual history behaviour.
    const page = key === "\u001b[5~" ? -10 : key === "\u001b[6~" ? 10 : 0;
    if (page !== 0) {
      flags.chatScroll = Math.max(0, flags.chatScroll + page);
      draw();
      return;
    }
    if (key === "\u001b[A" || key === "\u001b[B") {
      const empty = (flags.input.text || "") === "";
      if (empty || flags.chatScroll > 0) {
        const delta = key === "\u001b[A" ? 1 : -1;
        flags.chatScroll = Math.max(0, flags.chatScroll + delta);
        draw();
        return;
      }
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

  // Some terminals report more columns than they can show (overlay scrollbars,
  // insets) or draw ambiguous glyphs two cells wide. Both break right-aligned
  // labels, so measure the real terminal with cursor-position reports before
  // the keyboard handler starts consuming input.
  let measuredMaxCols = Infinity;
  const readCursorReport = (timeoutMs = 250) => new Promise((resolve) => {
    let buffer = "";
    const onData = (chunk) => {
      buffer += chunk;
      const report = parseCursorReport(buffer);
      if (report) finish(report);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    const finish = (value) => {
      process.stdin.off("data", onData);
      clearTimeout(timer);
      resolve(value);
    };
    process.stdin.on("data", onData);
  });
  try {
    const probeWidth = Math.max(40, ttyCols || size.cols + rightMargin);
    write("[2J[1;1H" + "X".repeat(probeWidth) + "[6n");
    const widthReport = await readCursorReport();
    write("[2J[1;1H" + "·".repeat(10) + "[6n");
    const dotReport = await readCursorReport();
    if (widthReport && widthReport.col > 0 && widthReport.col < probeWidth) {
      measuredMaxCols = widthReport.col;
      size.cols = clampSize(Math.max(40, widthReport.col - rightMargin), size.cols, 40);
    }
    if (dotReport) {
      configureWidth({ cjk: cjkLocale, ambiguousWide: dotReport.col - 1 >= 15 });
    }
    write("[2J");
  } catch {
    // No DSR support (pipes, some multiplexers): keep the defaults.
  }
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
  // Last line of defence: a stray rejection or exception is a chat message,
  // never an exit and never a half-drawn screen.
  onGlobalError = (error) => reportInternal(error);
  process.on("uncaughtException", onGlobalError);
  process.on("unhandledRejection", onGlobalError);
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
