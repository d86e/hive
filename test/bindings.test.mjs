import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const CLI = path.resolve(import.meta.dirname, "..", "bin", "hive.js");
const TEMPLATES = path.resolve(import.meta.dirname, "..", "templates");

function templateText(...parts) {
  return fs.readFileSync(path.join(TEMPLATES, ...parts), "utf8");
}

/** Temp git repository with the three core tools shimmed out. */
function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hive-bindings-"));
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin, { recursive: true });
  const shim = (name) => {
    const file = path.join(bin, name);
    fs.writeFileSync(file, "#!/bin/sh\nexit 0\n");
    fs.chmodSync(file, 0o755);
    return file;
  };
  const env = {
    ...process.env,
    HIVE_TASKS_BIN: shim("hive-tasks"),
    HIVE_BIN: shim("hive-core"),
    MOC_BIN: shim("moc"),
    HIVE_RUN_BIN: shim("hive-run"),
  };
  spawnSync("git", ["init", "-q", "."], { cwd: dir });
  spawnSync("git", ["config", "user.email", "t@example.com"], { cwd: dir });
  spawnSync("git", ["config", "user.name", "T"], { cwd: dir });
  fs.writeFileSync(path.join(dir, "a.txt"), "a\n");
  spawnSync("git", ["add", "-A"], { cwd: dir });
  spawnSync("git", ["commit", "-qm", "base"], { cwd: dir });
  return { dir, env };
}

function hive(dir, env, args) {
  const result = spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: "utf8", env });
  return { status: result.status, stdout: result.stdout || "", stderr: result.stderr || "" };
}

function read(dir, rel) {
  return fs.readFileSync(path.join(dir, rel), "utf8");
}

