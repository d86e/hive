import { spawn } from "node:child_process";
import { resolveCore } from "./route.js";

/**
 * Headless dispatch loop: one gated round at a time, sleeping between rounds.
 *
 * There is no daemon inside hive: this is a foreground process whose lifetime is
 * owned by the caller (systemd/launchd in service mode, or a terminal). SIGTERM
 * stops after the current round so no worker is orphaned.
 */
export async function superviseRun({
  repo,
  intervalMs = 15000,
  once = false,
  adapter,
  agent = process.env.HIVE_AGENT || "hive-service",
  json = false,
  signal,
  onRound,
} = {}) {
  const binary = resolveCore("run", repo);
  const args = ["supervise", "--once", "--json", "--agent", agent];
  if (adapter) args.push("--adapter", adapter);

  let stopped = false;
  const stop = () => { stopped = true; };
  if (signal) signal.addEventListener("abort", stop, { once: true });

  const sleep = (ms) => new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    timer.unref?.();
    function done() {
      clearTimeout(timer);
      resolve();
    }
  });

  while (!stopped) {
    const round = await runOnce(binary, args, repo);
    if (onRound) onRound(round);
    else if (json) process.stdout.write(JSON.stringify(round) + "\n");
    else {
      const summary = "phase " + (round.phase || "?")
        + " — dispatched " + (round.dispatched ?? 0)
        + " done " + (round.done ?? 0)
        + " failed " + (round.failed ?? 0)
        + (round.reconciled?.length ? " reconciled " + round.reconciled.length : "");
      process.stdout.write(summary + "\n");
    }
    if (once || stopped) break;
    await sleep(intervalMs);
  }
  return 0;
}

function runOnce(binary, args, cwd) {
  return new Promise((resolve) => {
    const child = spawn(binary.command, [...binary.args, ...args], {
      cwd,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk) => { stdout += chunk; });
    child.stderr?.on("data", (chunk) => { stderr += chunk; });
    // A round may fail cards; the binary still prints the summary and exits 1.
    // hive-runner pretty-prints its --json payload, so parse the whole stdout
    // (falling back to the last balanced object) instead of a single line.
    child.on("close", () => {
      const text = stdout.trim();
      if (text === "") return resolve({ error: stderr.trim() || "no round summary" });
      try {
        resolve(JSON.parse(text));
        return;
      } catch {
        // fall through to the substring attempt
      }
      const start = text.lastIndexOf("{");
      if (start >= 0) {
        try {
          resolve(JSON.parse(text.slice(start)));
          return;
        } catch {
          // fall through
        }
      }
      resolve({ error: "unreadable round summary" });
    });
    child.on("error", (error) => resolve({ error: error.message }));
  });
}
