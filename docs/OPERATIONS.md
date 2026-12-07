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

An agent session resends its growing conversation on every turn, so prompt tokens grow with
the *square* of the turn count — tool outputs and repeated injections (rules, lessons,
summaries) add on top. The swarm is built around keeping that curve down, but no savings
percentage is claimed: these are bounds, not a benchmark.

What the loop does:

- **One task per worker, fresh session per card.** A worker is a DSH subagent started for one
  card and stopped when it is done; it never picks up a second card.
- **Lessons: scope-matched top-3.** `lessonPromptLimit` (default 3) caps the injected
  lessons, weighted and scope-filtered; the whole memory is never dumped.
- **Announcements: only the delta.** The worker prompt gets events appended since its previous
  run (durable cursor); with no delta the section is omitted, and each entry is compacted.
  Announcements live in per-path refs, so sync transfers only changed refs.
- **Locate before read.** The worker contract is grep/glob/symbol first, then read only the
  matching range — never the whole repository.
- **Output only the patch, conclusion or commands.** Run records keep at most a short output
  tail; prompts cap the previous attempt's text instead of replaying it.
- **Bounded prompts and compression.** The worker prompt is byte-capped (16 KB) and the
  supervisor checkpoint is a bounded digest; in a queen Session the full role contract is
  injected once, later assemblies get an 8,192-character summary plus the stable invariants —
  a stable prefix that also keeps prompt caching effective.
- **Effort by complexity.** A card can carry `effort` (`none`/`off`/`low`/`medium`/`high`/
  `max`) and a `model` hint. The contracts tell the queen to pick by complexity: `none`/`off`
  for mechanical work (no thinking), `low` for ordinary implementation, `high` for complex
  non-architecture work, `max` for architecture/arbitration sparingly, and `medium` only when
  the provider supports a real middle level; unset means `low`, never `high`. The worker
  policy resolves it the same way: default `low` (`workerEffort`), explicit `none`/`off`
  lowers it, only explicit `high`/`max` raises it, and an unsupported provider level
  downgrades to the nearest supported one (logged once, never blocking). The resolved value is
  recorded on the run record; provider activation wiring is pending. If the runtime cannot set
  it, the worker reports that and uses the lowest available level. The queen also matches her
  own reasoning to the work (design/arbitration `max`, routine scheduling lower) and says so
  when unsupported.
- **Compact at the threshold.** Summarize decisions, changes and unfinished work first, then
  drop raw tool output.

What you can do: split tasks small (a card is one outcome), write the scope precisely, ask for
targeted reads instead of a full-repository sweep, and segment long work into several cards
instead of one card with a hundred turns.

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

agent 会话每一轮都会重发不断增长的历史，所以 prompt token 随轮数近似**平方**增长——工具输出与
重复注入（规则、经验、摘要）还会叠加。整套循环就是围绕压这条曲线设计的；这里不声称任何省钱
百分比：这些是上界，不是 benchmark。

循环做了什么：

- **一个任务一个 worker，每个任务新会话。** worker 是为单张任务卡启动的 DSH 子智能体，完成即
  停止，不会接第二张卡。
- **经验按 scope 取 top-3。** `lessonPromptLimit`（默认 3）限制注入条数，按权重并做 scope
  过滤；绝不倾倒整份记忆。
- **公告只带增量。** worker prompt 只拿上次运行以来追加的事件（持久游标）；没有增量时整节省略，
  每条还会压缩。公告本身按路径存在独立 ref 上，同步只传变动的 ref。
- **先定位再读。** worker 契约要求先 grep/glob/符号搜索，再只读命中的范围——不读整仓。
- **输出只给补丁、结论或命令。** run record 只保留很短的输出尾部；prompt 对上次尝试的文本做
  截断，而不是重放。
- **prompt 有界、上下文压缩。** worker prompt 有 16 KB 上限，supervisor checkpoint 是有界摘要；
  女王会话里完整角色契约只注入一次，之后的装配用 8,192 字符摘要加稳定不变量——稳定前缀也让
  prompt 缓存继续有效。
- **按复杂度选 effort。** 任务卡可带 `effort`（`none`/`off`/`low`/`medium`/`high`/`max`）
  和 `model` 提示。契约让女王按复杂度选：机械工作用 `none`/`off`（不思考）、普通实现用 `low`、
  复杂非架构工作用 `high`、架构设计/仲裁用 `max`（节制）、只有 provider 支持真正中间级别时才用
  `medium`；不设等于 `low`，绝不默认 `high`。worker 策略同样解析：默认 `low`（`workerEffort`），
  显式 `none`/`off` 会降低，只有显式 `high`/`max` 才会提高；provider 不支持的级别会降到最近支持
  的级别（只记一次日志，绝不阻塞）。解析结果写进 run record；provider 激活接线尚待落地。运行时
  无法设置时，worker 会如实报告并采用可用的最低级别。女王也会把自己的推理级别匹配到工作
  （设计/仲裁 `max`，例行调度更低），不支持时如实说明。
- **到阈值就压缩。** 先总结决定、改动与未完成项，再丢弃原始工具输出。

用户可以做的：把任务拆小（一张卡只交付一个结果）、把 scope 写准、要求定点读取而不是扫全仓、
把长工作切成多张卡而不是一张卡跑上百轮。
