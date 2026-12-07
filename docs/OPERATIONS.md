# Day-two operations

This page collects the operating concerns that are not part of the first run: lesson
experience and decay, archiving settled history, and read-only cross-repository watches.
Details stay in the owning repository; this is the map plus the commands.

## Lesson experience and decay

Every lesson carries counters in its frontmatter: `recalls`, `wins`, `losses` and
`lastUsedAt`. `hive recall` counts a recall, appends a `lesson_recalled` event and ranks
matches by `wins - losses`, then by the most recent use. Lesson files are never deleted by
these commands.

- Score what a task used: `hive lesson record --lessons <id[,id...]> --outcome pass|fail [--task <id>]`.
  Every id is validated before anything is written, the batch runs under
  `.hive/lessons.lock`, each file is replaced atomically and a mid-batch failure rolls the
  written files back. A pass increments `wins`, a fail increments `losses`, both touch
  `lastUsedAt`, and one `lesson_outcome` event is appended. With `--task` the same task,
  outcome and lesson set is a no-op, so retried pipelines cannot double-count.
- Find decayed advice: `hive lesson stale [--days 90] [--json]` is a read-only list of
  lessons with `losses >= 2` and `wins == 0` (reason `losses`), or no use for N days
  (reason `unused`, falling back to the file mtime). Nothing is edited or deleted.
- Review, do not prune: the queen's knowledge pass reads the stale list and either records a
  corrected lesson with `hive lesson add` or leaves the old one as context. Deletion is a
  human decision, never an automatic decay step.

## Archiving settled history: `hive gc`

