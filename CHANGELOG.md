# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.9.24] - 2026-12-09

### Documentation

- The Chinese README says 任务 everywhere a task is meant: 多张卡/每张卡/一张卡/该卡 are gone, so
  the wording matches the CLI and the TUI (only 卡在/卡住 as the ordinary verb "stuck" remains).

## [2.9.23] - 2026-12-09

### Documentation

- The README carries the dsh-plugin badge and names the DSH side as dsh-plugin packages, matching
  how DSH plugins are discoverable (README text + GitHub topic dsh-plugin); npm keywords now include
  dsh-plugin and deepseek-harness. The GitHub repository topics gained dsh-plugin and
  deepseek-harness, and the About line mentions the DSH plugin.

## [2.9.22] - 2026-12-09

### Documentation

- The English README no longer leaks Chinese lane labels: the /task picker is described as
  pending → In progress → done → failed, matching the English UI.

## [2.9.21] - 2026-12-09

### Fixed

- The TUI queen can create cards again: the role contract is written for the DSH panel (hive_* MCP
  tools, no shell), which left a terminal queen unable to write anything ("blocked on Hive access").
  The prompt now appends a terminal override naming the hive CLI as the interface and allowing the
  hive/hive-tasks shell scope, while keeping the never-implement-code boundary.
- Verified end to end with codex: "create one card" → hive tasks add runs, the card lands in git
  refs (test-card-4261) and the queen reports it.

## [2.9.20] - 2026-12-09

- The hint rule no longer repeats the project name (or the card title): the status bar already
  shows it, so the bottom line is just the key hints and a plain border.
### Fixed

- The TUI queen no longer answers "permission was not granted" when the executor is claude: the
  headless claude turn now allows the hive MCP tools (mcp__hive, mcp__hive__*) and the read-only
  inspection tools, alongside Bash(hive:*). Verified end to end: the queen calls the hive board MCP
  tool and reports the board instead of asking for permission.
- codex turns run with --dangerously-bypass-approvals-and-sandbox, so MCP tool calls and git are not
  denied by headless defaults; the queen's contract still limits it to hive work.
- hive / hive tui / hive init refuse the user's home or filesystem root and explain how to proceed,
  instead of auto-creating .git/.hive there.

## [2.9.19] - 2026-12-09

### Fixed

- The frame fills the terminal again: right-aligned labels (executor, repository name) keep a
  four-column inset instead of shrinking the whole frame, so there is no suspicious blank strip on
  the right and nothing is clipped by the overlay scrollbar.
- Chat history written by older versions is sanitized on load: a stored raw codex/dsh JSON stream is
  unwrapped to its agent message, so upgrading never shows that protocol JSON again.
- Thinking entries record their duration and segment count; old entries without those fields render
  as "thinking (enter to expand)" instead of "undefined".

## [2.9.18] - 2026-12-09

### Fixed

- The TUI measures the real terminal at startup with cursor-position reports instead of trusting
  the reported size: some terminals report more columns than they show (overlay scrollbars,
  insets), which pushed the status-bar executor label and the footer repository name off screen.
  The probe also measures whether ambiguous glyphs draw one or two cells, so the width model
  matches the actual font.
- The interactive frame keeps a six-column right margin so right-aligned labels stay clear of
  overlay scrollbars even without a probe response.

## [2.9.17] - 2026-12-09

### Fixed

- Long repository names no longer push the status/footer labels under the terminal scrollbar: the
  interactive frame reserves six right-hand columns (was two), so "执行器 claude" and
  queen-sandbox stay fully visible on a wide window.
- codex --json streams are unwrapped: the queen shows the agent_message text instead of the raw
  protocol events (thread.started, item.completed, turn.completed). Configuration warnings and
  error items are swallowed; an error-only stream degrades to one readable "executor error" line.
  Session continuity still uses thread.started/thread_id.

## [2.9.16] - 2026-12-09

### Fixed

- The status bar and footer reserve two right-hand columns, so macOS overlay scrollbars no longer
  clip the executor label ("执行器 cla") or the repository name.
- The frame is painted row by row with absolute cursor positions: a frame taller than the terminal
  clips at the bottom instead of scrolling the board off the top.
- Every paint re-reads the terminal size, covering windows resized without a SIGWINCH.
- A plain folder (no Git repository) is now initialised automatically with git init before hive
  init, for hive, hive tui and hive init; a missing git gives an explicit "install Git" message.
  --stealth still refuses to create a repository.
- Adapter-search tests are isolated from the machine with HIVE_ADAPTER_DIRS, so an installed codex
  elsewhere no longer breaks the suite.

## [2.9.15] - 2026-12-09

### Fixed

- TUI borders and lanes no longer shear: box-drawing and other East-Asian *ambiguous* glyphs are
  measured one cell wide, and truncation uses ASCII dots. English card rows had drifted one cell per
  ellipsis, so the four board lanes never lined up.
- Every string the frame is handed is sanitized (control bytes, ANSI escapes, lone surrogates, tabs);
  a render exception returns a fallback frame instead of exiting the TUI. New tests cover hostile
  task titles, English lane alignment and the fallback path, plus sh/bash/zsh in C/en/zh locales.

### Changed

- `hive tui --demo` is localized: English cards and conversation for English, Chinese for Chinese.
- README (EN/zh-CN) shows real macOS Terminal screenshots of the TUI (one per language); the old
  simulated image is gone.
- DSH panel install is one command again (the panel bundles its supervisor), with a small note about
  pnpm's 24-hour release gate and how to bypass it for a fresh release.

## [2.9.14] - 2026-12-09

### Fixed

