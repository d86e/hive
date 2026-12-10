# Hive

[English](README.md) · [中文](README.zh-CN.md)

[![npm](https://img.shields.io/npm/v/@d86e/hive)](https://www.npmjs.com/package/@d86e/hive)
[![CI](https://github.com/d86e/hive/actions/workflows/ci.yml/badge.svg)](https://github.com/d86e/hive/actions/workflows/ci.yml)
[![dsh-plugin](https://img.shields.io/badge/dsh--plugin-4D6BFE)](https://github.com/topics/dsh-plugin)

**Several agents on one repository, with git as the state.**

Hive wires Claude Code, Codex and DeepSeek Harness into one swarm. "Lightweight" is not a slogan —
it comes from three choices:

- **State lives in git refs, not in a service.** Tasks, leases, verdicts and events are refs: a
  clone/fetch carries them, and running `hive` needs no database, queue, vector store or memory
  service — nothing to deploy, back up or migrate.
- **No new runtime; it schedules the CLIs you already have.** The executors stay claude / codex /
  dsh. Hive writes the tasks, dispatches them, judges the acceptance command and merges the commit;
  there is no agent runtime of its own and no resident control plane.
- **Concurrency comes from git, not from locks.** A claim is a lease with a TTL, conflicts go to
  git and are recovered by mechanical rules; the card state machine has four states, the task DAG
  is plain fields, and dispatch evaluates it on the spot.

So the only runtime dependency is Node's built-ins: `npx -y @d86e/hive`, clone, run — working
within three steps.

## Why Hive

Most multi-agent setups stop at one of these walls. Hive is designed to move past them without
asking you to run a platform.

| Where others stop | The advantage you get |
|---|---|
| **One agent, one task.** Throughput is capped by a single context window, and the window fills up. | **Real parallelism.** Many cards run at once; the queen plans, the loop dispatches every ready card, and a card can be as small as it deserves. |
| **A platform to operate.** A database, a queue, a vector store, an event bus, a service to keep alive. | **Zero ops.** State is git refs; the runtime is Node's built-ins plus the CLI you already have. Nothing to deploy, back up or migrate. |
| **Agents colliding in one repo.** Locks, worktrees, a copy of the repo per agent, endless merges. | **One checkout, leases.** A claim is a TTL lease, work is optimistic, and conflicts are recovered by mechanical rules instead of blocking everyone. |
| **Self-graded work.** The agent says "done" and moves on. | **Verification that counts.** A card is done only when its acceptance command passes; gates (group/overall) decide when a release is allowed. |
| **Opaque history.** You cannot tell who did what, or why. | **Auditable by default.** Tasks, leases, verdicts and events are refs; `hive events`, `git log` and the card's commit tell the whole story. |
| **Model lock-in.** The workflow only works with one vendor's agent. | **Any executor.** claude, codex or dsh; resident in DSH, taken over from Claude Code/Codex, or standalone in a terminal. |
| **A chat that forgets.** Every turn re-derives the plan. | **A queen with continuity.** One continuing session per adapter (and per card for workers), so plans and earlier attempts survive. |

Day to day that means: fewer tokens spent re-reading the same files, fewer "it said done but it
is not", a board you can actually watch, and a human still in the loop (`/task` to steer one card,
`/pause` to stop dispatch, `esc` back to the queen).

**When not to use it.** A one-file change by one agent, a repository you do not control (use
`hive init --stealth` there), or a setup that needs hard isolation between agents and multi-machine
throughput today — Hive is one checkout on one machine; federated mode is still future work.
## Install

Pick whichever fits your habits — all three give the same queen:

```bash
npx -y @d86e/hive        # no install; always this package
npm i -g @d86e/hive      # then run: hive
npm i -D @d86e/hive      # then run: npx hive
```

The four core CLIs (hive-tasks, hive-runner, hive-consensus, merge-on-commit) are dependencies of
`@d86e/hive`, so npm installs them together. If one is ever missing, the router repairs it on
startup (falling back to `~/.hive/tools` when the install tree is read-only) — you never have to
install hive-tasks by hand.

The first time you run the queen, Hive looks for claude / codex / dsh on the machine; if none is
found it offers to install one or to point at an existing binary. It will not open the queen
without an executor.

## Your first five minutes

One command — `hive` wires the repository on the spot if it was never set up, then opens the
queen: board + conversation + dispatch loop.

```bash
cd your-repo
hive
```

A plain folder is fine: `hive` runs `git init` for you when the directory is not a repository yet
(install Git first if it is missing). If you prefer to wire it explicitly, or want to pass
`--stealth`/`--force`, run `hive init` first; `hive` would have done it anyway.

Then just say what you want in the prompt. The queen creates tasks, the loop dispatches them,
workers commit, and the board moves. `/task` opens one card as a sub-session when you want to
inspect or steer it, and `esc` brings you back.

Prefer the host you already use?

- **Claude Code**: `/queen`
- **Codex**: `/prompts:queen`

## The queen TUI at a glance

![The queen TUI: status bar, four board lanes, the queen conversation and the prompt](docs/queen-tui.en.png)

*The queen TUI written by `hive tui --demo`: status bar, four lanes (pending · In progress ·
done · failed), the queen conversation, the event tail and the prompt. Type `/` for the palette;
↑/↓ scroll the conversation when the prompt is empty.*

| Key | Does |
| --- | --- |
| printable characters | type into the prompt (all keys are text, no hidden shortcuts) |
| `/` | command palette: ↑↓ choose, enter runs, esc closes |
| tab | move focus conversation → board → events |
| ↑ / ↓ | scroll the conversation when the prompt is empty; otherwise prompt history |
| enter | send; on an empty prompt expand/collapse thinking |
| ctrl-c | quit |

Daily commands live behind `/`: `/task` (open a card as a sub-session, picker grouped
pending → In progress → done → failed), `/add`, `/claim`, `/done`, `/fail`, `/retry`, `/rm`,
`/limit` (role caps), `/pause`/`/resume`, `/archive`, `/adapter` (pick claude / codex / dsh),
plus `/doctor` and `/watch`. Type `/help` for one line per command.

The interface is built to survive: a rendering or command error becomes a message in the log, not
an exit, and the frame stays inside the terminal at any size.

## Three ways to run the swarm

| Mode | Where | What it means |
| --- | --- | --- |
| A — resident | inside DeepSeek Harness | the swarm panel lives in DSH and the swarm runs inside DSH |
| B — host takeover | Claude Code / Codex | the host agent becomes the queen; `/queen` starts it |
| C — terminal | `hive` | standalone queen TUI with its own dispatch loop; exits when you quit |

## The DSH panel (mode A)

DSH has a native panel for Hive: a board, the queen conversation and per-role agent limits. It
ships with its own resident supervisor, so tasks keep running inside the DSH host while the panel
or the window is closed.

> **`@d86e/hive` is the CLI, not a DSH plugin.** The tab inside DSH comes from one plugin package,
> `dsh-hive-panel`, which already includes the supervisor. Install that single package; there is no
> second plugin to add and no profile file to edit. The DSH side ships as **dsh-plugin** packages
> (GitHub topic [dsh-plugin](https://github.com/topics/dsh-plugin)); the panel is the only one to install.

**Install** (`dsh` on PATH; quit DSH Desktop first — the desktop profile is locked while it runs):

```bash
dsh plugin --profile desktop add 'dsh-hive-panel@^2.1.4'
```

<sub>The explicit range is deliberate: pnpm's 24-hour `minimumReleaseAge` gate otherwise resolves
an older build right after a release (a bare name once installed 2.0.x, which has no bundled
supervisor). Upgrading from a pre-2.1 panel: run the same pinned add while DSH Desktop is quit,
then delete the old standalone `hive-runner` entry from `cordis.patch.yml` — the panel mounts
the supervisor itself. The DSH plugin manager's Update action obeys the same gate, so a fresh
release can briefly show "already up to date"; the explicit add is the reliable path.</sub>

For a CLI profile such as `web`, use `--profile web` and restart with `dsh web`.

The `desktop` profile is reserved for the Electron app; an npm-installed `dsh` refuses it.
Use the CLI shipped with DSH Desktop (macOS):
`"/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh" plugin --profile desktop add 'dsh-hive-panel@^2.1.4'`.

**Restart DSH Desktop.** Refreshing the page is not enough: host plugins are loaded at boot.

Then open your repository in the Hive tab. An initialised repository becomes the queen, and the
panel registers it with the supervisor automatically — there is nothing to add to
`cordis.patch.yml` and no repository list to maintain by hand.

Full details: [dsh-hive-panel](https://github.com/d86e/dsh-hive-panel).

## Common commands

```bash
hive init                 # optional: hive does this on first run
hive                      # queen TUI
hive tasks list           # the board
hive tasks add --title "..." --role coder --acceptance "npm test"
hive run --once           # one worker round, headless
hive stats                # counts and durations
hive doctor               # check the wiring
```

## Read more

- [Queen TUI, hosts, adapters and the headless service](docs/QUEEN.md)
- [Day-two operations: lessons, gc, watches](docs/OPERATIONS.md)
- [Technical reference: state in git refs, architecture, gates, distributed mode, token discipline](docs/REFERENCE.md)
- [Portability notes](docs/PORTABILITY.md)
- [dsh-hive-panel](https://github.com/d86e/dsh-hive-panel): the DSH panel with its resident supervisor (one install)

## License

MIT. See [LICENSE](LICENSE).
