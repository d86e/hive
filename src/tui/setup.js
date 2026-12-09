import { createInterface } from "node:readline/promises";
import { spawn } from "node:child_process";
import {
  ADAPTER_ORDER,
  INSTALL_PACKAGES,
  deepSearchAdapter,
  isExecutable,
  setAdapter,
} from "./adapters.js";

function npmBin() {
  return process.platform === "win32" ? "npm.cmd" : "npm";
}

function guessName(binPath) {
  const lower = String(binPath).toLowerCase();
  return ADAPTER_ORDER.find((name) => lower.includes(name)) || "claude";
}

/**
 * First-run gate: without an executor the queen cannot work, so the TUI asks
 * before it ever enters the full-screen UI. Returns {adapter, path} or null.
 */
export async function setupAdapter({ repo, t, input = process.stdin, output = process.stdout }) {
  const rl = createInterface({ input, output });
  const ask = async (question) => (await rl.question(question)).trim();
  try {
    output.write(t.setupHeader + "\n");
    output.write(t.setupSearch + "\n");
    for (let i = 0; i < ADAPTER_ORDER.length; i += 1) {
      const name = ADAPTER_ORDER[i];
      output.write(t.setupPick(i + 1, name, INSTALL_PACKAGES[name]) + "\n");
    }
    output.write(t.setupPathChoice(ADAPTER_ORDER.length + 1) + "\n");
    output.write(t.setupQuit + "\n");
    for (;;) {
      const answer = await ask(t.setupPrompt(ADAPTER_ORDER.length));
      if (answer === "" || answer.toLowerCase() === "q") return null;
      const choice = Number(answer);
      if (Number.isInteger(choice) && choice >= 1 && choice <= ADAPTER_ORDER.length) {
        const name = ADAPTER_ORDER[choice - 1];
        const pkg = INSTALL_PACKAGES[name];
        output.write(t.setupInstalling(pkg) + "\n");
        const code = await new Promise((resolve) => {
          let child;
          try {
            child = spawn(npmBin(), ["install", "-g", pkg], { stdio: "inherit" });
          } catch (error) {
            resolve(1);
            return;
          }
          child.on("error", () => resolve(1));
          child.on("close", (value) => resolve(value));
        });
        if (code !== 0) {
          output.write(t.setupFailed("npm exited " + code) + "\n");
          continue;
        }
        const found = deepSearchAdapter({ repo });
        if (found) {
          output.write(t.setupInstalled(found.adapter, found.path) + "\n");
          return found;
        }
        output.write(t.setupFailed("npm finished but no executor was found") + "\n");
        continue;
      }
      if (Number.isInteger(choice) && choice === ADAPTER_ORDER.length + 1) {
        const binPath = await ask(t.setupPathPrompt);
        if (isExecutable(binPath)) {
          const name = guessName(binPath);
          setAdapter(repo, name, binPath);
          return { adapter: name, path: binPath, source: "config" };
        }
        output.write(t.setupBadPath(binPath) + "\n");
        continue;
      }
      if (isExecutable(answer)) {
        const name = guessName(answer);
        setAdapter(repo, name, answer);
        return { adapter: name, path: answer, source: "config" };
      }
      output.write(t.setupBadPath(answer) + "\n");
    }
  } finally {
    rl.close();
  }
}
