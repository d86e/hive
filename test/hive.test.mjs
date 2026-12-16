import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { COMMAND } from "../src/hooks.js";
import { isInitialized } from "../src/init.js";

const CLI = path.resolve(import.meta.dirname, "..", "bin", "hive.js");
const SOURCE_ROUTE = path.resolve(import.meta.dirname, "..", "src", "route.js");
const CORE_ENV = ["HIVE_TASKS_BIN", "HIVE_BIN", "HIVE_RUN_BIN", "MOC_BIN", "HIVE_PANEL_BIN"];
const TEMPLATES = path.resolve(import.meta.dirname, "..", "templates");

function templateFile(...parts) {
  return fs.readFileSync(path.join(TEMPLATES, ...parts), "utf8");
}

function roleTemplateText(name) {
  return templateFile("roles", name + ".md");
}

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hive-cli-"));
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin, { recursive: true });

  const log = path.join(dir, "calls.log");
  const shim = (name) => {
    const file = path.join(bin, name);
    fs.writeFileSync(file, "#!/bin/sh\necho \"" + name + " $*\" >> " + JSON.stringify(log) + "\nexit 0\n");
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

  return { dir, env, log };
}

function hive(dir, env, args) {
  const result = spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: "utf8", env });
  return { status: result.status, stdout: result.stdout || "", stderr: result.stderr || "" };
}

