import { spawn, spawnSync } from "node:child_process";

/** Run a command with inherited stdio and return its exit code. */
export function runInherit(command, args, { cwd } = {}) {
  const result = spawnSync(command, args, { cwd, stdio: "inherit", env: process.env });
  return result.status === null ? 1 : result.status;
}

/** Fire and forget: returns without waiting for stdio to close. */
export function spawnInherit(command, args, { cwd } = {}) {
  const child = spawn(command, args, { cwd, stdio: "inherit", env: process.env });
  return new Promise((resolve) => {
    // A missing binary emits "error", not "close"; without this handler the
    // process crashes with an unhandled event instead of returning 127.
    child.on("error", () => resolve(127));
    child.on("close", (code) => resolve(code === null ? 1 : code));
  });
}

export function capture(command, args, { cwd } = {}) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", env: process.env });
  return { code: result.status, stdout: result.stdout || "", stderr: result.stderr || "" };
}