function write(dir, rel, text) {
  const target = path.join(dir, rel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
}

function exists(dir, rel) {
  return fs.existsSync(path.join(dir, rel));
}

test("init writes the /queen command and hive-worker bindings for Claude Code and Codex", () => {
  const { dir, env } = fixture();
  try {
    const result = hive(dir, env, ["init"]);
    assert.equal(result.status, 0, result.stderr);

    // Every binding file exists and is the template verbatim.
    const bindings = [
      [".claude/commands/queen.md", "commands/queen.md"],
      [".claude/agents/hive-worker.md", "agents/hive-worker.md"],
      [".codex/prompts/queen.md", "codex/prompts/queen.md"],
      [".codex/agents/hive-worker.toml", "codex/agents/hive-worker.toml"],
    ];
    for (const [rel, source] of bindings) {
      assert.ok(exists(dir, rel), rel + " was not written");
      assert.equal(read(dir, rel), templateText(source), rel + " does not match its template");
    }

    // The slash command adopts the queen role, plans with the hive CLI, never edits source.
    const queen = read(dir, ".claude/commands/queen.md");
    assert.match(queen, /\.hive\/roles\/queen\.md/);
    assert.match(queen, /hive tasks add/);
    assert.match(queen, /never edit source files/i);
    assert.match(queen, /one task per worker/i);
    assert.match(queen, /\/queen off/);

    // The worker agent claims one task, commits, and verifies; --no-verify is forbidden.
    const worker = read(dir, ".claude/agents/hive-worker.md");
    assert.match(worker, /^---\nname: hive-worker\n/);
    assert.match(worker, /^description: .+$/m);
    assert.match(worker, /^tools: Bash, Read, Edit, Write$/m);
    assert.match(worker, /hive tasks claim <id> --agent <name>/);
    assert.match(worker, /git commit -m "task <id>: <what changed>"/);
    assert.match(worker, /hive tasks done <id> --verify/);
    assert.match(worker, /never run .*--no-verify/i);
    assert.match(worker, /model:/, "the optional model line stays available as a comment");

    // Codex gets the same role as a prompt file and the worker as a TOML agent.
    const codexPrompt = read(dir, ".codex/prompts/queen.md");
    assert.match(codexPrompt, /\/prompts:queen/);
    assert.match(codexPrompt, /hive tasks add/);
    const codexAgent = read(dir, ".codex/agents/hive-worker.toml");
    assert.match(codexAgent, /^name = "hive-worker"$/m);
    assert.match(codexAgent, /^description = ".+"$/m);
    assert.match(codexAgent, /^instructions = """/m);
    assert.match(codexAgent, /hive tasks claim <id>/);
    assert.match(codexAgent, /agents\.max_threads/);

    // Every binding carries the portable npx fallback for installs without a global hive.
    for (const [rel, source] of bindings) {
      assert.match(read(dir, rel), /npx -y @d86e\/hive <args>/, rel + " has no npx fallback note");
      assert.match(templateText(source), /npx -y @d86e\/hive <args>/, source + " has no npx fallback note");
    }
    assert.match(templateText("AGENTS.md"), /npx -y @d86e\/hive <args>/, "AGENTS.md has no npx fallback note");

    // .mcp.json starts with the portable npx MCP server, not a global hive binary.
    assert.deepEqual(JSON.parse(read(dir, ".mcp.json")), {
      mcpServers: { hive: { command: "npx", args: ["-y", "@d86e/hive", "mcp"] } },
    });

    // The AGENTS.md hive block teaches the takeover.
    const agents = read(dir, "AGENTS.md");
    assert.match(agents, /<!-- hive:start -->/);
    assert.match(agents, /<!-- hive:end -->/);
    assert.match(agents, /Queen takeover/);
    assert.match(agents, /\/queen off/);

    // One step line per file, with the usual created note.
    for (const rel of [".claude/commands/queen.md", ".claude/agents/hive-worker.md", ".codex/prompts/queen.md", ".codex/agents/hive-worker.toml", ".mcp.json"]) {
      assert.match(result.stdout, new RegExp(rel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + " \\(created\\)"), rel + " has no step line");
    }
    assert.ok(result.stdout.includes("AGENTS.md (synced)"), "AGENTS.md has no synced step line");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a second init keeps the bindings and --force refreshes template-managed ones", () => {
  const { dir, env } = fixture();
  try {
    assert.equal(hive(dir, env, ["init"]).status, 0);
    const before = new Map([
      [".claude/commands/queen.md", read(dir, ".claude/commands/queen.md")],
      [".claude/agents/hive-worker.md", read(dir, ".claude/agents/hive-worker.md")],
      [".codex/prompts/queen.md", read(dir, ".codex/prompts/queen.md")],
      [".codex/agents/hive-worker.toml", read(dir, ".codex/agents/hive-worker.toml")],
      [".mcp.json", read(dir, ".mcp.json")],
    ]);

    const second = hive(dir, env, ["init"]);
    assert.equal(second.status, 0, second.stderr);
    for (const [rel, text] of before) {
      assert.equal(read(dir, rel), text, "a plain init must keep " + rel);
    }
    assert.ok(second.stdout.includes(".claude/commands/queen.md (kept)"));
    assert.ok(second.stdout.includes(".codex/agents/hive-worker.toml (kept)"));
    assert.ok(second.stdout.includes(".mcp.json (kept (hive MCP server present))"));

    // A stale, user-edited binding is also kept without --force, then refreshed with it.
    write(dir, ".claude/commands/queen.md", "# my own command\n");
    write(dir, ".codex/agents/hive-worker.toml", "name = \"mine\"\n");
    assert.equal(hive(dir, env, ["init"]).status, 0);
    assert.equal(read(dir, ".claude/commands/queen.md"), "# my own command\n");
    assert.equal(read(dir, ".codex/agents/hive-worker.toml"), "name = \"mine\"\n");

    const forced = hive(dir, env, ["init", "--force"]);
    assert.equal(forced.status, 0, forced.stderr);
    assert.equal(read(dir, ".claude/commands/queen.md"), templateText("commands", "queen.md"));
    assert.equal(read(dir, ".codex/agents/hive-worker.toml"), templateText("codex", "agents", "hive-worker.toml"));
    assert.ok(forced.stdout.includes("queen.md (rewritten)"));
    assert.ok(forced.stdout.includes("hive-worker.toml (rewritten)"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("--force merges .mcp.json instead of overwriting user configuration", () => {
  const { dir, env } = fixture();
  try {
    write(dir, ".mcp.json", JSON.stringify({
      mcpServers: { other: { command: "npx", args: ["other-server"] } },
      extra: { keep: true },
    }, null, 2) + "\n");

    const first = hive(dir, env, ["init"]);
    assert.equal(first.status, 0, first.stderr);
    assert.ok(first.stdout.includes(".mcp.json (merged (hive MCP server added))"));
    let doc = JSON.parse(read(dir, ".mcp.json"));
    assert.deepEqual(doc.mcpServers.other, { command: "npx", args: ["other-server"] }, "an existing server is preserved");
    assert.deepEqual(doc.mcpServers.hive, { command: "npx", args: ["-y", "@d86e/hive", "mcp"] });
    assert.deepEqual(doc.extra, { keep: true }, "unrelated keys are preserved");

    // A user-customized hive entry survives --force: merge, never overwrite.
    doc.mcpServers.hive = { command: "my-hive", args: ["mcp", "--debug"] };
    fs.writeFileSync(path.join(dir, ".mcp.json"), JSON.stringify(doc, null, 2) + "\n");
    const forced = hive(dir, env, ["init", "--force"]);
    assert.equal(forced.status, 0, forced.stderr);
    assert.ok(forced.stdout.includes(".mcp.json (kept (hive MCP server present))"));
    const after = JSON.parse(read(dir, ".mcp.json"));
    assert.deepEqual(after.mcpServers.hive, { command: "my-hive", args: ["mcp", "--debug"] });
    assert.deepEqual(after.mcpServers.other, { command: "npx", args: ["other-server"] });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("an unreadable .mcp.json is left alone with a note", () => {
  const { dir, env } = fixture();
  try {
    const broken = "{ this is not json\n";
    write(dir, ".mcp.json", broken);
    const result = hive(dir, env, ["init"]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(read(dir, ".mcp.json"), broken, "the unreadable file must not be touched");
    assert.match(result.stdout, /skipped \(unreadable JSON\)/);

    // --force does not overwrite it either.
    const forced = hive(dir, env, ["init", "--force"]);
    assert.equal(forced.status, 0, forced.stderr);
    assert.equal(read(dir, ".mcp.json"), broken);
    assert.match(forced.stdout, /skipped \(unreadable JSON\)/);

    // Valid JSON that is not an object is also preserved with a note.
    write(dir, ".mcp.json", "[1, 2, 3]\n");
    const arrayResult = hive(dir, env, ["init"]);
    assert.equal(arrayResult.status, 0, arrayResult.stderr);
    assert.equal(read(dir, ".mcp.json"), "[1, 2, 3]\n");
    assert.match(arrayResult.stdout, /skipped \(not a JSON object\)/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