test("init chains the three tools and writes role files", () => {
  const { dir, env, log } = fixture();
  const result = hive(dir, env, ["init"]);
  assert.equal(result.status, 0, result.stderr);

  const calls = fs.readFileSync(log, "utf8").trim().split("\n");
  assert.equal(calls.length, 3);
  // merge-on-commit goes last so its hook chains the consensus hook instead of
  // being overwritten by it.
  assert.match(calls[0], /^hive-core init/);
  assert.match(calls[1], /^hive-tasks init/);
  assert.match(calls[2], /^moc init/);

  assert.ok(fs.existsSync(path.join(dir, ".hive", "roles.yaml")));
  const rolesYaml = fs.readFileSync(path.join(dir, ".hive", "roles.yaml"), "utf8");
  for (const role of ["queen", "planner", "coder", "tester", "worker"]) {
    assert.ok(fs.existsSync(path.join(dir, ".hive", "roles", role + ".md")), role);
    assert.match(rolesYaml, new RegExp("^" + role + ":$", "m"), "roles.yaml lists " + role);
  }
  const worker = fs.readFileSync(path.join(dir, ".hive", "roles", "worker.md"), "utf8");
  assert.match(worker, /^# Worker$/m);
  assert.match(worker, /generic executor/);
  // Token discipline: one task per worker, locate-before-read, terse output, top-3 lessons,
  // incremental announcements, stable prefix, model/thinking by complexity, compact first.
  assert.match(worker, /## Token discipline/);
  assert.match(worker, /One task per worker; done = stop/);
  assert.match(worker, /Locate before read/);
  assert.match(worker, /top-3/);
  assert.match(worker, /prompt prefix stable/);
  assert.match(worker, /compact/i);
  // The coordinator contract is actually written, with the Chinese reference
  // translation and the DSH skill beside it.
  const queen = fs.readFileSync(path.join(dir, ".hive", "roles", "queen.md"), "utf8");
  assert.match(queen, /Responsibility matrix/);
  assert.match(queen, /gate:group/);
  assert.match(queen, /hive_intervene/);
  assert.match(queen, /Goal evolution and task lifecycle/);
  assert.match(queen, /decide autonomously/);
  assert.match(queen, /task_edit/);
  assert.match(queen, /supersede/);
  // Regression guard for the production bug: the queen must never implement.
  assert.match(queen, /Never implement — create tasks/);
  assert.match(queen, /subagent_fork/);
  assert.match(queen, /subagent_claude_code/);
  assert.match(queen, /Self-check before every tool call/);
  assert.match(queen, /Response to a goal/);
  assert.match(queen, /production incident/);
  // Conversation-intent protocol: six intents, discussion never creates tasks,
  // no per-turn narration of the classification.
  assert.match(queen, /Read the intent first/);
  assert.match(queen, /Chitchat/);
  assert.match(queen, /Progress question/);
  assert.match(queen, /Direction\/approach discussion/);
  assert.match(queen, /Explicit execution request/);
  assert.match(queen, /Uncertain classification → discussion/);
  assert.match(queen, /The classification is silent/);
  // Tool boundary: no write/edit/apply_patch/bash, read-only reads, hive_* state,
  // and claim is a worker action.
  assert.match(queen, /file-modifying\/command-executing tool/);
  assert.match(queen, /`write`/);
  assert.match(queen, /`apply_patch`/);
  assert.match(queen, /`bash`/);
  assert.match(queen, /`claim` is a worker action/);
  assert.match(queen, /Never claim\/done\/fail\/force-delete a task/);
  // Continuous progress on every checkpoint: assess, split the next batch,
  // triage failures first, review + gates when attained, never wait silently.
  assert.match(queen, /Advance on every checkpoint/);
  // Product-level proactivity: checkpoint health, done = usable/consistent, per-task and 5-task review.
  assert.match(queen, /Product & architecture health/);
  assert.match(queen, /An empty queue is\s+not "nothing to do"/);
  assert.match(queen, /Done means the product is usable and\s+consistent/);
  assert.match(queen, /real usability/);
  assert.match(queen, /Every ~5 done tasks/);
  assert.match(queen, /Never pass a task because "tests are green"/);
  assert.match(queen, /never wait silently/i);
  assert.match(queen, /Goal attainment/);
  assert.match(queen, /no repeats of\s+done tasks/);
  assert.match(queen, /ask the\s+human to confirm the release/);
  // Repository scope: only the session's own repository; foreign digests are ignored.
  assert.match(queen, /Repository scope/);
  // Token discipline in the queen contract.
  assert.match(queen, /## Token discipline/);
  assert.match(queen, /One task per worker; done = stop/);
  assert.match(queen, /Locate before read/);
  assert.match(queen, /top-3/);
  assert.match(queen, /Stable prompt prefix/);
  assert.match(queen, /Model\/effort by complexity/);
  assert.match(queen, /Compact at the threshold/);
  // Task reasoning effort: effort none|low|medium|high + optional model, unset = default.
  assert.match(queen, /set task `effort` — `low` for ordinary implementation/);
  assert.match(queen, /`none`\/`off` for mechanical work/);
  assert.match(queen, /`medium` only when the\s+provider supports/);
  assert.match(queen, /`high` for complex non-architecture/);
  assert.match(queen, /`max` for architecture design/);
  assert.match(queen, /hive_set_model\(provider, model, reasoningEffort\)/);
  assert.match(queen, /takes effect next step/);
  assert.match(queen, /only yourself, never a worker/);
  assert.match(queen, /tool\s+unavailable → report honestly/);
  assert.match(queen, /[Oo]ptional\s+`model`/);
  assert.match(queen, /Unset = `low`,\s+never `high`/);
  assert.match(queen, /another repository/);
  assert.match(queen, /Never operate on another repository/);
  // Task naming: result-only title, <=40 chars, verb/deliverable first, no
  // repository/stage/number prefix (the id carries the number).
  assert.match(queen, /Title = the result only/);
  assert.match(queen, /≤40 characters/);
  assert.match(queen, /verb or a deliverable/);
  assert.match(queen, /the id carries the\s+number/);
  // Roles must already exist in .hive/roles.yaml; an invented role silently
  // falls back to defaults and drops the user's limits/contract/adapter.
  assert.match(queen, /The role must exist in `\.hive\/roles\.yaml`/);
  assert.match(queen, /hive_roles action=list/);
  assert.match(queen, /hive_roles action=add name=<role>/);
  assert.match(queen, /Never invent an undefined role such as `helper`/);
  // Never hand work back to the human; ops go through hive_ops; long-running
  // services are service tasks started and supervised by the supervisor.
  assert.match(queen, /Never delegate work back to the human/);
  // Paused = full stop: no autonomous task/patrol/ops work, only answers to the human.
  assert.match(queen, /When paused, do nothing on your own/);
  assert.match(queen, /no patrol\/triage\/supervision, no `hive_ops`, no rounds/);
  assert.match(queen, /no fix\/review\/cleanup exception/);
  // Concurrency: human sets the cap; runtime defaults to the cap, lowered only for real pressure.
  assert.match(queen, /Concurrency: human cap, runtime defaults to it/);
  assert.match(queen, /runtime = cap is the norm/);
  assert.match(queen, /Lower the runtime only\s+for a real/);
  assert.match(queen, /return to the cap/);
  assert.match(queen, /[Ss]peed up dispatch/);
  assert.match(queen, /`hive_ops`/);
  assert.match(queen, /Long-running services/);
  assert.match(queen, /capability is reported as a gap/);
  // Services are service tasks backed by the supervisor (dsh-hive-runner 1.0.17);
  // neither the human nor the queen starts them.
  assert.match(queen, /Long-running services are `service` tasks/);
  assert.match(queen, /\.hive\/services\.yaml/);
  assert.match(queen, /Restart service <name>/);
  assert.match(queen, /service:<name>/);
  assert.match(queen, /service_down/);
  assert.match(queen, /service_started/);
  assert.match(queen, /hive_ops action=services/);
  assert.match(queen, /setsid/);
  const queenZh = fs.readFileSync(path.join(dir, ".hive", "roles", "queen.zh-CN.md"), "utf8");
  assert.match(queenZh, /目标演进与任务生命周期/);
  assert.match(queenZh, /自主决定/);
  assert.match(queenZh, /绝不自己实现/);
  assert.match(queenZh, /subagent_fork/);
  assert.match(queenZh, /每轮先判断对话意图/);
  assert.match(queenZh, /意图判断本身不需要宣告/);
  assert.match(queenZh, /工具边界（生产红线）/);
  assert.match(queenZh, /`write`/);
  assert.match(queenZh, /`claim` 是 worker 的动作/);
  assert.match(queenZh, /绝不 claim 任务/);
  assert.match(queenZh, /持续推进：每个 checkpoint/);
  assert.match(queenZh, /产品与架构健康度/);
  assert.match(queenZh, /产品可用且一致/);
  assert.match(queenZh, /每完成约 5 个任务/);
  assert.match(queenZh, /绝不因为/);
  assert.match(queenZh, /目标达成度/);
  assert.match(queenZh, /绝不静默等待/);
  assert.match(queenZh, /仓库范围/);
  assert.match(queenZh, /绝不操作别的仓库/);
  // Token 纪律（中文契约）
  assert.match(queenZh, /Token 纪律/);
  assert.match(queenZh, /一任务一 worker/);
  assert.match(queenZh, /先定位再读/);
  assert.match(queenZh, /top-3/);
  assert.match(queenZh, /提示前缀稳定/);
  assert.match(queenZh, /到阈值先压缩/);
  // 任务推理强度（effort + 可选 model）
  assert.match(queenZh, /模型与 effort 按复杂度选/);
  assert.match(queenZh, /建\/拆任务时设置 `effort`/);
  assert.match(queenZh, /普通实现 `low`/);
  assert.match(queenZh, /非架构实现用 `high`/);
  assert.match(queenZh, /架构设计\/仲裁\/疑难用 `max`/);
  assert.match(queenZh, /女王自身推理也匹配/);
  assert.match(queenZh, /hive_set_model/);
  assert.match(queenZh, /只能改自己、不能改 worker/);
  assert.match(queenZh, /工具不可用就如实报告/);
  assert.match(queenZh, /绝不默认 high/);
  assert.match(queenZh, /标题只写结果本身/);
  assert.match(queenZh, /≤40 字符/);
  assert.match(queenZh, /编号由 id 承载/);
  assert.match(queenZh, /role 必须是/);
  assert.match(queenZh, /hive_roles action=add/);
  assert.match(queenZh, /`helper`/);
  assert.match(queenZh, /绝不把工作推回给人类/);
  assert.match(queenZh, /暂停 = 全面停止/);
  assert.match(queenZh, /暂停时不得自主做任何事/);
  assert.match(queenZh, /没有 fix/);
  assert.match(queenZh, /并发：人类设上限 cap/);
  assert.match(queenZh, /runtime = cap 是常态/);
  assert.match(queenZh, /临时调低 runtime/);
  assert.match(queenZh, /立即回到 cap/);
  assert.match(queenZh, /加快派发/);
  assert.match(queenZh, /`hive_ops`/);
  assert.match(queenZh, /长驻服务/);
  assert.match(queenZh, /由 `service` 任务启动/);
  assert.match(queenZh, /\.hive\/services\.yaml/);
  assert.match(queenZh, /setsid/);
  assert.match(queenZh, /Restart service/);
  assert.match(queenZh, /service_down/);
  assert.match(queenZh, /service_started/);
  assert.match(queenZh, /hive_ops action=services/);
  const skill = fs.readFileSync(path.join(dir, ".dsh", "skills", "hive-queen", "SKILL.md"), "utf8");
  assert.match(skill, /^---\nname: hive-queen\ndescription: /);
  assert.match(skill, /docs\/adr\/README\.md/);
  assert.match(skill, /Goal evolution, autonomy and task lifecycle/);
  assert.match(skill, /hive_tasks action=split/);
  assert.match(skill, /never implement/i);
  assert.match(skill, /subagent_claude_code/);
  assert.match(skill, /Standard sequence for a goal/);
  assert.match(skill, /Read the intent first/);
  assert.match(skill, /Uncertain classification = discussion/);
  // Token discipline in the skill.
  assert.match(skill, /## Token discipline/);
  assert.match(skill, /One task per worker; done = stop/);
  assert.match(skill, /Locate before read/);
  assert.match(skill, /top-3/);
  assert.match(skill, /提示前缀稳定/);
  assert.match(skill, /Compact before the limit/);
  // Task reasoning effort in the skill.
  assert.match(skill, /when creating or splitting tasks set `effort`/);
  assert.match(skill, /`high`\s+for more complex/);
  assert.match(skill, /`max` for architecture design/);
  assert.match(skill, /never pretend/);
  assert.match(skill, /hive_set_model/);
  assert.match(skill, /only yourself, never a worker/);
  assert.match(skill, /optional\s+`model`/);
  assert.match(skill, /Unset = `low`, never/);
  assert.match(skill, /Tool boundary \(production-critical\)/);
  assert.match(skill, /`write`/);
  assert.match(skill, /`claim` belongs to workers/);
  assert.match(skill, /Advance on every checkpoint/);
  assert.match(skill, /Product & architecture health/);
  assert.match(skill, /Acceptance is not done/);
  assert.match(skill, /Every ~5 done tasks/);
  assert.match(skill, /Never pass a task because/);
  assert.match(skill, /An empty queue is not the end/);
  assert.match(skill, /ask the human to confirm the release/);
  assert.match(skill, /Repository scope/);
  assert.match(skill, /foreign repository/);
  assert.match(skill, /Title = the result only/);
  assert.match(skill, /at most 40 characters/);
  assert.match(skill, /Role must exist in `\.hive\/roles\.yaml`/);
  assert.match(skill, /hive_roles action=add/);
  assert.match(skill, /undefined role such\s+as `helper`/);
  assert.match(skill, /Never hand work back to the human/);
  assert.match(skill, /While paused, do nothing on your own/);
  assert.match(skill, /If the repository is paused/);
  assert.match(skill, /Concurrency: the human sets the cap; runtime defaults to the cap/);
  assert.match(skill, /runtime = cap is the normal/);
  assert.match(skill, /Lower the runtime only for a real/);
  assert.match(skill, /speed up dispatch/);
  assert.match(skill, /`hive_ops`/);
  assert.match(skill, /Long-running services/);
  assert.match(skill, /\.hive\/services\.yaml/);
  assert.match(skill, /Restart service web/);
  assert.match(skill, /service_down/);
  assert.match(skill, /hive_ops/);
  assert.match(skill, /setsid/);
  // Terminology: user-facing text says "task", never "卡"/"card" (tool args such
  // as `card=`/`cards=` are code identifiers and excluded). The enforced vocabulary
  // rule must quote the words it bans, so its section is exempt from the scan.
  const withoutVocabulary = (text) => text
    .replace(/## Vocabulary \(hard rule\)[\s\S]*?(?=\n## )/, "")
    .replace(/## 术语（硬规则）[\s\S]*?(?=\n## )/, "");
  assert.doesNotMatch(withoutVocabulary(queen), /\bcard(?:s)?\b(?!\s*=)/i);
  assert.doesNotMatch(withoutVocabulary(skill), /\bcard(?:s)?\b(?!\s*=)/i);
  assert.doesNotMatch(withoutVocabulary(queenZh), /卡/);
  assert.doesNotMatch(withoutVocabulary(skill), /卡/);
});

test("init --force rewrites built-in contracts and keeps custom role files", () => {
  const { dir, env } = fixture();
  hive(dir, env, ["init"]);
  const rolesDir = path.join(dir, ".hive", "roles");
  const queen = path.join(rolesDir, "queen.md");
  const coder = path.join(rolesDir, "coder.md");
  const worker = path.join(rolesDir, "worker.md");
  const queenZh = path.join(rolesDir, "queen.zh-CN.md");
  const custom = path.join(rolesDir, "architect.md");
  const skill = path.join(dir, ".dsh", "skills", "hive-queen", "SKILL.md");
  fs.writeFileSync(queen, "# stale queen contract 卡\n");
  fs.writeFileSync(coder, "# my coder contract\n");
  fs.writeFileSync(worker, "# my worker contract\n");
  fs.writeFileSync(queenZh, "# stale zh 卡\n");
  fs.writeFileSync(custom, "# my architect contract\n");
  fs.writeFileSync(skill, "# my skill\n");

  hive(dir, env, ["init"]);
  assert.equal(fs.readFileSync(queen, "utf8"), "# stale queen contract 卡\n", "a plain init keeps an existing contract");
  assert.equal(fs.readFileSync(coder, "utf8"), "# my coder contract\n");
  assert.equal(fs.readFileSync(skill, "utf8"), "# my skill\n", "the skill is kept unless --force");

  const forced = hive(dir, env, ["init", "--force"]);
  assert.equal(forced.status, 0, forced.stderr);
  assert.equal(fs.readFileSync(queen, "utf8"), roleTemplateText("queen"), "the built-in queen contract is refreshed");
  assert.equal(fs.readFileSync(coder, "utf8"), roleTemplateText("coder"), "the built-in coder contract is refreshed");
  assert.equal(fs.readFileSync(worker, "utf8"), roleTemplateText("worker"), "the built-in worker contract is refreshed");
  assert.equal(fs.readFileSync(queenZh, "utf8"), templateFile("roles", "queen.zh-CN.md"), "the reference translation is refreshed");
  assert.equal(fs.readFileSync(custom, "utf8"), "# my architect contract\n", "custom role contracts are never rewritten");
  assert.match(fs.readFileSync(skill, "utf8"), /^---\nname: hive-queen/, "the skill is rewritten with --force");
  assert.match(forced.stdout, /queen\.md \(rewritten\)/);
});

test("init --force keeps roles.yaml custom entries while appending built-ins", () => {
  const { dir, env } = fixture();
  hive(dir, env, ["init"]);
  const roles = path.join(dir, ".hive", "roles.yaml");
  const worker = path.join(dir, ".hive", "roles", "worker.md");
  const mine = "# mine\ncoder:\n  model: custom-model\n  prompt: .hive/roles/coder.md\n";
  fs.writeFileSync(roles, mine);
  fs.unlinkSync(worker);

  hive(dir, env, ["init"]);
  assert.equal(fs.readFileSync(roles, "utf8"), mine, "a plain init leaves an existing roles.yaml alone");
  fs.unlinkSync(worker);

  const forced = hive(dir, env, ["init", "--force"]);
  assert.equal(forced.status, 0, forced.stderr);
  const text = fs.readFileSync(roles, "utf8");
  assert.match(text, /^# mine$/m);
  assert.match(text, /^  model: custom-model$/m);
  for (const role of ["queen", "planner", "coder", "tester", "worker"]) {
    assert.match(text, new RegExp("^" + role + ":$", "m"), role);
  }
  assert.match(forced.stdout, /added queen, planner, tester, worker/);
  assert.equal(fs.readFileSync(worker, "utf8"), roleTemplateText("worker"), "the missing contract is created from the template");
});

test("init enables git rerere once and leaves other config alone", () => {
  const { dir, env } = fixture();
  const config = (...args) => spawnSync("git", ["config", "--local", ...args], { cwd: dir, encoding: "utf8" });
  config("hive.keepme", "do-not-touch");
  const before = config("--list").stdout.trim().split("\n");

  assert.equal(hive(dir, env, ["init"]).status, 0);
  assert.equal(config("--get", "rerere.enabled").stdout.trim(), "true");
  assert.notEqual(config("--get", "rerere.autoupdate").status, 0, "autoupdate is never set");

  assert.equal(hive(dir, env, ["init"]).status, 0);
  assert.equal(hive(dir, env, ["init", "--force"]).status, 0);
  assert.equal(config("--get", "rerere.enabled").stdout.trim(), "true");

  const after = config("--list").stdout.trim().split("\n");
  for (const line of before) assert.ok(after.includes(line), "preserved " + line);
  assert.deepEqual(after.filter((line) => !before.includes(line)), ["rerere.enabled=true"]);
  assert.equal(config("--get", "hive.keepme").stdout.trim(), "do-not-touch");
});

test("init initialises a plain folder by running git init first", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hive-nogit-"));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), "hive-nogit-bin-"));
  const env = { ...process.env };
  for (const [name, variable] of [
    ["hive-tasks", "HIVE_TASKS_BIN"],
    ["hive-core", "HIVE_BIN"],
    ["moc", "MOC_BIN"],
    ["hive-run", "HIVE_RUN_BIN"],
  ]) {
    const file = path.join(bin, name);
    fs.writeFileSync(file, "#!/bin/sh\nexit 0\n");
    fs.chmodSync(file, 0o755);
    env[variable] = file;
  }

  const result = hive(dir, env, ["init"]);
  assert.equal(result.status, 0);
  assert.match(result.stderr, /not a Git repository here/);
  assert.ok(fs.existsSync(path.join(dir, ".git")), "git init ran");
  assert.ok(fs.existsSync(path.join(dir, ".hive")), "hive init ran after it");
});

test("doctor reports the rerere state", () => {
  const { dir, env } = fixture();
  const before = hive(dir, env, ["doctor"]);
  assert.match(before.stdout, /warn\s+git rerere\s+disabled \(run hive init\)/);
  assert.equal(hive(dir, env, ["init"]).status, 0);
  const after = hive(dir, env, ["doctor"]);
  assert.match(after.stdout, /ok\s+git rerere\s+enabled/);
});

test("subcommands route to the right core binary", () => {
  const { dir, env, log } = fixture();
  hive(dir, env, ["tasks", "add", "--title", "x"]);
  hive(dir, env, ["board"]);
  hive(dir, env, ["plan", "--goal", "g"]);
  hive(dir, env, ["commit", "-m", "m"]);
  hive(dir, env, ["stats", "--json"]);
  hive(dir, env, ["gc", "--archive", "--before", "2026-01-01T00:00:00Z", "--keep-events-mb", "20"]);
  hive(dir, env, ["gc", "--list"]);
  hive(dir, env, ["lesson", "record", "--scope", "src/a.ts", "--status", "confirmed", "text"]);
  hive(dir, env, ["lesson", "stale", "--scope", "src/a.ts"]);

  const calls = fs.readFileSync(log, "utf8").trim().split("\n");
  assert.equal(calls[0], "hive-tasks add --title x");
  assert.equal(calls[1], "hive-core board");
  assert.equal(calls[2], "hive-run plan --goal g");
  assert.equal(calls[3], "moc commit -m m");
  assert.equal(calls[4], "hive-tasks stats --json");
  assert.equal(calls[5], "hive-tasks gc --archive --before 2026-01-01T00:00:00Z --keep-events-mb 20");
  assert.equal(calls[6], "hive-tasks gc --list");
  assert.equal(calls[7], "hive-core lesson record --scope src/a.ts --status confirmed text");
  assert.equal(calls[8], "hive-core lesson stale --scope src/a.ts");
});

test("a missing core binary gets a human error instead of a raw spawn failure", () => {
  const { dir, env } = fixture();
  const broken = { ...env, HIVE_TASKS_BIN: path.join(dir, "missing", "hive-tasks") };
  const result = hive(dir, broken, ["tasks", "list"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /cannot run tasks: missing hive-tasks/);
  assert.match(result.stderr, /HIVE_TASKS_BIN/);
});

test("hive --adapter <name> opens the TUI instead of failing as an unknown command", () => {
  const { dir, env } = fixture();
  const result = hive(dir, env, ["--adapter", "codex", "--demo", "--once"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Tasks|看板|no tasks yet|还没有任务/);
});

test("isInitialized marks a repository only after init", () => {
  const { dir, env } = fixture();
  assert.equal(isInitialized(dir), false);
  const result = hive(dir, env, ["init"]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(isInitialized(dir), true);
});

test("help lists the gc and lesson routes", () => {
  const { dir, env } = fixture();
  const result = hive(dir, env, ["--help"]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /hive gc --archive/);
  assert.match(result.stdout, /keep-events-mb/);
  assert.match(result.stdout, /hive lesson <add\|list\|record\|stale>/);
});

test("doctor reports the wiring", () => {
  const { dir, env } = fixture();
  hive(dir, env, ["init"]);
  const result = hive(dir, env, ["doctor"]);
  assert.match(result.stdout, /git repository/);
  assert.match(result.stdout, /roles\.yaml/);
});

test("an unknown command exits 2", () => {
  const { dir, env } = fixture();
  assert.equal(hive(dir, env, ["wibble"]).status, 2);
});
test("init installs a hive guard PreToolUse hook, once", () => {
  const { dir, env } = fixture();
  hive(dir, env, ["init"]);
  const file = path.join(dir, ".claude", "settings.json");
  const first = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(first.hooks.PreToolUse.length, 1);
  assert.equal(first.hooks.PreToolUse[0].matcher, "Write|Edit|MultiEdit");
  assert.equal(first.hooks.PreToolUse[0].hooks[0].command, COMMAND);

  hive(dir, env, ["init"]);
  const second = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(second.hooks.PreToolUse.length, 1);
});

test("the guard hook merges into settings an owner already wrote", () => {
  const { dir, env } = fixture();
  fs.mkdirSync(path.join(dir, ".claude"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".claude", "settings.json"), JSON.stringify({
    permissions: { allow: ["Bash(git status)"] },
    hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "echo bash" }] }] },
  }, null, 2) + "\n");

  hive(dir, env, ["init"]);
  const settings = JSON.parse(fs.readFileSync(path.join(dir, ".claude", "settings.json"), "utf8"));
  assert.deepEqual(settings.permissions.allow, ["Bash(git status)"]);
  assert.equal(settings.hooks.PreToolUse.length, 2);
  assert.equal(settings.hooks.PreToolUse[0].matcher, "Bash");
  assert.equal(settings.hooks.PreToolUse[1].matcher, "Write|Edit|MultiEdit");
});

test("doctor reports the guard hook, and warns without it", () => {
  const { dir, env } = fixture();
  const before = hive(dir, env, ["doctor"]);
  assert.match(before.stdout, /warn guard hook/);
  hive(dir, env, ["init"]);
  const after = hive(dir, env, ["doctor"]);
  assert.match(after.stdout, /ok   guard hook/);
});

// ---------------------------------------------------------------------------
// Binary resolution: env -> repository node_modules -> this package's own
// installed dependencies -> PATH. The last two exist so `npx @d86e/hive init`
// works without a global install, and so a stale global command never shadows
// the versions the umbrella was installed with.
// ---------------------------------------------------------------------------

/** Build a fake install of this package, with dependencies in either layout. */
function fakeInstall({ nested = [], hoisted = [] } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hive-install-"));
  const packageRoot = path.join(tmp, "node_modules", "@d86e", "hive");
  fs.mkdirSync(path.join(packageRoot, "src"), { recursive: true });
  fs.copyFileSync(SOURCE_ROUTE, path.join(packageRoot, "src", "route.js"));
  fs.writeFileSync(path.join(packageRoot, "package.json"), JSON.stringify({ name: "@d86e/hive", type: "module" }) + "\n");

  const stub = (base, [pkg, bin]) => {
    const file = path.join(base, pkg, bin);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "// stub\n");
    return file;
  };
  let nestedBin = null;
  for (const entry of nested) nestedBin = stub(path.join(packageRoot, "node_modules"), entry);
  let hoistedBin = null;
  for (const entry of hoisted) hoistedBin = stub(path.join(tmp, "node_modules"), entry);

  const route = import(pathToFileURL(path.join(packageRoot, "src", "route.js")).href);
  return { tmp, nestedBin, hoistedBin, route };
}

function scrubCoreEnv() {
  for (const key of CORE_ENV) delete process.env[key];
  return () => {
    for (const key of CORE_ENV) delete process.env[key];
  };
}

test("resolveCore finds a dependency hoisted next to the umbrella (npx cache layout)", async () => {
  const restore = scrubCoreEnv();
  try {
    const install = fakeInstall({ hoisted: [["hive-tasks", path.join("bin", "hive-tasks.js")]] });
    const route = await install.route;
    const result = route.resolveCore("tasks", fs.mkdtempSync(path.join(os.tmpdir(), "hive-empty-")));
    assert.equal(result.command, process.execPath);
    assert.equal(fs.realpathSync(result.args[0]), fs.realpathSync(install.hoistedBin), "the installed dependency must be used, not PATH");
  } finally {
    restore();
  }
});

test("resolveCore finds a dependency nested in the umbrella's node_modules", async () => {
  const restore = scrubCoreEnv();
  try {
    const install = fakeInstall({ nested: [["hive-tasks", path.join("bin", "hive-tasks.js")]] });
    const route = await install.route;
    const result = route.resolveCore("tasks", fs.mkdtempSync(path.join(os.tmpdir(), "hive-empty-")));
    assert.equal(fs.realpathSync(result.args[0]), fs.realpathSync(install.nestedBin));
  } finally {
    restore();
  }
});

test("the repository's node_modules beats the umbrella's own dependencies", async () => {
  const restore = scrubCoreEnv();
  try {
    const install = fakeInstall({ hoisted: [["hive-tasks", path.join("bin", "hive-tasks.js")]] });
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), "hive-repo-"));
    const repoBin = path.join(repo, "node_modules", "hive-tasks", "bin", "hive-tasks.js");
    fs.mkdirSync(path.dirname(repoBin), { recursive: true });
    fs.writeFileSync(repoBin, "// repo install\n");
    const result = (await install.route).resolveCore("tasks", repo);
    assert.equal(fs.realpathSync(result.args[0]), fs.realpathSync(repoBin));
  } finally {
    restore();
  }
});

