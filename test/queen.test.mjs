import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  boardDigest,
  buildPrompt,
  buildQueenArgs,
  chatFile,
  createQueen,
  extractAnswer,
  extractSessionId,
} from "../src/tui/queen.js";
import { readChat } from "../src/tui/live.js";

function tempRepo() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "hive-queen-"));
}

/** Write an executable shell adapter and return its path. */
function script(dir, name, body) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, "#!/bin/sh\n" + body + "\n");
  fs.chmodSync(file, 0o755);
  return file;
}

/** Keep the digest away from the real task store unless a test stubs it. */
function stubTasks(bin) {
  const previous = process.env.HIVE_TASKS_BIN;
  process.env.HIVE_TASKS_BIN = bin;
  return () => {
    if (previous === undefined) delete process.env.HIVE_TASKS_BIN;
    else process.env.HIVE_TASKS_BIN = previous;
  };
}

test("send returns the adapter answer and persists user, thinking, queen turns", async () => {
  const dir = tempRepo();
  const restoreTasks = stubTasks(path.join(dir, "no-tasks"));
  const promptFile = path.join(dir, "prompt.txt");
  const previousPromptOut = process.env.PROMPT_OUT;
  process.env.PROMPT_OUT = promptFile;
  try {
    fs.mkdirSync(path.join(dir, ".hive", "roles"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".hive", "roles", "queen.md"), "CONTRACT-BODY-MARKER\nBe decisive.\n");
    const bin = script(dir, "fake-claude", [
      'printf "%s" "$2" > "$PROMPT_OUT"',
      'echo "PONG-FROM-FAKE-QUEEN"',
      'echo "reasoning about the board" >&2',
    ].join("\n"));

    const queen = createQueen({ repo: dir, adapter: "claude", bin });
    const answer = await queen.send("hello queen");

    assert.equal(answer.text, "PONG-FROM-FAKE-QUEEN");
    assert.equal(answer.thinking, "reasoning about the board");

    const file = chatFile(dir);
    assert.ok(fs.existsSync(file), "chat.jsonl was not created");
    const entries = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
    assert.deepEqual(entries.map((entry) => entry.role), ["user", "thinking", "queen"]);
    assert.equal(entries[0].text, "hello queen");
    assert.equal(entries[1].text, "reasoning about the board");
    assert.equal(entries[2].text, "PONG-FROM-FAKE-QUEEN");
    for (const entry of entries) {
      assert.equal(typeof entry.ts, "string");
      assert.ok(!Number.isNaN(Date.parse(entry.ts)), "bad ts: " + entry.ts);
    }
    assert.deepEqual(readChat(dir), entries, "readChat cannot read the persisted conversation");

    const prompt = fs.readFileSync(promptFile, "utf8");
    assert.match(prompt, /hello queen/);
    assert.match(prompt, /CONTRACT-BODY-MARKER/);
  } finally {
    restoreTasks();
    if (previousPromptOut === undefined) delete process.env.PROMPT_OUT;
    else process.env.PROMPT_OUT = previousPromptOut;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the contract is capped at 8000 characters", () => {
  const dir = tempRepo();
  const restoreTasks = stubTasks(path.join(dir, "no-tasks"));
  try {
    fs.mkdirSync(path.join(dir, ".hive", "roles"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".hive", "roles", "queen.md"), "x".repeat(12000));
    const prompt = buildPrompt(dir, "question");
    assert.ok(prompt.length < 9000, "contract was not truncated: " + prompt.length);
    assert.ok(prompt.endsWith("question"));
  } finally {
    restoreTasks();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the board digest accepts an array and an {items} page", () => {
  const dir = tempRepo();
  try {
    const arrayBin = script(dir, "tasks-array",
      "printf '%s' '[{\"id\":\"t1\",\"state\":\"pending\",\"role\":\"coder\",\"title\":\"fix login\"}]'");
    let restore = stubTasks(arrayBin);
    try {
      const digest = boardDigest(dir);
      assert.match(digest, /Hive board: 1 pending/);
      assert.match(digest, /\[pending\] t1 \(coder\) fix login/);
    } finally {
      restore();
    }

    const itemsBin = script(dir, "tasks-items",
      "printf '%s' '{\"items\":[{\"id\":\"t2\",\"state\":\"failed\",\"role\":\"tester\",\"title\":\"retry\"}]}'");
    restore = stubTasks(itemsBin);
    try {
      const digest = boardDigest(dir);
      assert.match(digest, /Hive board: 0 pending, 0 claimed, 1 failed, 0 done\./);
      assert.match(digest, /\[failed\] t2 \(tester\) retry/);
    } finally {
      restore();
    }

    const restoreBad = stubTasks(path.join(dir, "missing-tasks"));
    try {
      assert.equal(boardDigest(dir), "", "a failing task store must produce an empty digest");
    } finally {
      restoreBad();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the adapter PATH carries a hive shim so the queen can act", async () => {
  const dir = tempRepo();
  const restoreTasks = stubTasks(path.join(dir, "no-tasks"));
  try {
    const bin = script(dir, "fake-path", 'printf "%s" "$PATH"');
    const queen = createQueen({ repo: dir, adapter: "claude", bin });
    const { text } = await queen.send("who is on path");
    const shim = text.split(path.delimiter).find((entry) => fs.existsSync(path.join(entry, "hive")));
    assert.ok(shim, "no hive shim on the adapter PATH");
    assert.match(path.basename(shim), /^hive-tui-bin-/);
  } finally {
    restoreTasks();
  }
});

test("adapter argv carries the continuing queen session", () => {
  assert.deepEqual(buildQueenArgs("claude", "P", null), ["-p", "P", "--allowedTools", "Bash(hive:*)", "mcp__hive", "mcp__hive__*", "Read", "Grep", "Glob"]);
  assert.deepEqual(buildQueenArgs("claude", "P", "m"), ["-p", "P", "--allowedTools", "Bash(hive:*)", "mcp__hive", "mcp__hive__*", "Read", "Grep", "Glob", "--model", "m"]);
  assert.deepEqual(buildQueenArgs("claude", "P", null, { id: "S" }), ["-p", "P", "--allowedTools", "Bash(hive:*)", "mcp__hive", "mcp__hive__*", "Read", "Grep", "Glob", "--resume", "S"]);
  assert.deepEqual(buildQueenArgs("claude", "P", null, { newId: "N" }), ["-p", "P", "--allowedTools", "Bash(hive:*)", "mcp__hive", "mcp__hive__*", "Read", "Grep", "Glob", "--session-id", "N", "--output-format", "text"]);
  assert.deepEqual(buildQueenArgs("codex", "P", null), ["exec", "--json", "--dangerously-bypass-approvals-and-sandbox", "P"]);
  assert.deepEqual(buildQueenArgs("codex", "P", "m"), ["exec", "--model", "m", "--json", "--dangerously-bypass-approvals-and-sandbox", "P"]);
  assert.deepEqual(buildQueenArgs("codex", "P", null, { id: "S" }), ["exec", "resume", "S", "--dangerously-bypass-approvals-and-sandbox", "P"]);
  assert.deepEqual(buildQueenArgs("dsh", "P", null), ["headless", "--json", "P"]);
  assert.deepEqual(buildQueenArgs("dsh", "P", null, { id: "S" }), ["headless", "--session-id", "S", "P"]);
  assert.throws(() => buildQueenArgs("nope", "P", null), /unknown adapter/);
});

test("session ids are read from JSON streams and replies from the final event", () => {
  assert.equal(extractSessionId('{"type":"session","sessionId":"session-abc"}'), "session-abc");
  assert.equal(extractSessionId("plain text"), null);
  const dsh = [
    '{"type":"session","sessionId":"session-1"}',
    '{"type":"text","text":"hel"}',
    '{"type":"text","text":"lo"}',
    '{"type":"final","text":"hello"}',
  ].join("\n");
  assert.equal(extractAnswer(dsh, "dsh"), "hello");
  assert.equal(extractSessionId(dsh), "session-1");
  assert.equal(extractAnswer("plain answer", "claude"), "plain answer");
  // codex-style events: nested session id and an agent message object.
  const codex = [
    '{"type":"session_configured","conversation":{"session_id":"c-1"}}',
    '{"type":"item.completed","msg":{"text":"done: 2 files"}}',
  ].join("\n");
  assert.equal(extractSessionId(codex), "c-1");
  assert.equal(extractAnswer(codex, "codex"), "done: 2 files");
});

test("the second turn resumes the session the first turn stored", async () => {
  const dir = tempRepo();
  const restoreTasks = stubTasks(path.join(dir, "no-tasks"));
  const argvFile = path.join(dir, "argv.txt");
  const previous = process.env.ARGV_OUT;
  process.env.ARGV_OUT = argvFile;
  try {
    const bin = script(dir, "fake-session", 'printf "%s\\n" "$@" >> "$ARGV_OUT"\necho "OK"');
    const queen = createQueen({ repo: dir, adapter: "claude", bin });
    const first = await queen.send("remember 7");
    assert.equal(first.text, "OK");
    assert.match(first.sessionId, /^[0-9a-f-]{36}$/);
    const stored = JSON.parse(fs.readFileSync(path.join(dir, ".hive", "queen", "session.json"), "utf8"));
    assert.equal(stored.id, first.sessionId);

    await queen.send("what number?");
    const argv = fs.readFileSync(argvFile, "utf8");
    assert.match(argv, /--session-id/);
    assert.match(argv, new RegExp("--resume\n" + first.sessionId));
  } finally {
    restoreTasks();
    if (previous === undefined) delete process.env.ARGV_OUT;
    else process.env.ARGV_OUT = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a missing binary rejects cleanly and keeps the user turn", async () => {
  const dir = tempRepo();
  const restoreTasks = stubTasks(path.join(dir, "no-tasks"));
  try {
    const queen = createQueen({ repo: dir, adapter: "claude", bin: path.join(dir, "does-not-exist") });
    await assert.rejects(queen.send("are you there?"), /cannot run/);
    const entries = fs.readFileSync(chatFile(dir), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
    assert.deepEqual(entries.map((entry) => entry.role), ["user"]);
    assert.equal(entries[0].text, "are you there?");
  } finally {
    restoreTasks();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("timeoutMs kills a sleeping adapter", async () => {
  const dir = tempRepo();
  const restoreTasks = stubTasks(path.join(dir, "no-tasks"));
  try {
    const bin = script(dir, "sleepy", "exec sleep 5");
    const queen = createQueen({ repo: dir, adapter: "dsh", bin, timeoutMs: 200 });
    const started = Date.now();
    await assert.rejects(queen.send("hi"), /timed out after 200ms/);
    assert.ok(Date.now() - started < 3000, "the timeout did not cut the adapter short");
  } finally {
    restoreTasks();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("codex JSON streams are unwrapped to the agent message, never shown raw", () => {
  const stream = [
    '{"type":"thread.started","thread_id":"01a25a2a-ea05-7ec1-a901-58840216d103"}',
    '{"type":"item.completed","item":{"id":"item_0","type":"error","message":"Codex is ignoring 1 unrecognized configuration setting."}}',
    '{"type":"item.completed","item":{"id":"item_1","type":"error","message":"preferred_auth_method is ignored."}}',
    '{"type":"turn.started"}',
    '{"type":"item.completed","item":{"id":"item_2","type":"agent_message","text":"我是这个仓库的 Hive queen。"}}',
    '{"type":"turn.completed","usage":{"input_tokens":16993,"output_tokens":169}}',
  ].join("\n");
  assert.equal(extractSessionId(stream), "01a25a2a-ea05-7ec1-a901-58840216d103");
  const answer = extractAnswer(stream, "codex");
  assert.equal(answer, "我是这个仓库的 Hive queen。");
  assert.ok(!answer.includes('"type"'), "raw protocol JSON must never reach the chat");
  // An error-only stream degrades to one readable line instead of raw JSON.
  const errorsOnly = '{"type":"item.completed","item":{"type":"error","message":"boom"}}\n{"type":"turn.completed"}';
  assert.match(extractAnswer(errorsOnly, "codex"), /executor error: boom/);
});
