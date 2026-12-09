import { spawn } from "node:child_process";
import { resolveCore } from "../route.js";
import { loadLiveState } from "./live.js";

/** A supervised round may run one agent turn, so allow it two minutes. */
export const DEFAULT_TIMEOUT_MS = 120000;

/**
 * Embedded supervisor loop for the TUI.
 *
 * The TUI is a foreground process: there is no resident daemon, so every tick
 * does one reconcile + gated round in a child process and then reloads the
 * board from the task store. Ticks never run concurrently and never throw; the
 * caller only has to render frames and surface errors.
 *
 * @param {object} options
 * @param {string} options.repo repository top level
 * @param {number} [options.intervalMs] delay between rounds (default 15s)
 * @param {(state: object, round: object) => void} [options.onTick] refreshed frame state + round summary
 * @param {(error: Error) => void} [options.onError] called once per distinct failure message
 * @param {number} [options.timeoutMs] hard limit for one round
 * @returns {{ start: () => void, stop: () => void, tick: () => Promise<void> }}
 */
export function createMonitor({ repo, intervalMs = 15000, onTick, onError, timeoutMs = DEFAULT_TIMEOUT_MS, adapter } = {}) {
  let timer = null;
  let child = null;
  let running = false;
  let stopped = false;
  // Dedupe by message: a broken runner would otherwise repaint the same error
  // frame every interval. A successful round clears it, so a recurrence is news.
  let lastError = "";

  const report = (error) => {
    const message = error && error.message ? error.message : String(error);
    if (message === lastError) return;
    lastError = message;
    try {
      onError?.(new Error(message));
    } catch {
      // An error handler that throws must not kill the monitor.
    }
  };

  async function tick() {
    // One round at a time: a slow round must not stack more agent turns.
    if (running || stopped) return;
    running = true;
    try {
      const binary = resolveCore("run", repo);
      const result = await runRound(binary, repo, timeoutMs, (spawned) => { child = spawned; }, adapter);
      if (stopped) return;
      const round = parseRound(result.stdout);
      if (!round) {
        throw new Error(
          "supervise --once --json did not print a round summary (exit " + (result.code ?? "signal") + ")"
            + (result.stderr ? ": " + tail(result.stderr) : ""),
        );
      }
      const state = loadLiveState(repo);
      if (stopped) return;
      lastError = "";
      try {
        onTick?.(state, round);
      } catch (error) {
        report(error);
      }
    } catch (error) {
      // stop() may kill an in-flight child; that is not a failure worth showing.
      if (!stopped) report(error);
    } finally {
      running = false;
      child = null;
    }
  }

  function start() {
    if (timer) return;
    stopped = false;
    void tick();
    timer = setInterval(() => { void tick(); }, intervalMs);
    // The TUI keeps the process alive through stdin; do not let a forgotten
    // monitor pin a test or a headless caller open.
    timer.unref?.();
  }

  function stop() {
    stopped = true;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (child) {
      const doomed = child;
      child = null;
      try {
        doomed.kill("SIGTERM");
      } catch {
        // already gone
      }
    }
  }

  return { start, stop, tick };
}

function runRound(binary, cwd, timeoutMs, onChild, adapter) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    let stdout = "";
    let stderr = "";
    // supervise refuses to run without an identity; the TUI is the dispatcher here.
  const agent = process.env.HIVE_AGENT || "hive-tui";
  // The detected CLI adapter is the executor when one is installed; without it
  // hive-runner falls back to its own default (dsh).
  const extra = adapter ? ["--adapter", adapter] : [];
  const child = spawn(binary.command, [...binary.args, "supervise", "--once", "--json", "--agent", agent, ...extra], {
      cwd,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    onChild(child);

    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      fn(value);
    };

    timer = setTimeout(() => {
      try {
        child.kill("SIGTERM");
      } catch {
        // already gone
      }
      finish(reject, new Error("supervise --once timed out after " + timeoutMs + "ms"));
    }, timeoutMs);

    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk) => { stdout += chunk; });
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => {
      finish(reject, new Error("cannot run " + binary.command + ": " + error.message));
    });
    // A card result of "failed" makes the runner exit 1 even though the round
    // completed and printed its summary; that case is handled by parseRound.
    child.on("close", (code, signal) => finish(resolve, { code, signal, stdout, stderr }));
  });
}

/** The summary is the JSON document on stdout; tolerate stray log lines around it. */
function parseRound(stdout) {
  const text = String(stdout || "").trim();
  if (!text) return null;
  const candidates = [text, ...text.split("\n").reverse()];
  for (const candidate of candidates) {
    const line = candidate.trim();
    if (!line.startsWith("{")) continue;
    try {
      const parsed = JSON.parse(line);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch {
      // keep looking
    }
  }
  return null;
}

function tail(text, limit = 400) {
  const value = String(text || "").trim();
  return value.length > limit ? "…" + value.slice(-limit) : value;
}
