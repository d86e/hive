import { spawn, spawnSync } from "node:child_process";

/** Run a command with inherited stdio and return its exit code. */
export function runInherit(command, args, { cwd } = {}) {
  const result = spawnSync(command, args, { cwd, stdio: "inherit", env: process.env });
  if (result.error) {
    // A missing binary must explain itself; a bare 1 hid the cause entirely.
    process.stderr.write("hive: cannot run " + command + ": " + result.error.message + "\n");
    return 127;
  }
  return result.status === null ? 1 : result.status;
}

/**
 * Fire and forget: returns without waiting for stdio to close.
 * `missing` ({ pkg, env }) turns a missing binary into a human-readable install
 * hint instead of a bare spawn error.
 */
export function spawnInherit(command, args, { cwd, missing } = {}) {
  const child = spawn(command, args, { cwd, stdio: "inherit", env: process.env });
  return new Promise((resolve) => {
    // A missing binary emits "error", not "close"; without this handler the
    // process crashes with an unhandled event instead of returning 127.
    child.on("error", (error) => {
      const label = missing ? missing.pkg : command;
      process.stderr.write(
        "hive: " + label + " is not installed or not on PATH (" + (error.code || error.message) + ")\n",
      );
      if (missing) {
        process.stderr.write(
          "hive: install it with \"npm i -g " + missing.pkg + "\", or point " + missing.env + " at the binary\n",
        );
      }
      resolve(127);
    });
    child.on("close", (code) => resolve(code === null ? 1 : code));
  });
}

export function capture(command, args, { cwd, input } = {}) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", env: process.env, input });
  return { code: result.status === null ? 1 : result.status, stdout: result.stdout || "", stderr: result.stderr || "" };
}