- A merge-on-commit three-way merge had committed conflict markers into \`package.json\` and
  \`CHANGELOG.md\` (the 2.9.13 tag); the markers are gone and this release republishes it.

## [2.9.13] - 2026-12-09

### Documentation

- README (EN + zh-CN) shows the queen TUI: a rendered preview of the status bar, the four board
  lanes, the queen conversation, the event tail and the prompt, replacing the ASCII sketch.

## [2.9.12] - 2026-12-09

### Documentation

- The DSH panel section now says plainly that @d86e/hive is the CLI and the tab comes from the two plugin packages (dsh-hive-panel + dsh-hive-runner) that call it.

## [2.9.11] - 2026-12-09

### Documentation

- README (EN + zh-CN) documents the DSH panel: installing dsh-hive-panel and dsh-hive-runner
  either with \`dsh plugin --profile desktop add ...\` or from the DSH Desktop plugin menu, the
  restart requirement, and how to point it at a repository.

## [2.9.10] - 2026-12-09

### Documentation

- READMEs carry an npm version badge and a CI badge; the repository "About" now links to the npm
  package and names the project in one line, so people arriving from GitHub find the install
  command immediately.

## [2.9.9] - 2026-12-09

### Documentation

- README (EN + zh-CN) leads with **why choose Hive**: a table of the walls other multi-agent
  setups hit (serial bottleneck, platform to operate, collisions, self-graded work, opaque
  history, model lock-in, amnesiac chat) and the advantage Hive gives for each, plus an honest
  "when not to use it".

## [2.9.8] - 2026-12-09

### Documentation

- The README introduction now explains *how* Hive stays lightweight instead of asserting it:
  state lives in git refs (no database/queue/vector store/memory service), no new runtime (it
  schedules the claude/codex/dsh CLIs), and concurrency comes from git leases rather than locks.

## [2.9.7] - 2026-12-09

### Changed

- **One command.** \`hive\` now wires the repository itself when it was never initialized (quietly,
  before the queen opens), so the first run is just \`cd your-repo && hive\`. \`hive init\` stays
  for explicit control or for \`--stealth\`/\`--force\`.
- READMEs: language switch restored at the top, mode A described as "the swarm panel lives in
  DSH and the swarm runs inside DSH", and the first-five-minutes section is a single command.

## [2.9.6] - 2026-12-09

### Documentation

- README (EN + zh-CN) is now a user guide: advantages, the three install commands, the first five
  minutes, the queen TUI at a glance, the three modes, common commands and links. It fits on one
  screenful of scrolling instead of reading like a whitepaper.
- Every deep chapter moved verbatim into docs/REFERENCE.md and docs/REFERENCE.zh-CN.md (state in
  git refs, architecture, pipeline, modes, headless service, stealth, distributed, full command
  list, roles, verification, token discipline, limits) — nothing was dropped.
- The docs directory ships with the npm package, so README links resolve on npm too.

## [2.9.5] - 2026-12-09

### Fixed

- Switching to codex now really switches: the queen process is rebuilt on the next message, so
  replies no longer keep coming from the previous executor. \`/adapter\` opens a picker with
  claude / codex / dsh; when the chosen one is absent it offers "enter the path myself" or
  "install it for me (npm -g)".
- A named adapter lookup returns that adapter's own path instead of the preferred one.
- Escape sequences delivered together with the next key no longer recurse (that path used to
  surface as a render error); "[B" plus Enter is handled as two keys.
- A leading slash is stripped exactly once, so palette picks like /adapter no longer fail as
  \//adapter (unknown command).

## [2.9.4] - 2026-12-09

### Added / Fixed

- \`hive --adapter codex\` works at the top level (it used to be an unknown command); it opens the
  queen on that executor.
- \`/adapter\` with no argument opens a picker of the executors found on the machine instead of
  asking the user to type a name and a path.

## [2.9.3] - 2026-12-09

### Added

- **Choose the executor.** \`/adapter codex\` (no path) finds that binary and stores the choice as
  \`preferred\` in \`.hive/adapters.json\`; \`hive tui --adapter codex\` does it for one launch.
  Detection and the thorough startup search both honour the preference, so a machine that has
  claude and codex can run the queen on codex.
- codex JSON streams are parsed for nested session ids and agent-message fields.

## [2.9.2] - 2026-12-09

### Fixed

- The empty-board hint (\`no tasks yet — tell the queen what you want\`) is clipped to the first
  lane instead of running across the lane rules; a regression test keeps it left of the first
  separator.

## [2.9.1] - 2026-12-09

### Documentation

- README (EN + zh-CN) catches up with the shipped TUI: bordered palette and pickers, \`/task\`
  sub-session, card actions chosen from a list, conversation scrolling, popup panels, the
  failure-tolerant rendering model, queen and worker session continuity, and the core
  self-repair fallback.

## [2.9.0] - 2026-12-09

### Added

- **Missing cores repair themselves.** Before the queen starts (and before any routed command)
  the router verifies hive-tasks/hive-runner (and hive-consensus/merge-on-commit when those verbs
  are used). A missing core is installed in place with \`npm install --no-save\` at the declared
  version; a read-only tree (local \`npm i -D\`, root-owned global) falls back to
  \`~/.hive/tools\` and the router points at it through \`HIVE_*_BIN\`. A broken env override is
  reported as such instead of being silently reinstalled. Local installs are told to use
  \`npx hive\` when npm's PATH rules leave them without a global bin.

## [2.8.0] - 2026-12-09

### Added

- **The interface cannot be killed by a bug.** Rendering has a fallback frame; a paint failure
  degrades to one plain line; key handling, slash commands, passthrough calls and the monitor
  all catch their own errors and print them in the chat; process-level
  \`uncaughtException\`/\`unhandledRejection\` become chat messages instead of exits; cleanup is
  idempotent and safe on any signal. A regression test feeds a poisoned state (null cards,
  undefined titles) and asserts a 24-line, width-safe frame.

## [2.7.0] - 2026-12-09

### Added

- **The queen is a continuing session.** Instead of one-shot calls, each turn resumes the same
  adapter session: claude claims a session id on the first turn (\`--session-id\`) and every
  later turn uses \`--resume\`; dsh captures its \`sessionId\` from \`headless --json\` and resumes
  with \`--session-id\`; codex uses \`exec resume\`. The id lives in
  \`.hive/queen/session.json\`; a dead session falls back to a fresh one so the queen never
  wedges. This keeps the multi-turn reasoning and context management the adapters are good at.
- Worker cards keep one session across attempts too (hive-runner 1.7.0), so a retry or a
  reopened card continues its earlier conversation.

## [2.6.6] - 2026-12-09

### Changed

- The footer hint names the scroll keys (/ 命令 · tab 焦点 · ↑↓滚动 · enter 发送 · ctrl-c 退出).
- The slash palette and the task picker draw in a bordered panel with a cleared background, so
  they no longer blend into the queen conversation behind them.

## [2.6.5] - 2026-12-09

### Added

- Scrollable conversation: ↑/↓ scroll the queen chat when the prompt is empty (PageUp/PageDown
  jump ten lines), the footer shows "↑ N lines · ↓ back to latest", and sending a message
  jumps back to the newest line.

## [2.6.4] - 2026-12-09

### Fixed

- Every user-facing line is width-safe: `wrap` hard-splits a word that alone exceeds the
  budget, the top bar drops whole segments (counts, oldest, adapter) instead of cutting a word,
  and palette descriptions of long English text fall away by whole words. Regression tests
  render both languages at 50/70/90/120 columns and assert nothing exceeds the frame.

## [2.6.3] - 2026-12-09

### Changed

- `/claim`, `/done`, `/fail`, `/retry`, `/rm` pick the card from a list (↑↓, enter) like
  `/task`; `/fail` asks for the reason after the pick.
- Enter in the palette runs the highlighted command (no two-step completion), batched terminal
  input is handled character by character, and `/help` prints one command per line.
- Palette descriptions are rewritten shorter in both languages; long English text drops whole
  words instead of showing a half word, and the frame never exceeds the terminal width.

## [2.6.2] - 2026-12-09

### Changed

- `/task`'s palette description says you pick the card from a list (↑↓), so nobody copies a
  truncated task name first.

## [2.6.1] - 2026-12-09

### Changed

- The task sub-session owns the whole window: the board lanes and the queen rule disappear, the
  prompt keeps its plain `> ` prefix (the top bar already says 子会话·<title>), and the card detail
  is a short labelled summary instead of raw JSON.

## [2.6.0] - 2026-12-09

### Added

- **Task picker.** `/task` with no argument opens a picker grouped like the board
  (待办 → 进行中 → 已完成 → 失败): arrows move, enter opens the card's sub-session, escape
  cancels. Names are shown, never ids; `/task <fragment>` still jumps straight to one card.

## [2.5.9] - 2026-12-09

### Fixed

- `/task` has a description in the palette (中英文), and a test now requires every palette
  command to carry one, so nothing reaches the user as a red error with no explanation.

## [2.5.8] - 2026-12-09

### Added

- **Task sub-session.** `/task <title fragment>` opens one card in a clearly marked sub-session:
  the top bar starts with `子会话：<title>`, the prompt becomes `任务> `, and the hint line says
  `esc 返回女王`. Everything typed there is delivered to that task — `hive intervene --action guide`
  when a worker is live, otherwise the card is reopened with the direction for the next round.
  Escape returns to the queen immediately.

## [2.5.7] - 2026-12-09

### Fixed

- Palette regression test follows the trimmed command list.
- `/doctor` is described as a health check (健康检查) in Chinese.

## [2.5.6] - 2026-12-09

### Changed

- The palette now holds only what a human actually does in the TUI: views, executor path, the
  card actions, `/limit`, `/pause`, `/resume`, `/archive`, plus `/doctor` and `/watch`.
  Queen-only work (intervene, review, plan, run, supervise, service, tasks/anomalies passthrough)
  stays on the CLI and in the queen's own tool surface.

## [2.5.5] - 2026-12-09

### Changed

- Removed `/service` from the palette: the systemd/launchd unit is installed automatically on
  headless start-up, it is not a TUI action.

## [2.5.4] - 2026-12-09

### Changed

- Removed the remaining single-purpose verbs from the palette: `/run` (one worker round) and
  `/mode` (freeze/free); `/plan` was already gone. They stay on the CLI.

## [2.5.3] - 2026-12-09

### Changed

- The palette now lists only commands that work without a long argument list: views, card actions,
  `/limit`, `/pause`, `/resume`, `/archive`, and the short verbs `tasks`, `supervise`,
  `service`, `run`, `mode`, `anomalies`, `doctor`, `watch`. Multi-argument verbs
  (`sync`, `nodes`, `plan`, `gc`, `lesson`, `guard`, `release`, `renew`, `verdict`,
  `commit`, `intervene`, `review`, `roles`) stay on the CLI.

## [2.5.2] - 2026-12-09

### Changed

- Removed `/init`, `/recall` and `/stats` from the palette: `hive` already initialises the
  repository on first run, and the other two had no user-facing purpose.

## [2.5.1] - 2026-12-09

### Added

- **Slash-command palette.** Typing `/` opens a filtered menu with a one-line description per
  command (arrows scroll, tab/enter completes, escape closes). It covers the daily panel actions —
  `/add`, `/claim`, `/done`, `/fail`, `/retry`, `/rm` by id or unique title fragment, `/limit`
  (writes `.hive/limits.json`), `/pause`/`/resume` (the marker the supervisor reads) and
  `/archive` — plus a passthrough for `tasks`, `intervene`, `review`, `anomalies`, `supervise`,
  `service`, `run`, `plan`, `gc`, `lesson`, `mode`, `guard`, `release`, `renew`, `verdict`,
  `recall`, `commit`, `stats`, `doctor`, `sync`, `nodes`, `watch`, `roles` and `init`.
- **First-run executor gate.** Before the full-screen UI starts, the TUI searches
  `.hive/adapters.json`, `HIVE_*_BIN`, `PATH`, `~/.local/bin`, and the npm `-g`/bun/pnpm/homebrew
  prefixes. If no executor exists it offers to install claude/codex/dsh or to point at an existing
  binary, then persists the result; it never opens the queen without one. `/install` is gone.

### Changed

- The top bar mirrors the DSH panel: repo, supervisor state, task total, oldest pending card, the
  release badge, executor and anomaly count, with low-value segments dropped on narrow terminals.
- The board renders as four kanban lanes with the panel's frozen order and labels
  (`pending`, `In progress`, `done`, `failed` / 待办, 进行中, 已完成, 失败), cards show only the
  task name, and the preview keeps about 2/5 of the window (min 5–7 rows, max 20).
- `esc` leaves the full-board view.
- Task ids never appear in the user-facing TUI; the queen refers to cards by title.

### Fixed

- Stable geometry: the minimum board height, zero-width handling for combining marks/emoji
  modifiers, and a clear-on-resize repaint keep the lane rules and borders aligned at any size.
- The demo fixture is neutral (no customer project names) and the queen decides routine splits
  instead of asking permission.

## Unreleased

### Added

- **Token discipline (contract, zh reference, worker contract, skill).** Eight executable rules:
  (1) one task per worker, done = stop; (2) locate with grep/glob/symbol first, then read the
  matching range only — never whole files; (3) output only the patch, conclusion or commands —
  no code restating, long explanations or repeated plans; (4) lessons by scope, top-3 only;
  (5) announcements incremental (`hive_events after=…`) — no full re-read; (6) keep the prompt
  prefix stable (one task = one role/skill/toolset, no mid-task switching); (7) model/effort by
  complexity — mechanical work `none`/`off` (no thinking), ordinary implementation `low`,
  complex non-architecture work `high`, architecture design/arbitration/hard problems `max`
  (sparingly), `medium` only with provider support and a real middle need, unset = `low` (never
  default `high`); the queen also adjusts herself with
  `hive_set_model(provider, model, reasoningEffort)` (next step takes effect): `max` before
  design/arbitration, `low` for routine scheduling — only herself, never a worker, and reports
  honestly when the tool is unavailable; (8) compact at the threshold
  (decisions/changes/unfinished first, drop raw tool output). The English contract stays inside
  the injected-prompt budget: **25,990** rendered characters, no truncation.

### Documentation

- New `docs/OPERATIONS.md` collects day-two operations: lesson experience counters and `hive lesson record`/`stale` decay (list-only, reviewed, never auto-deleted), `hive gc --archive` (archive conditions, claimed refusal, write-once batch refs, `archive-index`, event rotation, idempotency) and read-only cross-repository watches (`.hive/watch.json`, green-gate trigger, dedupe, read-only boundary). README only gains a short "Day-two operations" section, a `.hive/watch.json` row in the command table and links to the new page. The page also covers the archive ref cleanup (`git update-ref -d` for run/lease/board refs, `git pack-refs --all --prune`, warnings-only), git rerere (enabled by `hive init`, same-conflict reuse, never autoupdate) and opt-in pre-commit task-scope enforcement (`HIVE_TASK_ID`/`HIVE_TASK_SCOPE`, directory/`*/**` patterns, `.hive/` + `HIVE_SCOPE_ALLOW` exemptions, `HIVE_SCOPE_ENFORCE=0`, fail-open, exit 1 on an out-of-scope path). The README overview names merge-on-commit's dirty check (staged conflict markers/whitespace and untracked junk refused before any merge). The README's **Token discipline** section and OPERATIONS describe the honest cost (history resend grows with the square of the turn count; tool output and repeated injection add on top; no savings numbers), the eight disciplines, and the runtime vocabulary: DeepSeek exposes `off`/`low`/`high`/`max`, and Hive's `none` reads as `off` while `medium` reads as `high`. Model/effort hints are capability-gated by the host's subagent model-selection switch and its authorized list; switch off, unauthorized or unsupported → the worker inherits the parent, the run record records the capability gap, and the task never fails. Subagents inherit the parent by default (a thinking parent can still have `off`/`low` workers), and the queen adjusts only herself with `hive_set_model(provider, model, reasoningEffort)` (next step, self-only, honest when unavailable). No savings percentages are claimed.

## [2.5.0] - 2026-12-09

### Added

- **Queen TUI.** A terminal console for the queen with four parts: the board view, the
  chat view, the input line and the adapter layer. It renders the live task board, talks
  to the queen, accepts slash commands instead of bare keys, and sets or installs a
  missing adapter. The status line truncates with a reserved ellipsis and the monitor
  reuses the detected adapter.
- **Queen transport with a PATH shim.** The queen process talks to the host through a
  transport that also installs a PATH shim, so the tools the queen invokes resolve to
  the running checkout instead of whatever happens to be first on PATH.
- **Embedded supervisor loop.** The resident supervisor runs inside the queen instead of
  as a separate process, dispatching rounds, backoff/pause state and health without an
  extra daemon.
- **`hive mcp` and the `intervene`, `anomalies` and `supervise` verbs.**
  `hive mcp` exposes the Hive tool surface over MCP; `intervene` records a queen
  decision on a stuck task, `anomalies` reads the supervisor anomaly digest, and
  `supervise` drives the one-shot gate-aware round.
- **Portable init bindings.** The init bindings are portable: `hive init` writes
  bindings that do not depend on this checkout's absolute paths.

### Changed

- Dependencies: `hive-tasks` is now `^1.16.0` and `hive-runner` is now `^1.6.0`
  (`hive-consensus` is unchanged).

## [2.4.1] - 2026-12-08

### Documentation

- Terminology unified on "task": docs, contracts and examples no longer say card
  (historical CHANGELOG entries are untouched). No code or behavior change.
### Published

- npm: `@d86e/hive@2.4.1` on 2026-12-08.

## [2.4.0] - 2026-12-08

### Added

- **`hive watch`** manages the read-only cross-repository subscriptions in
  `.hive/watch.json`: `hive watch list [--json]`, `hive watch add --name NAME --repo /path
  --ref REF --paths a,b [--create-tasks] [--force]` and `hive watch rm --name NAME`. `add`
  validates that `--repo` is a git repository, requires at least one `--paths` entry and
  refuses a duplicate `--name` unless `--force` replaces the entry; unknown fields in the
  file (top level and per watch) are preserved. Watches stay read-only: the watched
  repository is never written.

### Documentation

- README (en + zh) command table gains `hive watch`; `docs/OPERATIONS.md` documents the CLI
  next to the existing watch format and green-gate trigger.

### Tests

- `test/watch.test.mjs`: add/list/rm round trip, validation of the target git repo and
  non-empty paths, duplicate name and `--force`, preservation of unknown fields, JSON
  output, and the clear error outside a git repository.

### Published

- npm: `@d86e/hive@2.4.0` on 2026-12-08.

## [2.3.2] - 2026-12-08

### Documentation

- Says explicitly that the queen splits work, decides scope, reads only what is needed
  and picks effort levels **automatically** — the user does not have to ask for it,
  and the user only provides the goal and the acceptance criteria.
- No code change; the contract/docs wording is updated only.
### Published

- npm: `@d86e/hive@2.3.2` on 2026-12-08.

## [2.3.1] - 2026-12-08

### Documentation

- Clarified the token-discipline paragraph: the queen is responsible for splitting
  work, deciding scope, reading only the needed files, and choosing effort levels;
  the user only provides the goal and the acceptance criteria.
- No code change; the contract wording is updated only.
### Published

- npm: `@d86e/hive@2.3.1` on 2026-12-08.

## [2.3.0] - 2026-12-08

### Added

- **Token discipline contract.** The queen contract now states the token rules
  explicitly: pick the cheapest capable route, keep prompts small, verify a child route
  post-dispatch, and never spend tokens on restating facts already on the board.
- **`hive_set_model` self-adjust** for the next step: the queen can lower/raise her own
  model for the next step only (never another session), and tasks can carry optional
  effort/model reasoning hints.
- `docs/OPERATIONS.md` gains the token discipline overview and the operations details
  (cost per node, post-dispatch child-route verification, effort policy).

### Documentation

- README (en/zh-CN) and SPEC describe the token discipline and the effort/model hints
  with their limits; no behavior change outside the contract text.

### Tests

- All hive tests (50) and the 8-test e2e suite pass.
### Published

- npm: `@d86e/hive@2.3.0` on 2026-12-08.

## [2.2.0] - 2026-12-07

### Added

- **`hive init` enables git rerere** (plain, `--stealth` and `--force`): it sets
  `git config --local rerere.enabled true` idempotently. `rerere.autoupdate` is never set,
  so a reused resolution is never staged silently. rerere records each conflict's pre-image
  and post-image fingerprints with its resolution and fills the same conflict in
  automatically next time.
- **`hive doctor` reports the rerere state** next to the existing checks.
- **`hive init` fails clearly outside a git repository**: it exits 1 with
  "not inside a git repository; run git init first" before writing anything.

### Documentation

- README (en + zh): new "Conflict reuse (git rerere)" / "冲突复用（git rerere）" subsection
  after mechanical conflict recovery — it records conflict pre/post fingerprints and the
  resolution, fills repeated conflicts in automatically, and complements rather than
  replaces merge-on-commit's mechanical recovery. SPEC §2 init and §6 doctor are aligned.

### Tests

- `hive init` sets `rerere.enabled=true`, never sets `rerere.autoupdate`, and leaves every
  other local git config untouched across plain, repeated and `--force` init; a non-git
  directory exits 1 before writing anything; `hive doctor` shows warn/ok for rerere.

## [2.1.0] - 2026-12-07

### Added

- **`hive gc`** routes to hive-tasks: `hive gc --archive [--before ISO]` /
  `--keep-events-mb N` and `hive gc --list` are forwarded unchanged, so the umbrella only
  routes and hive-tasks owns archiving or trimming local state.
- **`hive lesson record|stale`** route to hive-consensus alongside `add`/`list`, so the
  shared lesson memory can be curated from the umbrella CLI.
- **Human-readable missing-binary errors.** When a routed core cannot be spawned, `hive`
  now prints that the package is not installed or not on PATH, names the
  `npm i -g <package>` install and the matching `HIVE_*_BIN` override, and exits 127
  instead of surfacing a raw spawn error.

### Documentation

- README (en + zh): a new "Why not semantic-aware merging (AST merge) yet" subsection after the
  layered merge train says why a real AST merge is research-grade (unreliable function-body
  intent, silent semantic errors, lossless CST + reprinting, per-language coverage, pre-commit
  latency, parser dependency maintenance), and states the current choice: import union +
  repository formatter renormalization + the layered merge train + conflict markers as the
  fallback, recovering only provably safe mechanical conflicts so mis-merge risk stays near
  zero. No performance numbers are claimed.
- README (en + zh): the merge train section is upgraded to "Layered merge train": in a pnpm
  workspace (`pnpm-workspace.yaml` plus package names) `--layer module` is the default, commits
  are grouped by workspace package, each batch is cherry-picked and only its package is tested
  with `pnpm --filter <pkg>... test`, and a failing batch is rolled back as a unit without
  touching the other batches. Cross-package commits are their own conservative batch, root-only
  commits become a `(root)` batch whose tests are reported as skipped, and `--layer commit`
  keeps the original per-commit behavior. Existing limits are unchanged.
- README (en + zh) and `merge-on-commit`'s README: conflict resolution is described as the
  upgrade from a direct three-way merge to automatic recovery — import union plus the
  repository's own formatter, then a `git merge-file` retry; a fully recovered commit is
  recorded as `Merged-Stale`, and only remaining hunks keep `Merge-Conflict` markers. The
  limits are explicit: single-line imports only, multi-line imports are left for a human, and
  conflict-free paths are never formatted or rewritten.
- Stealth is documented in the README section `## Stealth: use Hive in someone else's
  repository` (en + zh) and SPEC §2: `hive init --stealth` works in mode A and mode B, and
  writes **only `.git/info/exclude`** (a local, never-committed file), **never creates,
  edits or appends to `.gitignore`** — upstream ignore rules stay byte-identical — and
  **never modifies tracked files** (a tracked `AGENTS.md` / `.claude/settings.json` is
  skipped and reported as `skipped`).
- README (en + zh): distributed work is documented in
  `## Distributed capability: breaking the single-machine ceiling`. The section states that
  mode A and mode B can both act as workers, lists the single-machine ceilings first, then
  covers `### Hub-and-spoke` and `### Federated mode (future)`; the command table, Limits,
  SPEC §7 and `docs/DISTRIBUTED.md` are aligned.
- README (en + zh): the distributed capability section opens with "Where one machine tops out" — CPU/memory, live sessions, token cost, one working directory (write collisions, guard, merge pressure, `index.lock`/ref CAS), shared test ports/databases, one `node_modules`/pnpm store, and growing event/run records — then shows how hub-and-spoke eases each item (per-machine checkout and dependencies, spread CPU/tests, hub-only task writes, lease recovery) and what it does not fix (sync latency and the hub as a single point); worker token cost is per node — each node configures its own model, provider, key and context window — and only the queen's own model context applies to her. No performance numbers are claimed.
- README (en + zh): new capability subsections for merge-on-commit 1.1 — "Automatic recovery of mechanical conflicts" (import union, the repository's own formatter, merge retry, markers on failure, zero new dependencies, fail open) and the merge train (now the "Layered merge train": `moc train --onto <ref> --range <a..b>`, temporary worktree, eject-and-continue, fast-forward, limits); the command table gains `moc train` / `merge-train` and the ecosystem row names both capabilities.

### Tests

- Routing tests cover `hive gc --archive` / `--list` and `hive lesson record` / `stale`
  argument pass-through; a missing `HIVE_TASKS_BIN` exits 127 with the install hint; the
  top-level help lists the new routes.

### Published

- npm: `@d86e/hive@2.2.0` on 2026-12-08.

## [2.0.5] - 2026-12-07

### Documentation

- README (en/zh-CN) upgrades the merge-train guidance to the layered merge train: it
  explains `--layer module` batching by pnpm workspace package, batch acceptance and
  ejecting only the failing batch, with the recommended workflow.
- Documents why an AST merge is not attempted yet (semantic-preserving renames and
  formatting would need parser-level equivalence); no code or behavior change.
### Published

- npm: `@d86e/hive@2.0.5` on 2026-12-07.

## [2.0.4] - 2026-12-07

### Documentation

- README/SPEC/contracts: `init --stealth` is documented as writing only
  `.git/info/exclude`; the upstream `.gitignore` is never modified.
- Distributed work is described as a capability (hub-and-spoke over SSH), and worker
  token cost is per node, not a shared budget — the shared-budget wording is gone.
- Conflict recovery is documented as an upgrade from a direct three-way merge (the
  hook retries with import unions and re-normalization before falling back).
- Removed meta mode narration from the docs; no code or behavior change in this
  release.
### Published

- npm: `@d86e/hive@2.0.4` on 2026-12-07.

## [2.0.3] - 2026-12-07

### Added

- **Distributed Hive (hub-and-spoke) over plain SSH.** `hive sync init --role hub|worker
  --remote <ssh> [--name NAME]`, `hive sync once` (force-with-lease CAS; a rejected
  push exits 2 with a re-read hint) and `hive sync loop`; the hub is the only writer
  of task definitions and workers push lease/board/run refs — no heartbeat ref.
- **`hive nodes list [--json]`** derives nodes from lease/board refs: online while a
  node holds an unexpired lease, plus current task, last activity and running count.
- **`hive init --stealth`** installs entirely locally in a repository you do not own:
  everything is listed in `.git/info/exclude`, `.gitignore` is never touched, tracked
  files are never modified (skipped and reported), and the guard hook moves to
  `.claude/settings.local.json`.
- `docs/DISTRIBUTED.md`, README (en/zh-CN) and SPEC §7 document the model, the
  single-machine ceilings and the federated mode as a future direction.

### Tests

- `hive sync`/`hive nodes`/stealth init coverage (45 tests) plus the 8-test e2e suite.
### Published

- npm: `@d86e/hive@2.0.3` on 2026-12-07.

## [2.0.0] - 2026-12-07

### Added

- **Distributed Hive over plain SSH (hub-and-spoke).** `hive sync init --role hub|worker
  --remote <ssh> [--name NAME]` writes `.hive/sync.json`; `hive sync once` fetches
  `refs/hive/v1/*` and pushes local refs with `--force-with-lease` CAS, and
  `hive sync loop` repeats it in the foreground. The hub is the only writer of task
  definitions; workers push lease/board/run refs. No heartbeat ref by design.
- **`hive nodes list [--json]`** derives nodes from lease/board refs: online while a
  node holds an unexpired lease, plus current task, last activity and running count.
- **`hive init --stealth`** installs fully locally in a repository you do not own: the only
  ignore file it writes is `.git/info/exclude` — it never creates, edits or appends to
  `.gitignore` — tracked files are never modified and are reported as skipped, and the
  guard hook moves to `.claude/settings.local.json`.
- `docs/DISTRIBUTED.md`, README (en/zh-CN) distributed sections and SPEC §7 document the
  model, the single-machine ceilings and the federated mode as a future direction.

### Tests

- `hive sync` config/unreachable remote, hub task-definition push and worker adoption,
  lease-derived online/offline nodes, force-with-lease rejection (exit 2 + re-read hint),
  sync loop, and stealth init; 38 tests + 8 e2e pass.
### Published

- npm: `@d86e/hive@2.0.0` on 2026-12-07.

## [1.7.0] - 2026-12-07

### Added

- **`hive sync` — hub-and-spoke distributed Hive (one hub + headless workers) over plain SSH.**
  `hive sync init --role hub|worker --remote <ssh> [--name NAME]` writes `.hive/sync.json`;
  `hive sync once` fetches `refs/hive/v1/*` and pushes local refs with
  `--force-with-lease` CAS (a rejected push exits 2 with a re-read hint); `hive sync loop
  [--interval SECONDS]` repeats it in the foreground. The hub is the only writer of task
  definitions (`tasks`, `mode`); workers push lease/board/run refs. There is no node ref
  and no heartbeat.
- **`hive nodes list [--json]`** derives nodes from `refs/hive/v1/lease` and `board`:
  online while the node holds an unexpired lease, plus current task, last activity and the
  running-task count. Presence is lease-derived by design — no background process.
- Design notes in `docs/DISTRIBUTED.md` (updated to remove the heartbeat) and English /
  Chinese distributed sections in the READMEs plus SPEC §7; the federated mode (federated
  queens) is recorded as a future direction with its extra requirements.

### Tests

- `test/sync.test.mjs`: config validation and unreachable remote, duplicate online node
  name, hub push + worker adoption of task definitions, lease/board-derived online and
  offline nodes with running tasks, force-with-lease push rejection (exit 2 + re-read hint),
  missing config, and the foreground sync loop.

## [1.6.0] - 2026-12-07

### Added

- **`hive init --stealth` — full Hive in a repository you do not own, with zero upstream
  pollution.** The only ignore file it writes is `.git/info/exclude` (a local, never
  committed file listing `.hive/`, `.claude/settings.local.json`, a local `AGENTS.md`); it
  never creates, edits or appends to `.gitignore`, and `git status` stays clean. Tracked
  files are never modified: a tracked
  `AGENTS.md` or `.claude/settings.json` is skipped and printed as `skipped`. The guard hook
  moves to `.claude/settings.local.json` (git hooks still go to `.git/hooks`), and roles, the
  queen skill and lessons stay under `.hive/` (`.hive/skills/hive-queen/SKILL.md`). The
  install shares one code path with the normal init; `--stealth` only changes the write
  locations and the tracked-file skip rules. The output prints the `excluded` and
  `skipped` lists, and `--stealth` outside a git repository exits 1.

### Tests

- Stealth init: `.git/info/exclude` contents with user lines preserved and a single
  idempotent block, tracked `AGENTS.md` / `.claude/settings.json` untouched and reported as
  skipped, the local guard hook, a clean `git status`, generated untracked files ignored via
  `git check-ignore`, the `.hive/` skill location, and the non-git exit code.

### Published

- npm: `@d86e/hive@1.6.0` on 2026-12-07.

## [1.5.1] - 2026-12-06

### Fixed

- **Concurrency: the human sets the cap, the queen runs at the cap by default.** The per-role
  maximum (cap) belongs to the human and the queen never changes it. **`runtime = cap` is the
  normal state** — allocate at or near the cap by default. The runtime may be lowered **only**
  for a real, specific reason (a concrete file-overlap conflict or resource pressure); the queen
  states that reason and the recovery condition, and returns to the cap immediately once the
  pressure is relieved or a backlog builds — never staying well below the cap long-term. A vague
  "speed up dispatch" request still wakes dispatch (`run-round` / `resume`) and creates/orders
  tasks instead of touching concurrency; if the runtime has no runtime-concurrency knob the queen
  reports the gap rather than touching the cap.
- Added to the English/Chinese contracts (hard boundary, responsibility matrix, ordering and ops
  guidance), the `hive-queen` skill and `docs/QUEEN.md` (ops bullet + limits row + concurrency
  rules).

### Changed

- **Contract compacted for the injected-prompt budget.** The English queen contract was reduced
  from ~29.8k to ~23.3k characters (rendered prompt: **25,816** chars, no truncation) by merging
  adjacent sections and removing duplicated explanations, duplicate examples and repeated
  restatements — every hard boundary, duty, concurrency rule, checkpoint/pause/exit/naming/tool-
  boundary/repository-scope rule is preserved verbatim in meaning. Examples are reduced to one
  essential case per kind.

### Tests

- `hive init` regression assertions cover the cap/runtime split, "runtime = cap is the normal
  state", lowering only for real pressure with a recovery condition, the return-to-cap rule and
  the speed-up-does-not-change-concurrency rule in both contracts and the skill; assertions were
  realigned with the compact wording without weakening coverage.

### Published

- npm: `@d86e/hive@1.5.1` on 2026-12-06.

## [1.5.0] - 2026-12-06

### Added

- **Product-level proactivity.** The queen's contract now demands product outcomes, not green
  tests:
  - every done task gets a **product-level review** — real usability (a user can complete the
    flow end-to-end), conflicts with other delivered work, over-engineering, architecture and
    conventions fit — on top of the acceptance command; a fail reopens the task with concrete
    findings or creates fix tasks, and **"tests are green" never passes a task**;
  - every checkpoint (queue drained / round finished / idle patrol) additionally runs a
    **product & architecture health pass**: architecture consistency, user/industry usability,
    a sample re-review of 1–3 recently done tasks, and the next improvement batch — an empty
    queue must yield improvement tasks or evidence that none is justified;
  - **"done" is defined as product-usable and consistent**, not "code committed + tests green";
  - **every ~5 done tasks** a whole-product review produces an ADR or an improvement list and
    the tasks for the gaps, with what was compared and the evidence.
- Added to the English/Chinese contracts (checkpoint section, review section, responsibility
  matrix rows), the `hive-queen` skill and `docs/QUEEN.md` (§4.1 + §5.6).

### Tests

- `hive init` regression assertions cover the checkpoint health pass, the empty-queue
  improvement rule, the product-level done definition, the per-task review criteria and the
  ~5-task whole-product review in both contracts and the skill.

## [1.4.7] - 2026-12-06

### Fixed

- **Concurrency limits are a human decision.** The queen must not change `limits` on her own:
  `hive_ops action=limits` / `hive_supervisor_control action=limits` are allowed only when the
  human explicitly asks **and gives the numbers**. A vague "speed up dispatch" request must not
  change limits — the queen wakes dispatch (`run-round` / `resume`) and creates/orders tasks
  instead; if she believes the limits should change she states the evidence and the exact proposed
  numbers and waits for confirmation. Added to the English/Chinese contracts and the
  `hive-queen` skill (hard boundary + ops guidance + matrix/ordering wording).

### Tests

- `hive init` regression assertions cover the explicit-request-with-numbers rule, the
  "speed up never changes limits" rule and the run-round/resume alternative in both contracts and
  the skill.

### Published

- npm: `@d86e/hive@1.4.7` on 2026-12-06.

## [1.4.6] - 2026-12-06

### Fixed

- **Paused means stopped.** When the repository is paused (`state: "paused"` or an
  auto-pause) the queen does nothing on her own — no task creation/splitting/editing, no
  patrol or triage, no `hive_ops`, no rounds — and only answers direct human questions.
  Pause is a full stop, not a freeze with a "fix" exception; work resumes only after the
  repository is resumed. The Chinese contract and the `hive-queen` skill now state this
  explicitly (the English wording landed with 1.4.5).

### Tests

- All hive tests and the end-to-end suite pass.

### Published

- npm: `@d86e/hive@1.4.6` on 2026-12-06.

## [1.4.5] - 2026-12-06

### Added

- `hive events` routes to the hive-consensus `events` subcommand (including prune with
  backup and dry-run): the umbrella binary aliases the sibling command instead of
  leaving users to find the hive-consensus binary themselves.
### Tests

- All hive tests and the end-to-end suite pass.
### Published

- npm: `@d86e/hive@1.4.5` on 2026-12-06.

## [1.4.4] - 2026-12-05

### Fixed

- **`hive init --force` refreshes the built-in contracts.** An existing repository kept the
  old `queen.md` after the card→task terminology fix, so the queen kept reading stale wording.
  `--force` now rewrites the built-in contracts (queen / coder / tester / worker and the
  `queen.zh-CN.md` reference) from the templates; a plain `init` still keeps them, and custom
  role files or roles.yaml entries are never rewritten.

### Tests

- `hive init --force` assertions: the built-in contracts and zh reference are rewritten from
  the templates, custom role files are preserved, and roles.yaml custom entries survive the
  backfill.

### Published

- npm: `@d86e/hive@1.4.4` on 2026-12-05.

## [1.4.3] - 2026-12-05

### Fixed

- **Terminology: always "task", never "card"/"卡".** Contract, skill and QUEEN docs no longer
  say 拆卡 / 该卡 / 替代卡 / 建卡 or "the card"/"service card": the Chinese text now says
  拆分任务 / 该任务 / 替代任务 / 建任务, and the English prose says task/tasks. A queen that says
  "已建卡" was following the old wording — removing it keeps the user-facing language on tasks.
- Remaining English `card` occurrences are code identifiers only: the `hive_tasks`/
  `hive_intervene`/`hive_arch_review` argument `card=` / `cards=` and the `card-failed`/
  `card-timeout` event names (they cannot be renamed without breaking the CLI).

### Tests

- `hive init` regression assertions: the generated Chinese contract and skill contain no 卡
  character, and the English contract/skill contain no user-facing card/cards (the `card=`
  argument form is excluded).

### Published

- npm: `@d86e/hive@1.4.3` on 2026-12-05.

## [1.4.2] - 2026-12-05

### Fixed

- **Role-example correction.** `worker` becomes a built-in role in `hive init`, so the
  contract/skill example for "never invent an undefined role" now uses `helper` (a genuinely
  undefined role name) instead of `worker`. No behavioural change to the role rule itself:
  check `hive_roles action=list` and `hive_roles action=add` a missing role before creating
  tasks.

- **`worker` is a built-in role and built-ins are protected.** `hive init` now
  creates four built-in roles (queen / coder / tester / worker); `hive roles rm` refuses
  to remove a built-in, `hive roles list` marks them, and `hive init --force` only
  fills in missing files instead of overwriting an edited contract.

### Tests

- Regression assertions updated to the new `helper` example.

### Published

- npm: `@d86e/hive@1.4.2` on 2026-12-05.

## [1.4.1] - 2026-12-05

### Fixed

- **Role validity when creating tasks.** The queen must use only roles defined in
  `.hive/roles.yaml`: check `hive_roles action=list` first, and when no suitable role exists
  `hive_roles action=add name=<role> …` before creating the task. Inventing an undefined role
  such as `worker` is forbidden — an unknown role silently falls back to defaults, so the
  user's per-role concurrency limit, role contract and adapter configuration stop applying.
- Added to the English/Chinese contracts (fine-grained splitting rule 8 + "work becomes a
  task" bullet + service-card role note), the `hive-queen` skill (rule + service-card note)
  and `docs/QUEEN.md`; stale "roles like ops/coder/tester" examples were replaced with
  "a role defined in `.hive/roles.yaml`".

### Tests

- `hive init` regression assertions cover the role-existence rule, the `hive_roles
  action=list`/`action=add` sequence and the undefined-`worker` ban in both contracts and
  the skill.

## [1.4.0] - 2026-12-05

### Added

- **Service contract aligned with dsh-hive-runner 1.0.17.** The queen's contracts now
  document the real long-running-service mechanism: `.hive/services.yaml` is the only
  allowlist (`name`, `command`, `port`, optional 127.0.0.1 `health`, default
  `http://127.0.0.1:<port>`; no shell metacharacters or file-mutating commands); when a
  declared port is down the patrol creates or reopens a `service` task with the real shape
  (title `Restart service <name>`, role `service`, tags `service` + `service:<name>`, empty
  scope, acceptance `curl -sf <health> >/dev/null`); the worker starts the declared command
  detached with `setsid nohup … >> .hive/services/<name>.log 2>&1 &` and writes
  `.hive/services/<name>.json` (PID/port); the patrol emits `service_down` once per outage
  and reopens the failed service task on every patrol until the port answers (no numeric retry
  cap — pause the repo, supersede/remove the card, or escalate after 3 interventions), and
  `service_started` on recovery.
- **`hive_ops` action list** documented: `status`, `pause`, `resume`, `limits`,
  `run-round`, `health`, `diagnose` (read-only git status/log/diff/show, ls, curl 127.0.0.1,
  lsof + `.hive/ops.yaml`; 120 s / 64 KiB), `test`/`typecheck`/`build` (fixed
  `pnpm <script>`), `services`; `dev`/`serve`/`watch` are rejected by `hive_ops` by design.
- Copied a ready-to-paste YAML example and service-task example into the contracts and the
  `hive-queen` skill; added `docs/QUEEN.md` §1.5 (services + hive_ops) and removed every
  remaining "panel/host starts it" wording.

### Tests

- `hive init` regression assertions cover the service-task ownership/shape, the YAML fields,
  `service_down`/`service_started`, `setsid`/`nohup` and the `hive_ops` action list in both
  contracts and the skill.

### Published

- npm: `@d86e/hive@1.4.0` on 2026-12-05.

## [1.3.1] - 2026-12-05

### Fixed

- **Long-running services are started by a `service` task, not by the human and not by the
  queen.** The contract now says: declare the start command in `.hive/services.yaml`, create a
  `service` task whose acceptance is a port/health check, and let the supervisor dispatch a
  worker that starts it with `setsid`/`nohup` and keeps it supervised. If the service drops
  offline the supervisor reopens the service task automatically; the queen only declares the
  service, watches its status and reopens it when needed. Replaced the previous "started by the
  panel/host or an ops task" wording in the English/Chinese contracts, the `hive-queen` skill
  and `docs/QUEEN.md`.

### Tests

- `hive init` regression assertions cover the service-task ownership, `.hive/services.yaml`,
  the `setsid`/`nohup` launcher and the automatic reopen in both contracts and the skill.

### Published

- npm: `@d86e/hive@1.3.1` on 2026-12-05.

## [1.3.0] - 2026-12-05

### Added

- **Never hand work back to the human.** The queen is the swarm's operator, not the human's
  dispatcher: she never writes "please run X", "you start the service", "type /queen off and
  then I will …" or any checklist of commands for the human. Ops she can perform herself go
  through `hive_ops` (pause/resume/limits, round starts, health checks, environment
  diagnostics); work that needs doing becomes a fine-grained task for a worker and the
  supervisor dispatches it; a missing capability is reported as a gap with a concrete
  alternative. Pushing work onto the human is a failure of this role.
- **Long-running services are not an agent's job.** `dev`/`serve`, watchers and daemons are
  started by the panel/host or by a dedicated ops task; the queen states which one applies and
  never tells the human to run the command.
- Added to the English/Chinese contracts (new section + hard-boundary bullet), the
  `hive-queen` skill (with a Chinese summary) and `docs/QUEEN.md` (§1.4).

### Tests

- `hive init` regression assertions cover the no-human-work rule, the `hive_ops` route, the
  long-running-service ownership and the gap-reporting requirement in both contracts and the
  skill.

## [1.2.2] - 2026-12-05

### Fixed

- **Task-title convention.** A task title now states only the goal result: at most 40 characters,
  starting with a verb or a deliverable, and never carrying the repository name, a stage prefix
  or a number (`channels/H10: …` is wrong — the *id* carries the number). Added to the
  English/Chinese contracts (fine-grained splitting rules) and the `hive-queen` skill (with a
  Chinese summary).

### Tests

- `hive init` regression assertions cover the result-only title, the 40-character limit, the
  verb/deliverable start and "the id carries the number" in both contracts and the skill.

### Published

- npm: `@d86e/hive@1.2.2` on 2026-12-05.

## [1.2.1] - 2026-12-05

### Fixed

- **Repository scope in the queen contract.** The queen is now explicitly scoped to exactly
  one repository — the one the session was initialised in. She handles only that repository's
  checkpoints, anomalies, tasks and reports; a digest, event or board entry naming another
  repository is ignored (and the human told when it matters), never read, changed, supervised or
  reported as her own, and no `hive_*` call is made against a foreign repository.
- Added to the English/Chinese contracts (supervision section + hard boundary), the
  `hive-queen` skill (hard boundary) and `docs/QUEEN.md` (§1.3 仓库范围).

### Tests

- `hive init` regression assertions cover the repository-scope rule in both contracts and the
  skill.

### Published

- npm: `@d86e/hive@1.2.1` on 2026-12-05.

## [1.2.0] - 2026-12-05

### Added

- **Continuous progress on every checkpoint.** A checkpoint — ready queue drained, a round or
  stage finished, a worker finished, an idle patrol, supervisor idle — is now an assessment
  prompt in the queen contract, never the end of the work:
  1. assess goal attainment against the original goal + done tasks (what is delivered, what is
     missing);
  2. not attained → split the next batch of fine-grained tasks for the missing part (no
     repeated done tasks, state which part of the goal it addresses);
  3. failed tasks → triage first (reopen with guidance / split / supersede + replacement task);
  4. attained → architecture review + test-gate check, summarize the evidence and ask the human
     to confirm the release (the queen never releases on her own);
  5. **never wait silently** — an empty queue means create the next batch, finish the failed
     triage, or report the completion/release question explicitly.
- Added to the English/Chinese contracts (new section + responsibility-matrix row), the
  `hive-queen` skill (step list + Chinese summary), `docs/QUEEN.md` (matrix row 4 + §5.6) and
  the READMEs.

### Tests

- `hive init` regression assertions cover the checkpoint section, "never wait silently", the
  goal-attainment / next-batch / failed-first / review-and-confirm steps in both contracts and
  the skill.

### Published

- npm: `@d86e/hive@1.2.0` on 2026-12-05.

## [1.1.1] - 2026-12-05

### Fixed

- **Hard tool boundary in the queen contract.** The queen may now only read with
  `read`/`grep`/`glob`/`web_*` and change tasks/state with the `hive_*` tools; `write`,
  `edit`, `apply_patch`, `bash`, `cua` and every other file-modifying or command-executing
  tool are forbidden (on top of the existing subagent ban). Added to the English/Chinese
  contracts, the `hive-queen` skill, `docs/QUEEN.md` (allow/forbid table), README (en + zh)
  and SPEC.
- **`claim` is a worker action.** The contract states explicitly that the queen must never
  run `hive-tasks claim` (or any shell command) and never `done`/`fail` a task: claiming
  and finishing belong to the supervisor and workers; she only creates and shapes tasks.
- The self-check now also covers file writes and command execution, and the tool reference
  lists the forbidden tools.

### Tests

- `hive init` regression assertions cover the tool-boundary table/phrasing, the forbidden
  tool names and the "claim is a worker action" rule in both contracts and the skill.

### Published

- npm: `@d86e/hive@1.1.1` on 2026-12-05.

## [1.1.0] - 2026-12-05

### Added

- **Conversation-intent protocol.** The queen now classifies every human message before
  acting: chitchat (brief reply, no tools), progress question (read board/status/events/run
  records and report truthfully, no tasks), goal change (goal-evolution flow), direction or
  approach discussion (options + trade-offs + recommendation, ADR/convention when it settles,
  no tasks until the human explicitly asks to execute), clarification/question (answer
  directly; ask back only for the four human-decision cases), and explicit execution request
  (create fine-grained tasks and hand them to the supervisor). Uncertain classification is
  treated as discussion; every turn ends with "I read this as X, so I did Y" so the human can
  correct it. Added to the English/Chinese contracts, the `hive-queen` skill (with a Chinese
  summary), `docs/QUEEN.md` and the READMEs.

### Fixed

- **The queen can no longer be steered into implementing the work.** The coordinator
  contract (`templates/roles/queen.md` / `queen.zh-CN.md`) and the `hive-queen` skill now
  make it a production-critical hard boundary: the queen must never call
  `subagent`/`subagent_fork`/`subagent_claude_code` or any direct execution tool, and must
  not use shell/file tools to implement the work. A goal becomes Hive tasks
  (`hive_tasks action=add`/`plan`, each with acceptance) and the supervisor dispatches
  them — a violation leaves the board empty and the swarm with nothing to do.
- Added the self-check ("am I creating a task or implementing?"), the standard action
  sequence (read board/tasks/lessons → split → return the task list → stop) and the incident
  rule (stop, create the missing tasks, report) to the contract and the skill.
- `docs/QUEEN.md` gains the implementation ban section; README (en + zh) and SPEC state the
  boundary; the injected prompt cap in `dsh-hive-panel` is raised to fit the grown contract
  (panel 1.0.2).

### Tests

- `hive init` tests assert the generated English/Chinese contracts and skill carry the ban,
  the forbidden tool names, the self-check and the standard sequence (regression guard for
  the production bug).

### Published

- npm: `@d86e/hive@1.1.0` on 2026-12-05.

## [1.0.1] - 2026-12-04

### Documentation

- README (en + zh): the closing sentence now explains why "no daemon" does not mean "not resident" — the resident work runs inside the DSH host service, state lives in git refs and survives a restart or a crash, and in-flight tasks are reclaimed through the claim TTL and re-dispatched by the watchdog.

### Published

- npm: `@d86e/hive@1.0.1` on 2026-12-04.

## [1.0.0] - 2026-12-04

### Stable

- The CLI is frozen for the 1.x line. The command names, arguments and exit codes of
  `init`, `roles list|add|rm`, `tasks add|list|show|edit|split|supersede|claim|done|fail|retry|rm`,
  `run`, `plan`, `board`, `mode`, `claim`, `guard`, `lesson`, `recall`, `verdict`,
  `commit`, `doctor`, `stats`, `panel`, `events` and the routed consensus/runner/moc
  commands no longer change; new flags may be added in a minor, a breaking change requires
  a future major. The router keeps rejecting names that are not implemented.
- Documentation is complete for the 1.x line: README (en + zh) cover both modes, the
  ecosystem map, why git refs, the control-plane comparison, the pipeline, limits and the
  role contracts; SPEC.md is the protocol reference; the CHANGELOG keeps the 0.1-0.4
  history. The generated AGENTS.md block and `templates/roles/*` remain the public
  extension point.

### Compatibility

- Node >=22.19 and hive-consensus ^1.5.0, hive-tasks ^1.9.0, hive-runner ^1.5.0,
  merge-on-commit ^1.0.28 (the umbrella installs all four).
- Upgrading from 0.4.x needs no repository migration: `hive init` is idempotent and
  rewrites the generated block in place.

### Published

- npm: `@d86e/hive@1.0.0` on 2026-12-04.

## [0.4.9] - 2026-12-04

### Documentation

- README (en + zh): the "What you get" / "结果" closing is expanded to two sentences: the whole coordination machinery stays (overlap hints, three-way merge, announcement board and collective memory, task DAG and stage chains, acceptance and review-of, dispatch and gates, per-role concurrency, lessons, queen, event trail, panel, repository sync) while what is gone is servers, queues, databases and the background daemon itself.

## [0.4.8] - 2026-12-04

### Documentation

- README (en + zh): the "What you get" / "结果" closing now spells out that lightness removes servers, queues and databases, not the layers that matter — three-way merge for concurrent writes, an announcement board and collective memory for consensus, a task DAG for dispatch, and a queen for decisions and review.

### Published

- npm: `@d86e/hive@0.4.8` on 2026-12-04.

## [0.4.7] - 2026-12-04

### Documentation

- README (en + zh): "A small footprint" / "小到可以忽略的足迹" now also covers runtime and usage lightness — one working directory for many agents (no per-agent checkout or worktree), light storage (small objects in refs, no per-agent snapshots or caches), a light environment (one checkout plus git for dev, tests and CI) and a light entry (five commands, one DSH tab, roughly ten minutes for someone who knows git) — followed by the same honest trade-off pointing at Limits.

### Published

- npm: `@d86e/hive@0.4.7` on 2026-12-04.

## [0.4.6] - 2026-12-04

### Documentation

- README (en + zh): the hero's four absences are one sentence ("No server, no database, no daemon, no SDK."), and the footprint intro restates them instead of pointing back to "the four 'no's at the top".

### Published

- npm: `@d86e/hive@0.4.6` on 2026-12-04.

## [0.4.5] - 2026-12-04

### Documentation

- README (en + zh): the hero introduces git refs in plain language (the state never appears in the working tree or `git log`, and `git add .` cannot pick it up), and the "State lives in git refs" section opens with a short "why this is better" paragraph: a clean commit history, no interference between state and code, no accidental commits or merges, and the state still travels with the repository.
- README (en + zh): the rhetorical headings became statements: "State lives in git refs", "No control plane: agents coordinate through the repository", "What Hive gives you", "A small footprint", "What keeps it small" and "Deliberately not built"; zh mirrors them one to one.

### Published

- npm: `@d86e/hive@0.4.5` on 2026-12-04.

## [0.4.4] - 2026-12-04

### Documentation

- README (en + zh): the hero now introduces git refs ("state lives in git refs, not in your working tree"), and the rhetorical headings became statements: "State lives in git refs", "No control plane: agents coordinate through the repository", "What Hive gives you", "A small footprint", "What keeps it small" and "Deliberately not built"; zh mirrors them one to one.

### Published

- npm: `@d86e/hive@0.4.4` on 2026-12-04.

## [0.4.3] - 2026-12-04

### Documentation

- README (en + zh): the "What you get" / "结果" subsection opens with one line — small, simple, short-chained, zero-ops, no black box, transparent, predictable — and explains that "no black box" means every layer lives in the same git repository and any state is one command away; the six items are now named after those words and the closing line is unchanged.

### Published

- npm: `@d86e/hive@0.4.3` on 2026-12-04.

## [0.4.2] - 2026-12-04

### Documentation

- README (en + zh) gains a "What that buys you" / "所以它有多轻" section under the hero
  line: no vector database, queue, workflow engine, migration/backup ops or second identity
  system; zero third-party runtime dependencies; one `npx` command — with the honest trade-off
  (no millisecond realtime or massive concurrency) pointing at Limits. A `What you get` /
  `结果` subsection spells out the result: git+Node only, one-layer debugging, no operations
  work, auditable/rollbackable refs, five commands to start, and a simple failure mode.
- README (en + zh): the top "what is missing" block now states the absences as facts
  (no database, queue, daemon, SDK) instead of framing them as omissions, and the
  "Why git refs" middleware line is factual too.

### Published

- npm: `@d86e/hive@0.4.2` on 2026-12-04.

## [0.4.1] - 2026-12-04

### Documentation

- README (en + zh) gains a "Why git refs" section between the control-plane critique and
  the architecture: a ref is a name for one object, `git update-ref` is a lockfile CAS, and
  Hive keeps `refs/hive/v1/tasks` as one tree plus `board/**`, `lease/**` and `mode` as
  individual refs — with two copy-paste commands to inspect them.

### Published

- npm: `@d86e/hive@0.4.1` on 2026-12-04.

## [0.4.0] - 2026-12-04

### Added

- **Goal evolution and task lifecycle in the queen contract.** `templates/roles/queen.md` /
  `queen.zh-CN.md` gain the new duties (and a full section): classify every human message as
  a goal change — add / modify / delete / narrow / widen — state the interpretation before
  acting, then adjust the task tree with `edit`/`split`/`supersede`/`rm`; plan only what
  is knowable now and keep decomposing later; evaluate the impact on running/claimed/done
  tasks (pause/abort/supersede, reopen or correction tasks); write `task_edit` /
  `task_split` / `task_supersede` and `queen_intervention` events; report what changed,
  why and which tasks were affected.
- **Autonomy rule.** Inside a confirmed goal the queen decides and acts on her own
  (splitting, editing, ordering, pausing/resuming, retrying, arch-review reject,
  superseding) and reports afterwards. Only four cases go to the human: the goal itself
  changed or is too ambiguous to judge scope; conflicting requirements with no
  self-consistent trade-off; irreversible/high-cost actions (release, repo-level data
  deletion, external publication); the same task handled three times without progress.
- `docs/QUEEN.md` gains the responsibility rows and section 5 (goal evolution, autonomy,
  tree commands, impact matrix, events); the `hive-queen` skill gains the operational
  section with concrete `hive_tasks action=edit/split/supersede` examples.
- README (en + zh): the queen table gains "Evolve the goal" and "Lifecycle" rows, documents
  the autonomy rule and the new `hive tasks` verbs.

### Changed

- Dependency floor: hive-tasks ^1.9.0 (mechanical `edit`/`split`/`supersede` and the
  superseded flag); the host-side tools live in dsh-hive-runner 0.8+.

### Tests

- `hive init` assertions cover the new contract sections in the generated English/Chinese
  contracts and the `hive-queen` skill.

### Documentation

- README polish (en + zh): the header stats now explain the shape of the project
  (5 CLIs, 1 standalone board, 2 DSH plugins), the badge row links the hive-panel CI,
  the quick start closes the loop with `npx @d86e/hive-panel --repo .`, and
  "Why not a control plane" opens with one line: no orchestrator, no queue server —
  one git repository every agent can read and write.

### Published

- npm: `@d86e/hive@0.4.0` on 2026-12-04.

## [0.3.1] - 2026-12-04

### Documentation

- README (en + zh) gains an "Ecosystem and repository responsibilities" section: the
  ASCII map of the eight repositories and the task → dispatch → announcement →
  execution → commit merge → acceptance → review → group tests → overall tests →
  release pipeline. The umbrella and the tool docs now say "task", not "card", and the
  command tables list the routes that actually work.
- README (en + zh) gains a "Why Hive" section with four short, verifiable subsections:
  optimistic concurrency (guard announces, merge-on-commit reconciles), the two modes
  (resident in DSH vs. Claude Code without a daemon), the engineering pipeline (stage
  chains, queen patrol/interventions, `gate:group` → `gate:overall` → `releaseReady`),
  and the real-git zero-mock e2e suite.
- `lesson` is routed to hive-consensus again (the router fix dropped it), so the
  AGENTS.md template and the README command table use `hive lesson add --scope ...`
  instead of calling `hive-consensus` directly; the SPEC routing table lists `lesson`
  and only rejects names that are not routed.

### Published

- npm: `@d86e/hive@0.3.1` on 2026-12-04.

## [0.3.0] - 2026-12-04

### Added

- **The queen is a coordinator, not only a planner.** `templates/roles/queen.md` is now
  the full coordinator contract with a duty/trigger/action matrix: fine-grained planning
  (one independently verifiable operation per card, mandatory acceptance, 50 cards by
  default with `0` = unlimited), ordering and throttling, a patrol loop, failure triage
  with recorded interventions, conflict handling, quality and architecture review, gate
  test orchestration, architecture/convention governance, knowledge management and
  reporting — plus the hard boundaries (no code, no commit, no claim). The Chinese
  reference is `templates/roles/queen.zh-CN.md`.
- **`hive-queen` DSH skill.** `templates/skills/hive-queen/SKILL.md` (frontmatter name +
  description) is written by `hive init` to `.dsh/skills/hive-queen/SKILL.md`, where DSH
  discovers project skills. It carries the operational checklist, command examples, the
  gate order, intervention/escalation rules and copy-paste skeletons for
  `docs/CONVENTIONS.md`, `docs/adr/README.md` and an `AGENTS.md` queen-decisions block.
- **`docs/QUEEN.md`** documents the responsibility matrix, the trigger mechanism (anomaly
  digest injection + 5-minute patrol + pending-list fallback), the gate/test orchestration,
  "what counts as a functional group", the required overall-test list and the recommended
  convention/ADR/AGENTS skeletons.
- `hive init` also writes `.hive/roles/queen.zh-CN.md` and the skill (kept unless
  `--force`, like the other scaffolds).

### Changed

- README (en + zh) gains a "What the queen does" section and describes the release
  pipeline and fine-grained planning default.

### Tests

- `hive init` tests assert the coordinator contract, the Chinese reference and the
  project skill are written, kept and rewritten with `--force`; the e2e packaging
  scenario checks the same after a packed install.

### Published

- npm: `@d86e/hive@0.3.0` on 2026-12-04.

## [0.2.4] - 2026-12-04

### Changed

- Consensus is documented as an announcement board plus collective memory: a claim
  announces the scope paths and recall reads accumulated experience, nothing blocks a
  write. README, SPEC and the AGENTS.md template describe the hive-consensus 1.5.0
  semantics.
- The AGENTS block generated by `hive init` announces the card scope and reads the
  accumulated lessons; existing checkouts re-run `hive init` to pick up the new block.
- Dependency floors: hive-consensus ^1.5.0 and hive-tasks ^1.7.0, so the umbrella routes
  to the announcement-capable tools.

### Tests

- The e2e suite accepts the announcement semantics and expects the consensus hook to use
  the npx fallback.

### Published

- npm: `@d86e/hive@0.2.4` on 2026-12-04.

## [0.2.3] - 2026-12-04

### Added

- `@d86e/hive` declares hive-consensus, hive-tasks, hive-runner and merge-on-commit as
  dependencies (not optional): `npx @d86e/hive init` now installs the four CLIs with the
  umbrella and works without a global install.
- resolveCore gained a tier before PATH: after the repository's node_modules it resolves
  the umbrella's own installed dependencies, both when npm nests them under the package
  and when it hoists them next to it in the same node_modules (the npx cache layout).
- `hive hook ...` routes to hive-consensus, so an installed git hook that finds `hive` on
  PATH (the router) reaches the consensus gate instead of exiting 2.

### Tests

- 5 unit tests for binary resolution: env override, repository node_modules, nested
  umbrella dependency, hoisted umbrella dependency (npx cache), and the PATH fallback
  (including the anti-recursion names for board and commit).
- e2e scenario 8: npm-packs all five local packages, installs the tarballs into a scratch
  project, and asserts the packaged `init` wires all three tools from its own
  node_modules with portable hooks and the full .hive scaffold.

### Published

- npm: `@d86e/hive@0.2.3` on 2026-12-04.

## [0.2.2] - 2026-12-04

### Added

- hive roles add --description TEXT: replace the placeholder under "## Contract" in the
  generated .hive/roles/<name>.md with a one-line role description. Newlines are folded to
  spaces, the text is trimmed, and more than 2000 characters is rejected; --force writes
  the new description too, while list --json keeps its shape.

### Tests

- 3 tests for the role description lifecycle: writing it, the 2000-character limit (2000
  accepted, 2001 rejected), and --force overwriting the previous description.

### Published

- npm: `@d86e/hive@0.2.2` on 2026-12-04.

## [0.2.1] - 2026-12-04

### Added

- Cross-repo acceptance suite (npm run test:e2e) over real git and the real CLI binaries:
  exclusive claim, TTL takeover, freeze, board visibility, merge-on-commit hook chaining,
  stage chains with onFail, reopen and review-of.

### Fixed

- hive init installs merge-on-commit last, so its commit hook chains the consensus hook
  instead of replacing it.
- hive commit routes to merge-on-commit's commit subcommand, and a missing binary is
  reported with exit 127 instead of a raw stack trace.

## [0.2.0] - 2026-12-04

### Added

- hive roles list|add|rm: list the roles in .hive/roles.yaml (name, adapter, model and
  whether the prompt file exists), add or update one with a generated
  .hive/roles/<name>.md contract, and remove one while keeping the contract file by
  default. Role names are validated (^[a-z][a-z0-9-]{1,31}$), --force updates an existing
  role, and comments, indentation and quoting in untouched YAML lines survive both add and
  rm. The YAML handling stays zero-dependency: a line-oriented subset parser, no YAML
  library.
- 15 tests for the roles lifecycle: add/list/rm, duplicate names, invalid names,
  idempotent --force, contract preservation, comment/quote/indent preservation, inline
  flow maps, custom prompt paths, and the git/.hive environment errors.

### Published

- npm: `@d86e/hive@0.2.0` on 2026-12-04.

## [0.1.0] - 2026-12-04

### Added

- hive init: runs moc init, hive init and hive-tasks init, then writes .hive/roles.yaml
  and the queen / coder / tester role contracts (idempotent, --force to overwrite).
- Unified routing: tasks, run, plan, commit, stats, panel, and the consensus commands
  (board, mode, claim, release, renew, verdict, learn, recall, events).
- hive doctor: checks git, HEAD, the four binaries, the task ref, roles.yaml, the hook.