test("the env override wins over every node_modules candidate", async () => {
  const restore = scrubCoreEnv();
  try {
    const install = fakeInstall({ hoisted: [["hive-tasks", path.join("bin", "hive-tasks.js")]] });
    process.env.HIVE_TASKS_BIN = "/custom/hive-tasks";
    const result = (await install.route).resolveCore("tasks", fs.mkdtempSync(path.join(os.tmpdir(), "hive-empty-")));
    assert.deepEqual(result, { command: "/custom/hive-tasks", args: [] });
  } finally {
    restore();
  }
});

test("without an install resolveCore falls back to PATH command names, never to the router itself", async () => {
  const restore = scrubCoreEnv();
  try {
    const install = fakeInstall();
    const route = await install.route;
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), "hive-empty-"));
    assert.deepEqual(route.resolveCore("tasks", repo), { command: "hive-tasks", args: [] });
    assert.deepEqual(route.resolveCore("run", repo), { command: "hive-runner", args: [] });
    assert.deepEqual(route.resolveCore("commit", repo), { command: "moc", args: [] });
    assert.deepEqual(route.resolveCore("board", repo), { command: "hive-consensus", args: [] });
  } finally {
    restore();
  }
});
test("hive refuses to initialise the user's home directory", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "hive-home-"));
  const env = { ...process.env, HOME: home };
  try {
    const result = hive(home, env, ["init"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /home \(or root\) directory/);
    assert.ok(!fs.existsSync(path.join(home, ".git")), "no repository created in home");
    assert.ok(!fs.existsSync(path.join(home, ".hive")), "no hive state created in home");
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
function plainDir(env) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hive-plain-"));
  return { dir, env };
}

test("init in a plain folder creates an empty baseline commit so HEAD exists", () => {
  const { dir, env } = plainDir(fixture().env);
  try {
    fs.writeFileSync(path.join(dir, "user-doc.txt"), "user content\n");
    const result = hive(dir, env, ["init"]);
    assert.equal(result.status, 0, result.stderr);
    const head = spawnSync("git", ["rev-parse", "--verify", "--quiet", "HEAD"], { cwd: dir, encoding: "utf8" });
    assert.equal(head.status, 0, "init must leave a HEAD");
    const commit = spawnSync("git", ["cat-file", "-p", "HEAD"], { cwd: dir, encoding: "utf8" }).stdout;
    assert.match(commit, /tree 4b825dc642cb6eb9a060e54bf8d69288fbee4904/, "the baseline commit is an empty tree");
    assert.match(fs.readFileSync(path.join(dir, ".gitignore"), "utf8"), /\.hive\/runs\//);
    const status = spawnSync("git", ["status", "--porcelain", "user-doc.txt"], { cwd: dir, encoding: "utf8" }).stdout;
    assert.match(status, /^\?\?/, "the user file stays untracked");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("init repairs an initialised repository that never had a commit", () => {
  const { dir, env } = plainDir(fixture().env);
  try {
    spawnSync("git", ["init", "-q"], { cwd: dir });
    fs.mkdirSync(path.join(dir, ".hive"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".hive", "roles.yaml"), "coder:\n  prompt: .hive/roles/coder.md\n");
    const result = hive(dir, env, ["init"]);
    assert.equal(result.status, 0, result.stderr);
    const subject = spawnSync("git", ["log", "--format=%s", "-1"], { cwd: dir, encoding: "utf8" }).stdout.trim();
    assert.equal(subject, "chore: hive baseline");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function hiveBlock(text) {
  const match = text.match(/<!-- hive:start -->[\s\S]*?<!-- hive:end -->/);
  return match === null ? null : match[0];
}

test("init writes the same hive block to AGENTS.md and CLAUDE.md", () => {
  const { dir, env } = fixture();
  try {
    fs.writeFileSync(path.join(dir, "AGENTS.md"), "# project\n\ncustom-agent-rule\n");
    fs.writeFileSync(path.join(dir, "CLAUDE.md"), "# claude\n\n@custom-import\n");
    const result = hive(dir, env, ["init"]);
    assert.equal(result.status, 0, result.stderr);
    const agents = fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8");
    const claude = fs.readFileSync(path.join(dir, "CLAUDE.md"), "utf8");
    assert.equal(hiveBlock(agents), hiveBlock(claude), "both host files must carry the identical block");
    assert.match(agents, /custom-agent-rule/, "content before the block is preserved in AGENTS.md");
    assert.match(claude, /@custom-import/, "content before the block is preserved in CLAUDE.md");
    assert.match(agents, /### Quiet Mode/);
    assert.match(claude, /### Quiet Mode/);
    fs.appendFileSync(path.join(dir, "AGENTS.md"), "\nagent-tail\n");
    fs.appendFileSync(path.join(dir, "CLAUDE.md"), "\nclaude-tail\n");
    const again = hive(dir, env, ["init"]);
    assert.equal(again.status, 0, again.stderr);
    const agents2 = fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8");
    const claude2 = fs.readFileSync(path.join(dir, "CLAUDE.md"), "utf8");
    assert.equal(hiveBlock(agents2), hiveBlock(claude2));
    assert.match(agents2, /agent-tail/);
    assert.match(claude2, /claude-tail/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test("init keeps an existing HEAD", () => {
  const { dir, env } = fixture();
  try {
    const before = spawnSync("git", ["rev-parse", "HEAD"], { cwd: dir, encoding: "utf8" }).stdout.trim();
    const result = hive(dir, env, ["init"]);
    assert.equal(result.status, 0, result.stderr);
    const after = spawnSync("git", ["rev-parse", "HEAD"], { cwd: dir, encoding: "utf8" }).stdout.trim();
    assert.equal(after, before);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