`hive gc` is routed to hive-tasks
([hive-tasks README](https://github.com/d86e/hive-tasks#gc-archive--before-iso-keep-events-mb-n-json-gc---list-json)).

- `hive gc --archive --before <ISO-8601> [--keep-events-mb N] [--json]` and
  `hive gc --list [--json]`.
- A task is archivable when it is terminal (`done`, `failed` or flagged superseded), its
  last lane change is older than `--before`, and no remaining task references it in
  `after`/`reviewOf` — dependency protection is transitive.
- The command refuses with exit 1 while any task is claimed: pause the runner, release or
  reopen the claim, then retry. It validates `--before` as a strict ISO-8601 instant and
  `--keep-events-mb` as a non-negative MiB count.
- Archived tasks are copied into a write-once batch
  `refs/hive/v1/archive/<utc-timestamp>` and removed from `refs/hive/v1/tasks`;
  `refs/hive/v1/archive-index` maps every archived id to `{ ref, path }`.
- The event log rotates in the same batch: older complete lines are gzipped into
  `events.jsonl.gz` and the live `.hive/events.jsonl` is rewritten atomically, keeping the
  newest `--keep-events-mb` MiB (default 4).
- Refs the settled task no longer needs are cleaned up: `refs/hive/v1/runs/<id>` is deleted
  with `git update-ref -d` (plus expired lease announcements and stale board rows for the
  archived ids), then loose refs are packed with `git pack-refs --all --prune`. Both steps
  are warnings-only and never abort the archive.
- The command is idempotent and prints `{ archivedTasks, archivedEventsBytes, keptTasks,
  removedRunRefs, packedRefs, warnings, batch }`.
- The panels expose the same archive action from Settings → Other (confirmation first,
  claimed tasks untouched).

## Read-only cross-repository watches

The resident DSH supervisor watches other repositories through `<repo>/.hive/watch.json`
([dsh-hive-runner README](https://github.com/d86e/dsh-hive-runner#readme)):

```json
{
  "watches": [
    {
      "name": "contracts",
      "repo": "/abs/path/to/contracts-repo",
      "ref": "refs/heads/main",
      "paths": ["docs/CONVENTIONS.md", "src/api"],
      "createTasks": false
    }
  ]
}
```

Manage the file with the umbrella CLI (unknown fields written by hand are preserved):

```bash
hive watch list [--json]
hive watch add --name contracts --repo /abs/path/to/contracts-repo --ref refs/heads/main \
  --paths docs/CONVENTIONS.md,src/api [--create-tasks] [--force]
hive watch rm --name contracts
```

`add` checks that `--repo` is a git repository, requires at least one path in `--paths`
(comma separated) and refuses a duplicate `--name` unless `--force` replaces it. The target
repository is only read, never written.

- Patrol reads the watched ref's blob SHAs for the listed paths plus the target's
  `refs/hive/v1/gate`. The first successful read is a baseline and never fires.
- A change fires only when the target's gate ref says green (`green: true`,
  `releaseReady: true` or `phase: "released"`); while it is absent or not green the change
  stays silent, and the old baseline is kept so the eventual green state still fires.
- A fired change appends a local `cross_repo_change` event; with `"createTasks": true` it
  also creates a coder task titled `适配 <repo> 契约变更：<path>` (tag `cross-repo`,
  `watch:<name>`).
- `(repo, path, newSha)` is deduplicated, unreachable targets back off, and the watched
  repository is never written: the subscription is read-only.
- Status exposes the watch list (`watches`), including the gate state and the last error.
- `createTasks` defaults to `false`: a subscription records the event but creates no task
  unless the file opts in.

## Conflict reuse (git rerere)

`hive init` enables git's rerere in the repository (`git config --local rerere.enabled true`,
idempotently; `rerere.autoupdate` is deliberately not set, so a reuse never stages files
silently). rerere records the pre-image and post-image fingerprints of each conflicted path
with the resolution and fills in the *same* conflict automatically the next time it appears;
it complements, rather than replaces, merge-on-commit's mechanical recovery. `hive doctor`
reports the rerere state.

## Scope enforcement (opt-in)

A worker can be held to its task scope at commit time. The runner exports
`HIVE_TASK_ID` and `HIVE_TASK_SCOPE` (a JSON array of repository-relative paths or
patterns); the pre-commit hook matches every staged path and refuses out-of-scope commits
with exit 1, printing the task id, the offending paths, the declared scope and a suggestion
(unstage them, or ask the queen to widen the task). See the
[hive-consensus README](https://github.com/d86e/hive-consensus#readme).

- Patterns are dependency-free: a plain entry is a directory prefix (`src` covers
  `src/a.ts` and `src/a/b.ts`), `*` stays inside one segment, `**` crosses segments, `?` is
  one character; `.` means everything, and `./`/absolute prefixes are normalized.
- `.hive/` is always allowed; `HIVE_SCOPE_ALLOW` adds exceptions (JSON array or comma list,
  globs allowed).
- Fail-open by design: no `HIVE_TASK_ID` (humans and the queen), an empty or unparsable
  scope, a non-array scope, `HIVE_SCOPE_ENFORCE=0`, or any internal error skips the check.
- It runs in the same pre-commit chain as merge-on-commit's dirty check and three-way
  merge; the installed shim propagates only the scope refusal (exit 1) and keeps every
  other failure fail-open.

---

## Token discipline

### The honest cost

An agent session resends its growing conversation on every turn, so prompt tokens grow with the
*square* of the turn count; tool outputs and repeated injections (rules, lessons, summaries) add
on top. No savings percentage is claimed — these are bounds, not a benchmark.

### Eight disciplines

1. **One task per worker** — a fresh DSH worker Session per card; done = stop, never a second
   card.
2. **Locate before read** — grep/glob/symbol first, then read only the matching range.
3. **Patch/conclusion/commands only** — no code restating or repeated plans; run records keep a
   short output tail and prompts truncate the previous attempt instead of replaying it.
4. **Lessons by scope, top-3** — `lessonPromptLimit` (default 3) caps scope-matched, weighted
   lessons (≤2 KB total); the whole memory is never dumped.
5. **Announcement deltas** — only events appended since the previous run (durable cursor),
   omitted when empty; announcements live in per-key refs, so sync transfers only changed refs.
6. **Stable prompt prefix** — one task = one role/skill/toolset; the queen contract is injected in
   full once, later assemblies get a stable 8,192-character summary plus the invariants, which
   also keeps prompt caching effective.
7. **Compress at the threshold** — summarize decisions/changes/unfinished work first, then drop
   raw tool output; the worker prompt is byte-capped (16 KB) and the supervisor checkpoint is a
   bounded digest.
8. **Strength by complexity** — task `effort` plus optional `model`; mechanical `none`/`off`,
   ordinary implementation `low`, complex non-architecture `high`, architecture/arbitration
   `max` (sparingly); unset = `low`, never default `high`.

### Runtime vocabulary

The DeepSeek runtime exposes `off`/`low`/`high`/`max`. Hive's card vocabulary is
`none`/`off`/`low`/`medium`/`high`/`max`: `none` is read as `off` and `medium` as `high`.

### Who may choose model and strength

- Hints apply only while the host's "subagents may choose their own model" switch is on and the
  requested value is on its authorized list; the host list is authoritative and the runner keeps
  no list of its own.
- Switch off, value not authorized, or level unsupported: the worker inherits the parent's
  model/strength, the run record records the capability gap (`capabilityGap`,
  `capabilityStatus`, `capabilityGapReason`) and the task never fails; a host rejection is
  retried once without hints. After dispatch the child's actual route is checked, and a
  mismatch with the requested hints is recorded as the same kind of gap.
- Subagents inherit the parent by default. When the parent thinks, a subagent can still be set
  `off`/`low` through the hints; explicit `none`/`off` never falls back to `low`.
- The queen adjusts only her own strength with `hive_set_model(provider, model,
  reasoningEffort)`: the route and effort are validated against the live LLM runtime, non-queen
  callers are rejected, and the change takes effect on the next step — `max` before
  design/arbitration, `low` for routine scheduling; she never changes a worker's strength and
  reports honestly when the tool is unavailable.

### The queen does this for you automatically

The queen does this automatically, with no request needed, and every choice is a token decision:

- **Small cards** — each card carries only its own context, and a failure reruns only that card.
- **Precise scopes** — workers read fewer unrelated files and do not fight over the same files,
  so conflicts and retries drop.
- **Targeted reads** — only the relevant snippets enter the context.
- **Several cards for long work** — sessions stay short, so history does not grow with the square
  of its length, and done = stop.
- **Effort by complexity** — mechanical work does not think, only architecture gets `max`, and a
  simple change never pays high-thinking cost.

The user provides the goal and the acceptance — naming cards or scopes is optional, not required.

# 日常运维

这一页收集首轮之外的操作事项：经验与衰减、旧历史归档、跨仓只读订阅。细节留在各自的仓库，
这里只给地图和命令。

## 经验与衰减

每条经验在 frontmatter 里带计数器：`recalls`、`wins`、`losses`、`lastUsedAt`。
`hive recall` 会记一次读取、追加 `lesson_recalled` 事件，并按 `wins - losses` 再按最近
使用时间排序。这些命令从不删除经验文件。

- 给任务用过的经验打分：`hive lesson record --lessons <id[,id...]> --outcome pass|fail [--task <id>]`。
  所有 id 先校验再写入，整批在 `.hive/lessons.lock` 下进行，每个文件原子替换，中途失败会把
  已写入的文件回滚。pass 增加 `wins`，fail 增加 `losses`，两者都更新 `lastUsedAt`，并追加
  一条 `lesson_outcome` 事件。带 `--task` 时同一个任务、结果与经验集合重复记录是 no-op，
  重试的流水线不会重复计数。
- 找出衰减的经验：`hive lesson stale [--days 90] [--json]` 只读列出 `losses >= 2` 且
  `wins == 0`（原因 `losses`）、或 N 天未使用（原因 `unused`，回退到文件 mtime）的经验。
  不修改、不删除任何内容。
- 只审查、不清理：女王的知识梳理读取 stale 清单，要么用 `hive lesson add` 写一条修正后的
  经验，要么保留旧经验作为背景。删除是人的决定，不是自动衰减步骤。

## 归档旧历史：`hive gc`

`hive gc` 路由到 hive-tasks
（[hive-tasks README](https://github.com/d86e/hive-tasks#readme)）。

- `hive gc --archive --before <ISO-8601> [--keep-events-mb N] [--json]` 与
  `hive gc --list [--json]`。
- 可归档条件：任务已终结（done、failed 或带 superseded 标记）、最后一次 lane 变更早于
  `--before`、且没有剩余任务在 `after`/`reviewOf` 里引用它——依赖保护是传递的。
- 有任何 claimed 任务时命令以 exit 1 拒绝：先暂停 runner、release 或 reopen 认领后再试。
  `--before` 必须是严格 ISO-8601 时刻，`--keep-events-mb` 必须是非负 MiB 数。
- 归档任务复制进一次性批次 `refs/hive/v1/archive/<utc-timestamp>`，并从
  `refs/hive/v1/tasks` 移除；`refs/hive/v1/archive-index` 把每个 id 映射到 `{ ref, path }`。
- 事件日志在同一批次里轮转：较旧的完整行 gzip 成 `events.jsonl.gz`，活动的
  `.hive/events.jsonl` 原子重写，只保留最新 `--keep-events-mb` MiB（默认 4）。
- 已终结任务不再需要的 ref 会被清理：`refs/hive/v1/runs/<id>` 用 `git update-ref -d` 删除
  （连同归档 id 的过期认领公告与陈旧 board 行），随后用 `git pack-refs --all --prune`
  打包松散 ref；两步都只记警告、绝不中断归档。
- 命令幂等，输出 `{ archivedTasks, archivedEventsBytes, keptTasks, removedRunRefs,
  packedRefs, warnings, batch }`。
- 两个面板在「设置 → 其他」里提供同一个归档动作（先确认，claimed 任务不受影响）。

## 跨仓只读订阅

常驻的 DSH supervisor 通过 `<repo>/.hive/watch.json` 观察其它仓库
（[dsh-hive-runner README](https://github.com/d86e/dsh-hive-runner#readme)）：

```json
{
  "watches": [
    {
      "name": "contracts",
      "repo": "/abs/path/to/contracts-repo",
      "ref": "refs/heads/main",
      "paths": ["docs/CONVENTIONS.md", "src/api"],
      "createTasks": false
    }
  ]
}
```

用 umbrella CLI 管理这个文件（手写的未知字段会保留）：

```bash
hive watch list [--json]
hive watch add --name contracts --repo /abs/path/to/contracts-repo --ref refs/heads/main \
  --paths docs/CONVENTIONS.md,src/api [--create-tasks] [--force]
hive watch rm --name contracts
```

`add` 会校验 `--repo` 是 git 仓库、`--paths` 至少有一个路径（逗号分隔）、`--name` 不重复
（`--force` 覆盖）；被观察仓库只读，永远不会被写入。

- 每次巡检读取被观察 ref 上这些路径的 blob SHA，以及目标仓库的 `refs/hive/v1/gate`。
  第一次成功读取是基线，不会触发。
- 只有目标 gate 为 green（`green: true`、`releaseReady: true` 或
  `phase: "released"`）时才触发变更；gate 缺失或未 green 时保持沉默，并保留旧基线，
  等它变绿后仍会触发。
- 触发时在本地追加 `cross_repo_change` 事件；若 `"createTasks": true`，再建一个标题为
  `适配 <repo> 契约变更：<path>` 的 coder 任务（标签 `cross-repo`、`watch:<name>`）。
- `(repo, path, newSha)` 去重；目标不可达时退避；被观察仓库永远不会被写入——订阅是只读的。
- 状态里暴露 watch 列表（`watches`），包括 gate 状态与最近错误。
- `createTasks` 默认是 `false`：订阅只记事件，除非文件显式开启，不会创建任务。

## 冲突复用（git rerere）

`hive init` 会在仓库里开启 git 的 rerere（`git config --local rerere.enabled true`，幂等；
`rerere.autoupdate` 刻意不设，复用结果不会被悄悄 stage）。rerere 记录每条冲突路径的
pre-image/post-image 指纹与解法，下次出现**同一处**冲突时自动填回；它补充而非替代
merge-on-commit 的机械回收。`hive doctor` 会报告 rerere 状态。

## 任务范围强制（opt-in）

worker 可以在提交时被限制在任务范围内：runner 导出 `HIVE_TASK_ID` 与
`HIVE_TASK_SCOPE`（仓库相对路径/模式的 JSON 数组），pre-commit 钩子对每个 staged 路径做匹配，
越界就以 exit 1 拒绝提交，并打印任务 id、越界路径、声明的范围与建议（unstage 这些文件，或请
女王扩大任务范围）。实现见 [hive-consensus README](https://github.com/d86e/hive-consensus#readme)。

- 纯 JS 匹配、零依赖：普通条目是目录前缀（`src` 覆盖 `src/a.ts` 与 `src/a/b.ts`），`*`
  只在单段内，`**` 跨段，`?` 匹配一个字符；`.` 表示全部，`./` 与绝对前缀会被归一化。
- `.hive/` 永远放行；`HIVE_SCOPE_ALLOW` 追加例外（JSON 数组或逗号列表，支持 glob）。
- 设计上 fail open：没有 `HIVE_TASK_ID`（人或女王）、范围为空的/不可解析的/非数组、
  `HIVE_SCOPE_ENFORCE=0`，或任何内部错误，都会跳过检查。
- 它与 merge-on-commit 的脏检查、三方合并处在同一条 pre-commit 链上；安装的 shim 只传递
  scope 拒绝这一个 exit 1，其它失败保持 fail open。

## Token 纪律

### 诚实的成本

agent 会话每一轮都会重发不断增长的历史，prompt token 随轮数近似**平方**增长；工具输出与重复
注入（规则、经验、摘要）还会叠加。这里不承诺任何省钱百分比——这些是上界，不是 benchmark。

### 八条纪律

1. **一个任务一个 worker** —— 每张卡新起一个 DSH worker 会话；done = stop，绝不接第二张卡。
2. **先定位再读** —— 先 grep/glob/符号搜索，再只读命中的范围。
3. **只给补丁/结论/命令** —— 不重述代码、不重复计划；run record 只留短输出尾部，prompt 截断
   上次尝试而不是重放。
4. **经验按 scope 取 top-3** —— `lessonPromptLimit`（默认 3）限制 scope 匹配、按权重排序的
   条数（合计 ≤2 KB）；绝不倾倒整份记忆。
5. **公告增量** —— 只取上次运行以来追加的事件（持久游标），没有增量就省略；公告按 key 存在
   独立 ref 上，同步只传变动的 ref。
6. **稳定 prompt 前缀** —— 一个任务 = 一个角色/技能/工具集；女王契约完整注入一次，之后的装配用
   稳定的 8,192 字符摘要加不变量，也让 prompt 缓存继续有效。
7. **到阈值就压缩** —— 先总结决定/改动/未完成项，再丢掉原始工具输出；worker prompt 有 16 KB
   字节上限，supervisor checkpoint 是有界摘要。
8. **按复杂度选强度** —— 任务 `effort` 加可选 `model`；机械工作 `none`/`off`，普通实现
   `low`，复杂非架构 `high`，架构/仲裁 `max`（节制）；不设 = `low`，绝不默认 `high`。

### 运行时词表

DeepSeek 运行时暴露 `off`/`low`/`high`/`max`。Hive 任务卡词表是
`none`/`off`/`low`/`medium`/`high`/`max`：`none` 读作 `off`，`medium` 读作 `high`。

### 谁能选模型与强度

- 只有宿主「子智能体可选择自己的模型」开关打开、且请求值在该开关的授权列表里时，提示才生效；
  授权列表由宿主决定，runner 自己不维护列表。
- 开关关闭、值未授权或级别不支持：worker 继承父级模型/强度，run record 记录能力缺口
  （`capabilityGap`、`capabilityStatus`、`capabilityGapReason`），任务绝不失败；宿主拒绝时
  去掉提示重试一次。派发后还会核对子会话的实际路由，与请求提示不符同样记为能力缺口。
- 子代理默认继承父级。父级开启思考时，子代理仍可通过提示设成 `off`/`low`；显式
  `none`/`off` 绝不回退到 `low`。
- 女王只用 `hive_set_model(provider, model, reasoningEffort)` 调自己：provider/模型/强度会先在
  运行时校验，非女王调用会被拒绝，下一步生效——设计/仲裁前 `max`、日常调度 `low`；她绝不改
  worker 的强度，工具不可用时如实报告。

### 女王会自动为你做这些

女王会自动做这些，无需你要求；每个选择都是 token 决策：

- **小任务卡** —— 每张卡只带自己的上下文，失败只重跑这一张。
- **写准 scope** —— worker 少读无关文件、少抢同一批文件，冲突和重试更少。
- **定点读取** —— 只有相关片段进入上下文。
- **长工作切多张卡** —— 会话短，历史不会按长度平方膨胀，完成即结束。
- **按复杂度设 effort** —— 机械工作不思考，只有架构才用 `max`，简单改动不付高思考成本。

用户只给目标和验收——点名任务卡或 scope 可以，但不是要求。
