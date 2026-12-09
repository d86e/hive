<div align="center">

# Hive

**English** · [简体中文](README.zh-CN.md)

**A swarm of AI agents that coordinates itself inside git.**

Hive keeps its state in git refs: it never appears in your working tree, never shows up in `git log`, and `git add .` cannot pick it up.

No server, no database, no daemon, no SDK.

5 CLIs · 1 standalone board · 2 DSH plugins · 35+ commands

[![npm](https://img.shields.io/npm/v/@d86e/hive?style=for-the-badge&logo=npm&color=cb3837)](https://www.npmjs.com/package/@d86e/hive)
[![CI](https://img.shields.io/github/actions/workflow/status/d86e/hive/ci.yml?style=for-the-badge&logo=github)](https://github.com/d86e/hive/actions)
[![hive-panel CI](https://img.shields.io/github/actions/workflow/status/d86e/hive-panel/ci.yml?style=for-the-badge&logo=github&label=hive-panel)](https://github.com/d86e/hive-panel/actions)
[![License](https://img.shields.io/badge/license-MIT-yellow?style=for-the-badge)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22.19-brightgreen?style=for-the-badge&logo=node.js)](https://nodejs.org)

</div>

---

## A small footprint

No server, no database, no daemon, no SDK — these are not slogans; they remove whole categories of
infrastructure:

- **No vector database, no memory service** — lessons are markdown files under `.hive/`; there is no index to serve.
- **No message queue, no scheduler** — tasks, announcements and presence are refs; the resident supervisor runs inside the host.
- **No workflow engine** — the task DAG is the data: dependencies, stages and gates are task fields evaluated when work is dispatched.
- **No migrations or backup operations** — refs travel with git; a clone/fetch with one refspec brings the state back.
- **No extra account system** — repository permissions are the permissions; whoever can push can take part.
- **No third-party runtime dependencies** — Node built-ins only, and `npx` is enough to start.
- **Which command do I type?** `npx -y @d86e/hive` always means *this* package (no install needed);
  `npm i -g @d86e/hive` gives you a plain `hive`; a local `npm i -D @d86e/hive` exposes it as
  `npx hive` (the bin name) — prefer the scoped spec with `npx` so npm cannot resolve another
  package named `hive`.

Lightness is not only about what is absent — it also shows up in how the swarm runs and how you
use it:

- **One working directory for many agents** — every agent works in the same checkout; there is no
  per-agent copy of the code and no worktree to create or clean up.
- **Light storage** — state is a handful of small objects in refs, not a snapshot per agent, and
  there is no cache or database file to groom.
- **Light environment** — development, tests and CI are one checkout plus git; no container,
  service or queue per agent.
- **Light entry** — five commands (`init` / `tasks add` / `run` / `board` / `panel`) and one tab in
  DSH; someone who knows git is productive in about ten minutes.

None of these exist, yet the coordination still does — from one git repository and a handful of
rules. The trade-off is honest: it is not built for millisecond realtime or massive concurrency —
see [Limits](#limits).

### What you get

**In one line: small, simple, short-chained, zero-ops, no black box, transparent, predictable.** There is no black box because every layer lives in the same git repository: any state is one command away, and no invisible middle layer changes things behind your back.

- **Small** — the whole system is git + Node; there is no resident middleware to install, upgrade or monitor.
- **Simple** — five commands to start: `init` / `tasks add` / `run` / `board` / `panel`; agents and humans use the same interface.
- **Short-chained** — when something looks wrong you cross one layer: `git for-each-ref` / `git cat-file` / `.hive/events.jsonl`; no service → database → queue hunt.
- **Zero-ops** — no database migrations, no backup jobs; a clone (with one refspec for the refs) restores the state, and a new machine or CI needs no rebuild.
- **Transparent state** — the refs are the state; one command shows it, and a bad write rolls back with one more.
- **Predictable behavior** — a failed write leaves the old ref untouched; there is no half-written state.

What stays is the whole coordination machinery:
- **Write and merge** — pre-write overlap hints, three-way merge at commit time
- **Shared state** — the announcement board, collective memory, lesson read/write
- **Tasks** — the DAG, dependencies, arbitrarily long stage chains with roles, acceptance, review feedback
- **Dispatch and governance** — per-role concurrency slots, gates, a watchdog, the queen's decisions and reviews
- **Observe and carry** — the event audit trail, the panel's visualization, syncing with the repository

What is gone is servers, queues, databases, and a daemon you would have to operate separately — the resident
work is not missing, it runs inside the DSH host service and is alive whenever the host is; state does not
depend on a process either, it lives in git refs, so a restart or a crash just re-reads it and the watchdog
re-dispatches in-flight tasks. There is no daemon to babysit because there is no separate process that can go offline.

## Run your first task

In a project you already have under git:

```bash
npx -y @d86e/hive init
```

This installs the hooks, the coordination state and the role contracts, writes the `AGENTS.md` block and the Claude Code guard hook, then prints what it wired.
The four core CLIs are declared as dependencies of `@d86e/hive`, so npx installs them
together with the umbrella; `init` resolves each core from the umbrella's own
`node_modules` before `PATH`, so a stale global install cannot shadow the versions npx
brought. If a core is somehow missing anyway, the router repairs it itself before starting the
queen or running a routed command: `npm install --no-save` at the declared range, or — when the
tree is read-only, as with a local `npm i -D` — a fallback install in `~/.hive/tools` that the
router points at through `HIVE_*_BIN`. A broken explicit override is reported as such instead of
being reinstalled silently. Nothing is installed globally — the commands below assume a `hive`
on `PATH`: run them as `npx -y @d86e/hive <command>`, or install the umbrella globally
(`npm i -g @d86e/hive`) for the resident setup in mode A. Give the swarm something to do:

```bash
hive tasks add --title "auth takes an object" --role coder --scope src/auth.ts --acceptance "npm test -- auth"
hive run --once --agent w1
```

One round: the runner triages conflicts, takes the task, announces the task's paths, starts an agent, renews the claim and the announcements while it works, runs the acceptance command against a clean snapshot of the commit, and records the result. Then it exits.

**Check the result.** `hive tasks list` shows the task as done; `hive tasks show <id> --json` carries its result commit; `git log -1` shows what the agent actually committed; the standalone board shows the same task as done. If the acceptance command failed, the task is `failed` with the command output attached — never silently done.

```bash
npx @d86e/hive-panel --repo .   # http://127.0.0.1:7717 — the loop closes here: the task is done
# `hive panel` works too once the hive-panel CLI is installed (`npm i -g @d86e/hive-panel`)
```

## What Hive gives you

### Optimistic concurrency instead of mutual exclusion

Before a write, `hive guard` announces the paths it is about to touch — `hive init` installs
it as a Claude Code `PreToolUse` hook in `.claude/settings.json` — and the tool call is never
blocked. When two writers commit, `merge-on-commit` three-way merges at commit time; mechanical
conflicts are recovered automatically first (import union plus the repository's own formatter),
and only what still conflicts is committed with markers and a `Merge-Conflict` id for a
follow-up commit. No agent waits for another, nothing is silently lost, and no tokens or
parallelism are spent waiting for a turn.

> Check it: `hive init` writes the `hive guard --from-stdin` PreToolUse hook to `.claude/settings.json`.

### Automatic recovery of mechanical conflicts

The base is still a direct three-way merge. What changed is the fallback: when that merge would
commit conflict markers, `merge-on-commit` now retries each conflicted path automatically
instead of landing them immediately. An import-only conflict hunk (single-line `import`,
`export ... from`, `require`) is replaced by the deduplicated union of both sides; then the
repository's own formatter (prettier or eslint config it already has) normalizes both sides and
the three-way merge is retried. A path that recovers fully commits clean and is recorded as
`Merged-Stale`; only hunks that still conflict keep their markers and are committed with
`Merge-Conflict:`.

Limits: only single-line imports are unioned — a multi-line import is left for a human — and a
conflict hunk containing any other code is left byte for byte; paths that merged cleanly are never
formatted or rewritten. No dependency is added — a formatter is used only when the repository
installed it — and a formatter error, crash or timeout fails open: the commit lands exactly as it
would without the retry. Budgets are 5 s per conflicted file and 15 s for the whole pass;
`MOC_RENORMALIZE_DISABLE=1` skips the retry.

> Check it: `merge-on-commit`'s README documents the retry under "Automatic recovery of mechanical conflicts".

### Conflict reuse (git rerere)

`hive init` enables git's rerere in the repository (`git config --local rerere.enabled true`,
idempotently; `rerere.autoupdate` is deliberately not set, so a reuse never stages files
silently). rerere records the pre-image and post-image fingerprints of a conflicted path
together with its resolution, so the next time the same conflict appears it is filled in
automatically — the conflict is resolved the way it was resolved before. It complements
rather than replaces merge-on-commit's mechanical recovery: rerere replays a previous human
resolution, while import union and formatter renormalization recover conflicts before they
are recorded.

### Layered merge train

`moc train --onto <ref> --range <a..b>` replays a branch in a temporary worktree and
fast-forwards only what passes. The default layer is `module`: in a pnpm workspace
(`pnpm-workspace.yaml` plus each package's `package.json` name), commits are grouped by
workspace package before they are replayed.

- Consecutive commits that touch the same package form one batch: the whole batch is
  cherry-picked, then only that package is tested with `pnpm --filter <pkg>... test` (the
  `...` suffix also covers its dependents). A passing batch lands as a unit; a failing batch is
  rolled back as a unit without touching the other batches, and the report names the package and
  the last failing commit. `--test "<command>"` overrides the per-batch command.
- A commit that touches **several** packages is handled conservatively as its own batch and every
  touched package is tested (`pnpm --filter a... --filter b... test`); it is never silently folded
  into one of the packages.
- A commit outside every workspace package (root README, shared config) becomes a `(root)`
  batch: it is replayed normally, but its tests are reported as `skipped: no workspace
  package` — no package test would be meaningful for it.
- `--layer auto` means "module when a usable workspace exists, commit otherwise";
  `--layer module` without a usable workspace falls back to `--layer commit` with a `note:` in
  the report; `--layer commit` is the original per-commit behavior.

```bash
moc train --onto main --range main..feature                  # layer: module by default
moc train --onto main --range main..feature --layer commit   # one commit at a time
# alias: moc merge-train ...
```

Result summaries are counted in batches (`merged N batches, ejected M batches, ...`) and every
line names the packages involved, so a failure is attributed to one layer instead of the whole
train. Existing limits: `--onto` must name a local branch, merge commits in the range are
skipped, no dependency install is attempted before the tests, and the train only fast-forwards —
it never pushes.

### Why not semantic-aware merging (AST merge) yet

A real AST merge is research-grade: function-body intent cannot be inferred reliably, and a
wrong merge would silently produce a semantic error — more dangerous than a conflict, which is
at least visible. Preserving comments and formatting needs a lossless CST plus a re-printer, and
covering the languages a repository actually uses (TS, JS, JSX, Vue, Svelte, JSON) is a large
per-language effort. A pre-commit hook also has to stay fast: parsing and type-checking every
staged file would slow down every commit. And a parser stack (tree-sitter or Babel) brings
dependencies and version maintenance the hook deliberately avoids.

The current design therefore recovers only conflicts that can be proven safe mechanically:
single-line import/require union, renormalization with the repository's own formatter, the
layered merge train that lands branch work module by module in verified batches, and committed
conflict markers as the fallback. The hook never guesses at intent, so mis-merge risk stays near zero.

### Read-only cross-repo watches

Another repository's contract files can be watched without writing to it: `.hive/watch.json` names
the target repository, ref and paths; when a watched file changes and the target's gate is green,
the supervisor records a `cross_repo_change` event and, with `createTasks`, creates an adapter
task — the watched repository is never written.

Why it matters: when several repositories (frontend/backend, microservices) stay autonomous, one
repository's contract change does not reach its downstream consumers — people relay it by hand,
and the mismatch only surfaces at integration time. A subscription lets A observe B's
`openapi`/`proto` and delivers an event (or an optional adapter task) only when B's gate is green
and the contract blob changed, so drift shows up right after the commit that caused it. Read-only
keeps the watched repository untouched and preserves its autonomy, and needs no service or message
queue — the cost is one config entry plus one git read.

Details: [Day-two operations](#day-two-operations) and [docs/OPERATIONS.md](docs/OPERATIONS.md).

### Three modes, one repository

- **Queen TUI (mode C):** bare `hive` in a repository opens the queen in the terminal — the
  board, the conversation and a prompt; `hive tui` does the same explicitly. It is a foreground
  process: quit it and nothing is left running.
- **Resident in DSH (mode A):** `dsh-hive-runner` keeps a supervisor ticking (5-minute patrol,
  gate order, per-role concurrency), and `dsh-hive-panel` puts the same board in the DSH Hive
  tab, where a task opens down to its worker conversation.
- **Host takeover (mode B):** `npx -y @d86e/hive init` writes the host bindings — `/queen` in
  Claude Code, `/prompts:queen` in Codex — the `.claude/settings.json` guard hook, the
  `AGENTS.md` block and the role contracts; `hive tasks` and `hive run` drive the work, and
  nothing runs while you are not running a command.

All three read and write the same `.hive/` task tree, event log and roles.

> Check it: `npx -y @d86e/hive init`, then look at `.claude/commands/queen.md`, `.codex/prompts/queen.md`,
> `.claude/settings.json`, `AGENTS.md` and `.hive/roles/`.

### A pipeline, not a task list

Stage chains move one task through code → test on `done`, and an `onFail` stage rewinds the
chain instead of failing the task. In the resident mode the supervisor patrols every 5 minutes
and hands anomalies to the queen session, whose decisions are recorded as `queen_intervention`
/ `arch_review` events. Tagged `gate:group` / `gate:overall`, tasks are dispatched as base
work → group tests → overall tests, with `releaseReady` only when every gate is green.

> Check it: `test/e2e.test.mjs` scenario 6 drives a `code` → `test` chain and an `onFail` rewind with the real CLI binaries.

### Real git, zero mocks

`npm run test:e2e` runs eight scenarios in throwaway repositories with real git, real CLI
binaries and npm-packed tarballs: overlapping announcements, TTL expiry, advisory freeze,
board visibility, three-way merge at commit time, stage chains with `onFail` rewind,
reopen/review-of, and a packed install that resolves its own `node_modules` (no global
install). Nothing is stubbed.

> Check it: `npm run test:e2e` (needs the sibling checkouts or `HIVE_E2E_*` binary paths).

## One line, five questions

| You ask | Hive answers |
| --- | --- |
| What is left? | **hive-tasks** — tasks in one git tree, with dependencies, priority and acceptance |
| Who is doing what? | **hive-consensus** — a shared announcement board plus collective memory |
| Did anyone lose changes? | **merge-on-commit** — three-way merge at commit time, mechanical conflicts recovered automatically, real conflicts committed instead of blocking |
| Who starts the agents? | **hive-runner** — one round: triage, claim, spawn, heartbeat, verify, record, exit |
| What is happening now? | **hive-panel** — a read-only board over the same refs |

**Consensus is shared state plus collective memory:** the announcement board says who is writing what, and the lessons, roles and verdicts let later agents inherit the same facts.

## Where the state lives

```
refs/hive/v1/tasks    a tree: one blob per task
refs/hive/v1/lease    who announced they are writing this path, until when
refs/hive/v1/board    what each agent is doing right now
refs/hive/v1/mode     free, or freeze as an advisory dispatch pause while tests are red
.hive/events.jsonl    what happened, one line per event
```

The `lease` ref name is historical: it holds the announcement, not an exclusive claim.

That is the entire database. Every mutation is a compare-and-swap on one ref, so two agents racing for the same task produce exactly one winner — and no coordination server.

## What keeps it small

| Decision | What it removes |
| --- | --- |
| State lives in refs and files | no database, no migrations, no backup story, no sync bug |
| Compare-and-swap instead of a coordination service | no service, no deadlock, no leader election |
| Announcements are awareness, merge is correctness | a missed announcement cannot corrupt the repository |
| Conflicts are committed, not blocked | the queue never waits for a human |
| The runner exits after one round | no daemon, no supervision tree, no stuck process |
| The umbrella depends only on its own CLIs | npx installs the umbrella and its four core CLIs together; no third-party supply chain |

## No control plane: agents coordinate through the repository

**No orchestrator, no queue server — one git repository every agent can read and write.**

Agent frameworks usually start with a server to schedule, a queue to dispatch and a database to remember. Coordination then lives *beside* your repository, and the repository becomes a payload the control plane copies around.

Hive takes the opposite bet: **everything a swarm must agree on already fits in git.** Git gives atomic compare-and-swap, content addressing, history and diffs. We do not need a second database — we need to stop treating git as only the place the finished diff lands.

| | Control plane | Hive |
| --- | --- | --- |
| Process to run | server + queue + workers | none; a CLI you invoke |
| State | database | refs and one JSONL file |
| Install | service, credentials, ports | `npx -y @d86e/hive init` |
| Failure mode | the control plane is down | git still works; every command is local |
| Where coordination lives | beside the repo | in the repo, and travels with `git push` |

## State lives in git refs

Hive says it coordinates inside git — that only means something once you know what a ref is.

**Why this is better.** The commit history stays clean, so a code review sees only code. State and
code never disturb each other: resetting or cleaning one side leaves the other intact. State cannot
be committed or merged by accident, and a missing `.gitignore` line cannot drag it in. It still
travels with the repository — a push can sync it — while staying outside the code history.

### Three layers

A **ref** is a name for one object: a small file under `.git/refs/` (or a line in
`.git/packed-refs`) holding one object hash. Branches and tags are refs, and a ref may point at a
blob or a tree, not only at a commit — Hive relies on that.

1. **objects** — blobs, trees and commits; content-addressed and immutable, so a hash always
   means the same bytes.
2. **refs** — name → hash, so the name can move while the object stays put.
3. **`git update-ref`** — takes a lockfile, checks the old hash and renames the new value in:
   the compare-and-swap behind every Hive write.

### What Hive stores

Hive uses its own namespace, `refs/hive/v1/*`: `tasks` is one **tree** (each task is a blob named
by its id), while `board/**`, `lease/**` and `mode` are individual refs holding JSON blobs. Hive
keeps this state out of your files: refs live in git's own store, so the working tree stays
untouched and `git log` carries none of it.

### Benefits

- **No write conflicts**: every change is a CAS; the loser retries.
- **No middleware**: no SQLite, no Redis, no service to run — git is the store.
- **No workspace pollution**: your files and index are never touched.
- **Native transport**: refs move through push/fetch like branches — one refspec, e.g.
  `git push origin 'refs/hive/*:refs/hive/*'`, and machines sync without a custom channel.
- **Offline and auditable**: `for-each-ref`, `cat-file` and `bundle` all work on it.
- **Failure-safe**: a failed update leaves the old ref untouched; nothing lands half-written.

See it in a repository that has taken a task and changed the mode:

```bash
git for-each-ref refs/hive/v1 --format='%(refname)'
git cat-file -p refs/hive/v1/mode   # after `hive mode freeze` / `hive mode free`
```

## Architecture

```
        Human / IDE / CLI                        direct git usage is fine too
               │
               ▼
      ┌──────────────────┐
      │    @d86e/hive     │   init · plan · run · tasks · stats · board · commit · doctor
      └────────┬─────────┘
    ┌──────────┼──────────────┬──────────────────┐
    ▼          ▼              ▼                  ▼
 hive-runner  hive-tasks  hive-consensus   merge-on-commit      hive-panel
 one round    tasks, DAG  board, memory    commit-time merge    read-only board
    │          │              │                  │                  │
    └──────────┴──────┬───────┴──────────────────┴──────────────────┘
                      ▼
        Git repository — the only database
          refs/hive/v1/tasks   tree of tasks
          refs/hive/v1/lease   who announced they are writing this path, until when
          refs/hive/v1/board   agent presence and heartbeat
          refs/hive/v1/mode    free | freeze (advisory dispatch pause while tests are red)
          .hive/events.jsonl   append-only telemetry
```

Every arrow into that bottom block is a compare-and-swap on a ref or an append to the log:
`claim` swaps the task blob and announces the task's paths, a commit goes through the hook and `merge-tree`,
the board and the panel only read. Nothing else is shared, so nothing else can drift.

`hive init` also keeps one marked block in `AGENTS.md` (`<!-- hive:start -->` … `<!-- hive:end -->`)
in sync, so any agent that opens this repository learns the protocol without being told. Existing
content outside the markers is never touched; the block is replaced in place. A project DSH skill
(`.dsh/skills/hive-queen/SKILL.md`) is written next to the role contracts so the queen can load
her operational checklist and command examples on demand.

## Ecosystem and repository responsibilities

Five standalone CLIs, a standalone board, and two DSH plugins — eight repositories around one shared state: the git repository you run it in. Everything either writes to, or reads from, the same refs and files.

```
                        ┌─────────────────────────────┐
                        │        @d86e/hive           │
                        │  entry point and router     │
                        │  init · tasks · run · plan  │
                        └──────────────┬──────────────┘
             every command is routed to the repository that owns it
      ┌──────────────┬──────────────┬──────────────┬──────────────┐
      ▼              ▼              ▼              ▼              ▼
  hive-tasks   hive-consensus   hive-runner  merge-on-commit  hive-panel
  task DAG     shared state     one round    commit merging   browser board
      │              │              │              │              │
      └──────────────┴──────┬───────┴──────────────┴──────────────┘
                            ▼
                    git repository (refs/hive/v1/**, .hive/**)
                            ▲
                            │ same refs, same files
          ┌─────────────────┴─────────────────┐
          ▼                                   ▼
   dsh-hive-runner                       dsh-hive-panel
   resident supervisor (DSH)             Hive tab inside the DSH GUI
```

| Repository | Owns |
| --- | --- |
| `@d86e/hive` | The entry point and router: `init`, `roles`, and every subcommand — `tasks`, `run`, `plan`, `board`, `claim`, `commit`, `stats`, `panel`, `doctor` — go to the repository that owns them. |
| `hive-consensus` | The shared state: the announcement board of who is writing what, presence, the advisory mode, lessons and verdicts, all in git refs. |
| `hive-tasks` | The task DAG: tasks in one git tree with dependencies, priority, role, stage chains and acceptance commands; four states — pending, claimed, done, failed. |
| `hive-runner` | One round of execution: triage, claim, spawn an agent, renew the claim and the announcements while it works, verify the commit snapshot, record, exit. |
| `merge-on-commit` | Commit-time merging: a dirty check refuses staged conflict markers/whitespace and untracked junk first, then the pre-commit hook three-way merges concurrent edits, recovers mechanical conflicts automatically, and commits a real conflict with markers and a `Merge-Conflict` id; `moc train --layer module` lands a branch one workspace package at a time. AST merge is deliberately not attempted ([why](https://github.com/d86e/merge-on-commit#why-not-ast-merge-yet)). |
| `hive-panel` | A standalone browser board over the same refs: four lanes in state-entry order, virtual scrolling, a task drawer with the last run — read-only, on your machine. |
| `dsh-hive-runner` | The resident supervisor inside DSH: it takes rounds per repository, enforces gate order and per-role concurrency, and delivers one anomaly digest to the queen Session (a pending list when no queen is live). |
| `dsh-hive-panel` | The Hive tab inside the DSH GUI: the same board, queen status, per-role concurrency settings and a jump to the worker conversation — writable when enabled. |

### The pipeline

One task travels through the whole ecosystem, and every step has exactly one owner:

```
task → dispatch → announcement → execution → commit merge → acceptance → review → group tests → overall tests → release
```

- **task** — `hive-tasks` stores it in the task tree (`hive tasks add`, or `hive plan --apply`); `add` demands an acceptance command unless the task is a `--draft`, and a draft is never dispatched.
- **dispatch** — `dsh-hive-runner` (resident) or `hive run --once` (manual) picks the next ready task when a role slot is free; the gate phase decides whether base work, `gate:group` or `gate:overall` may run at all.
- **announcement** — the claim announces the task's scope paths and `resource:` keys on the `hive-consensus` board. Announcements never block: an overlap is information.
- **execution** — `hive-runner` starts the role's agent and renews the claim and the announcements at 60% of the TTL; the agent commits normally.
- **commit merge** — the `merge-on-commit` hook three-way merges a commit written from an older version, recovers mechanical conflicts automatically, and commits only what still conflicts with markers and a conflict id.
- **acceptance** — the acceptance command runs on a clean snapshot of the commit; a failure marks the task `failed` with the command output attached.
- **review** — the queen reviews every accepted task against architecture and conventions (`arch_review`); a reject reopens it with fine-grained fix tasks.
- **group tests** — `gate:group` integration tasks run once the base work is done.
- **overall tests** — `gate:overall` tasks (smoke, e2e, regression, performance, compatibility, security, docs) run after every group gate.
- **release** — only when every gate is green (`releaseReady`); the queen reports and the human ships.

## What you get

| Capability | What it means |
| --- | --- |
| **Tasks** | title, role, goal, scope, dependencies, priority, stages, acceptance command, attempt count and result commit; `add` requires an acceptance command unless it is a `--draft`, and a draft is never dispatched. Ready and next are computed, never stored. |
| **Expiring path announcements** | a claim announces every path — or `resource:...` key — the task names, with an expiry. `hive claim` and `hive guard` always succeed; another agent's announcement on the same path comes back as `overlaps` — information, not a stop sign. Several agents may write one file at once; merge-on-commit reconciles at commit time. An expired announcement simply stops being reported. |
| **Merge-safe commits** | concurrent commits merge three ways at commit time; mechanical conflicts are recovered automatically, and a real conflict is committed with markers and a conflict id, then picked up as a triage item (`conflict/<id>`) for an agent to resolve. |
| **One round of execution** | triage, take, spawn, renew the claim and announcements at 60% of the TTL, verify on a HEAD snapshot, record, exit. |
| **A queen that coordinates** | plans fine-grained tasks (one independently verifiable operation each, acceptance mandatory, 50 by default, 0 = unlimited), **evolves the task tree as the goal changes (edit/split/supersede/rm, autonomously inside the confirmed goal)**, orders and throttles the swarm, patrols every 5 minutes, triages stuck tasks, reviews architecture, orchestrates group/overall test gates and reports. She never writes code or commits. |
| **A release pipeline, not a pile of tasks** | `gate:group` and `gate:overall` test tasks are dispatched in order: base work → module integration → overall tests (smoke, e2e, regression, performance, compatibility, security, docs) → release only when every gate is green. |
| **Verification, not self-report** | an agent that exits without a commit has failed; acceptance runs on a clean snapshot of the commit, not the working tree. |
| **A board** | agents, task lanes, event tail — read-only. |
| **One entry point** | `hive init` wires everything; every subcommand routes to the tool that owns it. |

## What the queen does

The queen is the coordinator of the swarm: she plans, evolves the task tree as the goal
changes, orders, supervises, reviews, governs and reports — everything except writing code.
Inside a confirmed goal she decides autonomously and reports afterwards; only a changed or
too-ambiguous goal, conflicting requirements, irreversible/high-cost actions and a third
failed intervention on one task go to the human.

**She never implements.** A goal is answered with Hive tasks, never with implementation: the
queen is forbidden to call `subagent`/`subagent_fork`/`subagent_claude_code` or any direct
execution tool, and she must not use shell/file tools to do the work. The correct sequence is:
read the board/tasks/lessons → create fine-grained tasks (`hive_tasks action=add` / `plan`,
each with acceptance) → return the task list → stop; the supervisor dispatches. Violating this
is a production incident: the board stays empty and the swarm has nothing to work on.

Before acting she classifies the turn: chitchat, progress question, goal change, direction
discussion, clarification, or an explicit execution request. Chat/progress/questions do not
create tasks; a discussion creates tasks only when the human asks to execute (uncertain
classification is treated as discussion). The classification is silent; she explains it in one
sentence only when it changes what the human would otherwise expect (e.g. a request that sounds
like execution is being treated as discussion).

Her tool boundary is hard: reading uses `read`/`grep`/`glob`/`web_*`; task and state changes
use only the `hive_*` tools. She never uses `write`/`edit`/`apply_patch`/`bash`/`cua` (or
any other file-modifying/command-executing tool) and never runs `claim`/`done`/`fail` —
claiming and finishing are worker/supervisor actions. Implementation is always done by the
supervisor-dispatched workers. On every checkpoint (queue drained, round/stage finished, idle patrol) she assesses goal
attainment: if part of the goal is missing she splits the next fine-grained batch (never
repeating done tasks), failed tasks are triaged first, and once the goal is attained she runs
the architecture review + gate check and asks the human to confirm the release — an empty queue
is never an excuse to wait silently.

| Duty | What it looks like |
| --- | --- |
| Plan | read the repository, the existing tasks and the lessons; split the goal into fine-grained tasks — one independently verifiable operation each (a single function, endpoint, page element, migration or test file), every task with an executable acceptance command; about 15 minutes of work per task, real dependencies in `after`; 60 small tasks beat 6 big ones, but never split one operation into meaningless micro-steps |
| Evolve the goal | on every human message, first classify it as a goal change — add / modify / delete / narrow / widen — state the interpretation, then adjust the tree; the goal itself is never changed silently |
| Lifecycle | keep the task tree alive with `edit` (title/scope/acceptance/dependencies/priority), `split` (atomic fine-grained replacement), `supersede` (stop dispatching without changing the four-state state) and `rm` (delete a worthless task, event first); evaluate the impact on running/claimed/done tasks; plan only what is knowable now and keep decomposing later |
| Order | priority, real `after` links, gate tags; throttle with supervisor pause/resume and per-role worker limits |
| Supervise | every patrol (5 minutes by default) reads the board, the supervisor status, the last-run records and the event tail; a stalled heartbeat, a hard timeout, an aborted worker, repeated round failures (which auto-pause the repository), a missing architecture review and an environment error are acted on, not just reported |
| Triage | read `.hive/runs/<id>.json` and the events, then intervene in order: reopen with guidance in the reason (the next worker prompt opens with it) → split → reassign/rebuild → pause (environment) → remove → escalate; every action records a `queen_intervention { task, action, reason }` event, deletions carry the removed task's summary, and more than three interventions on one task raises a human-decision red flag |
| Review | after acceptance, review the change against module boundaries, dependency direction, naming, duplication, error handling, docs/ADR and test coverage; record `arch_review { task, verdict, findings }`; a reject reopens the task plus fine-grained fix tasks |
| Govern | decide architecture in ADRs (`docs/adr/NNNN-title.md`), write naming/commit/acceptance/test/review/retry conventions into repository files (`AGENTS.md`, `CONTRIBUTING.md`, `docs/CONVENTIONS.md`, `.hive/roles/*.md`), trace every convention change, and promote a third occurrence of one problem into a rule |
| Report | short status (done / running / blocked); for a goal/lifecycle change **what changed, why, which tasks were affected**; the decision needed (only the four human cases) with a recommendation |

The full matrix, gate definitions and the recommended skeletons for `docs/CONVENTIONS.md`
and `docs/adr/README.md` live in [docs/QUEEN.md](docs/QUEEN.md). `hive init` writes the
active contract to `.hive/roles/queen.md` (Chinese reference:
`.hive/roles/queen.zh-CN.md`) and the operational checklist to
`.dsh/skills/hive-queen/SKILL.md`, so the queen session can load it on demand.

The trigger path is mechanical: the DSH Hive runner merges supervision events into one
digest and injects it into the queen conversation; when no queen session is live the digest
stays in a pending list. A healthy swarm delivers nothing.

## Mode A — the resident swarm inside DSH

Node ≥ 22.19 and DSH Desktop running as a service (or a CLI-managed DSH profile).

1. **Install the five CLIs.** `@d86e/hive` is the entry point (`init`, `roles`, every subcommand), `hive-consensus` owns the announcement board, shared lessons and verdicts, `hive-tasks` owns tasks, `hive-runner` runs one round, `merge-on-commit` merges at commit time:
```bash
npm i -g @d86e/hive hive-consensus hive-tasks hive-runner merge-on-commit
```

2. **Initialise the repository.** moc, consensus and tasks run in order, then `.hive/roles.yaml` with the four built-in roles (`queen`, `coder`, `tester`, `worker`), the role contracts, the hooks and the `AGENTS.md` block are written:
```bash
hive init
```

3. **Install the two DSH plugins into the profile.** Quit DSH Desktop first; the `dsh` CLI of
   the same version as the Desktop runtime must be on PATH. The command updates both
   `dependencies` and `dsh.profile.bundles`:
```bash
dsh plugin --profile desktop add dsh-hive-panel dsh-hive-runner
```
   If the Desktop app has never been opened, start it once so it creates the profile, then
   quit it before running the command. For a CLI-managed profile use `dsh plugin --profile
   web add ...` and restart with `dsh web`.

4. **Point the plugins at your repository** in the same profile's `cordis.patch.yml`.
   Binaries do not need absolute paths: the plugins call `hive`, `hive-tasks`, `hive-run`
   and `moc` from PATH (DSH's shell) and retry a missing one through npx. Set `bins` only
   to pin a specific checkout; `repos` is the one required absolute path (run `pwd` in the
   repository):
```yaml
- id: hive-panel
  name: dsh-hive-panel
  config: { writable: true }
  # optional when a CLI is not installed globally:
  # bins: { hive: /abs/hive, tasks: /abs/hive-tasks, run: /abs/hive-run, moc: /abs/moc }
- id: hive-runner
  name: dsh-hive-runner
  config: { repos: [/abs/your-repo] }
```
Then quit DSH Desktop completely and start it again — a page refresh is not enough. From
checkouts, use `dsh plugin --profile desktop add link:/path/to/dsh-hive-panel` instead of
the npm name.

5. **Work the board.** Open a Session in the repository → **Hive** tab (蜂群) → queen mode is automatic, or click **Let the Queen take over** → type the goal in the input box → the queen writes tasks → workers claim them → watch the board; per-role concurrency is set in the panel (default 5, 0 pauses a role). The repository follows the Session, an uninitialised repository can be initialised from the tab, queen mode is per Session (`/queen off` exits), and panel commands run under the Session's sandbox. Only the running DSH process advances the swarm: quit it and work stops, and claimed tasks return to the board once their claim expires.

**Five-minute checklist:** install the CLIs → `hive init` → `dsh plugin --profile desktop add dsh-hive-panel dsh-hive-runner` (Desktop quit) → add `repos` and optional `bins` → restart DSH → open the Hive tab and state one goal.

## Mode B — Claude Code (and Codex) as the executor

`hive init` also wires Claude Code into the board and writes the Codex takeover prompt
(`.codex/prompts/queen.md`, invoked as `/prompts:queen`).

1. **A PreToolUse hook in `.claude/settings.json`.** Before every `Write`/`Edit`/`MultiEdit`, Claude Code runs `hive guard`; it announces the paths and never blocks the tool call. When someone else has announced one of them, the hook prints an overlap hint and the model keeps working — information, not a gate.
2. **The pre-commit hook is announce-only and chained in front of merge-on-commit.** hive announces the staged paths on the board (one line, always exit 0), then merge-on-commit three-way merges a stale edit into the commit — recovering mechanical import/formatting conflicts automatically — instead of silently overwriting someone else's change. Never use `--no-verify`: it skips both hooks.

Two ways to work:

- **(a) You work inside Claude Code.** The hook announces paths as you touch them; when someone else is writing one, you see an overlap hint and keep going. Give the hook a stable identity first: `export HIVE_AGENT=you`.
- **(b) Claude Code is the executor.** Queue tasks and let one round drive them:
```bash
hive tasks add --title "add token refresh" --role coder --scope src/auth.ts --acceptance "npm test -- auth"
hive run --once --agent w1 --adapter claude
```
`--adapter claude` makes `claude -p` the executor (an `adapter` set on a role in `.hive/roles.yaml` wins), and the `claude` CLI must be on PATH.

**Different from mode A:** no resident supervisor, no panel. You move work with `hive tasks ready/claim/done` and `hive run`; nothing advances while you are not running a command.

**Five-minute checklist:** `hive init` → check `.claude/settings.json` → `export HIVE_AGENT=you` → add one task → `hive tasks ready` → `hive run --once --adapter claude`.

## Mode C — the queen TUI

Bare `hive` on a terminal opens the queen interface for the current repository; `hive tui` is
the explicit form. It needs no DSH session and no resident supervisor: the process renders a
frame, runs the embedded dispatch loop, and exits when you quit.

> Check it: `hive tui --demo --once` prints one frame without calling an adapter.

Layout, top to bottom: one status line, the board as four lanes, the queen conversation, the
event tail, a hint rule and the prompt. The status line mirrors the DSH panel — repository,
supervisor state, task total, oldest pending card, then the executor and the anomaly count — and
drops whole segments when the window is narrow. The board uses the panel's frozen lane order
(`pending` · `In progress` · `done` · `failed`), shows only task names, keeps about 2/5 of the
window (5–7 rows minimum, 20 maximum). `/board` toggles the full board. **Thinking is folded by
default** and expands with Enter on an empty prompt or `/think`.

### Keys and commands

Every printable character is prompt text — there are no bare-letter shortcuts.

| Key | Action |
| --- | --- |
| printable characters | insert at the cursor (CJK and emoji move as one cell each) |
| tab | cycle focus: conversation → board → events |
| enter | send the prompt; on an empty prompt, expand/collapse thinking |
| up / down | scroll the conversation when the prompt is empty; otherwise browse prompt history |
| page up / page down | scroll ten lines |
| left / right | move the cursor |
| ctrl-c | quit (SIGINT/SIGTERM/SIGHUP clean up the same way) |
| paste | insert the first line and send it when the paste completed that line |

| Slash command | Action |
| --- | --- |
| `/help` | keys and commands, one line each |
| `/board` | toggle the full board (`esc` leaves it) |
| `/events` | expand or collapse the event pane |
| `/collapse` | collapse or expand the conversation |
| `/think` | expand or collapse thinking blocks |
| `/adapter <claude\|codex\|dsh> <path>` | check the binary is executable and save it in `.hive/adapters.json` |
| `/quit` | leave the TUI |

Typing `/` opens a bordered palette: ↑↓ select, enter runs the highlighted command, esc closes.
Long descriptions drop whole words, so the palette never breaks its border. It carries the daily
panel actions:

| Command | What it does |
|---|---|
| `/task` | open a card's sub-session (picker grouped 待办 → 进行中 → 已完成 → 失败) |
| `/add <title> \| <acceptance>` | create a card |
| `/claim`, `/done`, `/fail`, `/retry`, `/rm` | pick one card from a list (↑↓, enter); `/fail` then asks for the reason |
| `/limit <role> <n>` | write the role cap into `.hive/limits.json` |
| `/pause [reason]`, `/resume` | stop or resume dispatch (the supervisor reads the same marker) |
| `/archive` | archive finished cards |
| `/doctor`, `/watch ...` | health check, cross-repository watches |

A task sub-session is unmistakable: the status bar starts with `子会话：<title>`, the board and
the queen rule disappear, and `esc` returns to the queen. Everything typed there goes to that
card — a live worker receives it through `hive intervene --action guide`, otherwise the card is
reopened with the direction.

The interface is failure-tolerant by design: a render error falls back to a plain frame, and a
failing key handler, command or monitor turn becomes a chat line instead of an exit.

### Sessions

The queen is a continuing adapter session, not a sequence of one-shot calls: the first turn
claims a claude session id (`--session-id`) and later turns resume it (`--resume`); dsh reports
its `sessionId` from `headless --json` and resumes with `--session-id`; codex uses
`exec resume`. The id lives in `.hive/queen/session.json`, and a dead session falls back to a
fresh one so the queen never wedges.

Workers keep one session per card under `.hive/runs/sessions/<card>.json`, so a retry or a
reopened card continues its earlier attempt instead of starting blind.

Replies and thinking persist in `.hive/queen/chat.jsonl`.

### Adapters

Detection order is **claude → codex → dsh**; for each adapter the saved `.hive/adapters.json`
path wins, then the `HIVE_CLAUDE_BIN` / `HIVE_CODEX_BIN` / `HIVE_DSH_BIN` override, then the
binary on `PATH`. `/adapter <name> <path>` writes the per-repository path (it must be an
executable file). `/adapter codex` without a path means "use codex": the TUI finds that binary
and stores the choice as `preferred` in `.hive/adapters.json`, so later launches pick codex even
when claude is also installed. `hive --adapter codex` opens the queen on codex directly;
`/adapter` with no argument shows a picker of the executors found on the machine.
Before the full-screen UI starts, the TUI searches `.hive/adapters.json`,
`HIVE_*_BIN`, `PATH`, `~/.local/bin`, the npm `-g`/bun/pnpm/homebrew prefixes; when nothing is
found it offers to install **claude**, **codex** or **dsh**, or to point at an existing binary —
and it will not open the queen without one.

The queen runs one adapter turn per message: `claude -p <prompt> --allowedTools Bash(hive:*)`
(the queen acts through the hive CLI only), `codex exec [--model M] <prompt>`, or
`dsh headless <prompt>`. Stdout is the reply, stderr is stored as thinking. Without an adapter
the board and commands still work and the TUI prints how to set or install one.

## Headless service

There is no daemon inside hive and it never daemonizes itself. The headless dispatcher is a
**foreground loop** owned by the operating system's service manager:

```bash
hive supervise run [--once|--watch] [--interval 15s] [--adapter claude|codex|dsh] [--json]
```

It runs one gated `hive-runner supervise --once` round at a time and sleeps between rounds;
`--once` runs a single round, `--watch` repeats, and SIGTERM stops after the current round so
no worker is orphaned. `hive service` turns that loop into a user service:

```bash
hive service install [--platform systemd|launchd] [--name N] [--dry-run]
hive service status  [--platform systemd|launchd] [--name N]
hive service uninstall [--platform systemd|launchd] [--name N]
```

`install` renders the unit from the templates in `templates/service/` (the renderer is
`src/service.js`), keeps a reference copy under `.hive/service/<name>.service` (systemd) or
`.hive/service/<name>.plist` (launchd), writes the user unit, enables it at boot and starts it
now — systemd `--user` (`~/.config/systemd/user/hive-<name>.service`) or launchd
(`~/Library/LaunchAgents/com.hive.<name>.plist`) — with no sudo. `--dry-run` prints the plan
without installing. The default name is the repository basename, made file-safe.

> Check it: `hive service install --dry-run` prints the plan without touching the service manager.

The unit execs `node <hive> supervise run --watch`, sets `WorkingDirectory` to the repository,
restarts on failure (systemd `Restart=on-failure` / launchd `KeepAlive`), and sends output to
the journal (systemd) or `.hive/logs/<name>.out.log` and `.hive/logs/<name>.err.log` (launchd).
`hive init --service` performs the normal init and then installs the unit.

## Stealth: use Hive in someone else's repository

`hive init --stealth` gives you the full local setup in a repository you do not own, with zero
upstream pollution. It works in mode A (the resident swarm inside DSH) and mode B (Claude
Code):

- **Only `.git/info/exclude` is written.** It never creates, edits or appends to
  `.gitignore` — the upstream ignore rules stay byte-identical — and `git status` stays
  clean; `.hive/`, `.claude/settings.local.json` and a local `AGENTS.md` are listed there;
- **Tracked files are never modified.** A tracked `AGENTS.md` or `.claude/settings.json` is
  skipped and listed as `skipped`; nothing tracked is created or rewritten;
- the guard hook goes to `.claude/settings.local.json`; git hooks still go to `.git/hooks`;
- roles, the queen skill and lessons stay under `.hive/` (the skill is
  `.hive/skills/hive-queen/SKILL.md`);
- the output prints the `excluded` and `skipped` lists.

Running `--stealth` outside a git repository fails with exit 1, because there is no
`.git/info/exclude` to hold the local paths.

## Distributed capability: breaking the single-machine ceiling

Distributed work puts workers on other machines over plain SSH: the resident swarm inside DSH
(mode A) and Claude Code (mode B) can both act as workers. The current implementation is
hub-and-spoke; federated mode is a future direction.

### Where one machine tops out

Running one checkout on one machine has real ceilings — where they land depends on the machine
and the project, so this is a list of kinds, not benchmark numbers:

1. **CPU and memory** — parallel workers compete for the same cores and RAM.
2. **Live sessions** — every agent session holds memory and model context; one machine has a
   practical ceiling on how many run at once.
3. **Token cost** — longer context costs more per task, and running many agents multiplies it.
4. **One working directory** — several agents edit the same checkout: write collisions, guard
   announcements, merge-on-commit pressure, and git's `index.lock`/ref CAS serialize writes.
5. **Tests** — parallel tests on one machine fight over ports, databases and CPU, so results
   turn flaky and timeouts increase.
6. **Dependencies** — one `node_modules` and one pnpm store per checkout: installs and
   upgrades are serial, and tasks that need different versions collide.
7. **Growing records** — `.hive/events.jsonl` and run records keep growing, and reads amplify.

### Hub-and-spoke

The hub-and-spoke model is a hub + worker topology over plain SSH, with git refs as the only
transport. No
server, no daemon and **no heartbeat ref** — nodes are seen through their leases:

```bash
hive sync init --role hub    --remote git@host:/srv/hive/panel.git --name m1
hive sync init --role worker --remote git@host:/srv/hive/panel.git --name m2
hive sync once                    # fetch remote hive refs, push local ones with CAS
hive sync loop --interval 30      # optional foreground loop; Ctrl-C stops it (no daemon)
hive nodes list [--json]          # nodes derived from leases + board
```

- The hub is the only writer of task definitions (`refs/hive/v1/tasks`, `mode`). Workers
  fetch those and push `lease`, `board` and `runs/*` refs.
- Every push is a `--force-with-lease` compare-and-swap against the freshly fetched remote
  value; a rejection exits 2 and tells you to re-read with `hive sync once`.
- `hive nodes list` derives nodes from `refs/hive/v1/lease` (and `board`): a node is
  **online while it holds an unexpired lease**. Current task, last activity and the running
  count come from the lease/board/task refs. Nothing has to run in the background.
- Configuration is per repository in `.hive/sync.json`; a node name is refused while
  another node with that name is online. An unreachable remote is reported clearly.

**How it eases each ceiling:** checkouts and node_modules stay per machine, so the
`index.lock`/ref serialization and dependency-version collisions of item 4 and 6 stay local;
CPU, memory and test runs (items 1, 2, 5) spread across machines with their own cores, ports
and databases; the hub is the only writer of task definitions, so the task tree is not
multi-writer; expired leases let the hub reopen claims left by a dead or unreachable worker.
Run records (item 7) only grow per node, and nothing prunes them automatically.

**What hub-and-spoke does not fix:**

- **Sync latency** — coordination is as fresh as the last `hive sync once` or loop interval,
  not real time.
- **The hub is a single point** — when it is unreachable, workers finish the current task and
  then idle; no new claims are taken.
- **Worker token cost is per node** — each node configures its own model, provider, key and
  context window, so workers' token cost and context are independent of one another. Only the
  queen on the hub stays bounded by the context and budget of the model she runs; sharing cost
  across nodes happens only if you manage keys/quota centrally.
- **Record growth continues** — event and run files still accumulate on each node.

### Federated mode (future)

The federated mode (federated queens) is a future direction only: every node would run a
queen, nodes would discover each other and agents would announce a claim before taking it. It
needs a multi-writer task tree (CRDT or elected leader), cross-node dependencies and a
discovery protocol, so it is strictly heavier than hub-and-spoke. The full design, including
why it stays unimplemented, is in [docs/DISTRIBUTED.md](docs/DISTRIBUTED.md).

## Commands

| Command | Goes to |
| --- | --- |
| `hive` / `hive tui [--demo] [--once]` | the queen TUI (mode C) in the current repository |
| `hive init [--force] [--stealth] [--service]` | the three inits, `.hive/roles.yaml` with the four built-in roles, role contracts; `--force` refreshes the built-in contracts and backfills missing built-ins; `--stealth` keeps everything untracked (local-only); `--service` also installs the headless supervisor as a user service |
| `hive roles <list\|add\|rm>` | roles in `.hive/roles.yaml` — list, add or update, remove |
| `hive sync <init\|once\|loop>` | distributed ref sync with a hub over SSH (hub-and-spoke) |
| `hive nodes list [--json]` | nodes derived from unexpired leases and the board |
| `hive watch <list\|add\|rm>` | read-only cross-repo watches in `.hive/watch.json`; `add --name --repo --ref --paths [--create-tasks]` (format in [docs/OPERATIONS.md](docs/OPERATIONS.md)) |
| `hive tasks <cmd>` | add, edit, split, supersede, list, show, ready, next, claim, renew, plan, done, fail, retry, reopen, unstick, rm, stats |
| `hive intervene --action A --card\|--task ID --reason R` | queen remediation recorded against a task (see below) |
| `hive review --task ID --verdict pass\|fail` | architecture review appended to `.hive/events.jsonl` |
| `hive anomalies <list\|ack>` | pending anomaly digest in `.hive/anomalies.jsonl` |
| `hive supervise <status\|pause\|resume\|run>` | supervisor state, the pause marker, or the foreground dispatch loop |
| `hive service <install\|uninstall\|status>` | user systemd/launchd unit for the headless supervisor |
| `hive mcp` | the queen tool surface over stdio (see below) |
| `hive gc --archive [--before ISO] [--keep-events-mb N]` / `hive gc --list` | archive or trim local state (hive-tasks) |
| `hive run <cmd>` | one round; `--concurrency`, `--budget`, `--shadow`, `--timeout` |
| `hive plan --goal ... [--max-cards 50] [--apply]` | the queen writes a fine-grained plan.json (default 50 tasks, `0` = unlimited); `--apply` creates the tasks |
| `hive board / mode / claim / guard / release / renew / verdict / recall` | coordination |
| `hive lesson <add\|list\|record\|stale> ...` | record or curate shared lessons; read them back with `hive recall` |
| `<repo>/.hive/watch.json` | read-only cross-repo subscriptions read by `dsh-hive-runner`; format in [docs/OPERATIONS.md](docs/OPERATIONS.md) |
| `hive commit ...` | merge-on-commit |
| `moc train --onto <ref> --range <a..b> [--layer module\|commit\|auto]` | the merge train that lands a branch (default: one pnpm workspace package at a time; alias: `merge-train`) |
| `hive stats [--since 24h]` | tasks and runs, aggregated |
| `hive panel [--port 7717]` | the read-only board |
| `hive doctor` | git, HEAD, binaries, the task ref, roles, the hook |

### Queen verbs and MCP

- **`hive tasks unstick [--agent A] [--json]`** — routed to hive-tasks: reopen claims whose TTL
  expired (recovery for a run that died without releasing them).
- **`hive intervene --action A --card ID --reason R [--cards JSON]`** — the host-agnostic queen
  remediation surface. `reopen`, `retry`, `supersede`, `remove`, `fail`, `split`,
  `reassign` and `rebuild` go through hive-tasks; `split` needs at least two `--cards` and
  the others one; `reassign`/`rebuild` add the `--cards` first and reopen/remove the original.
  `pause` / `resume` write or remove `.hive/supervise/paused.json` (reason optional).
  `escalate` appends to `.hive/supervise/escalations.jsonl`. `guide` appends a
  `queen_intervention` event and reopens the task with the reason, which opens the next worker
  prompt. `abort` records the event only: a CLI cannot signal a live host worker session, so
  stop that session from the host.
- **`hive review --task ID --verdict pass|fail [--summary S] [--findings "a;b;c"]`** — appends
  an `arch_review` event to `.hive/events.jsonl`. The task must exist; `fail` needs at least
  one finding.
- **`hive anomalies list|ack [--json] [--all] [--ids a,b]`** — reads `.hive/anomalies.jsonl`
  (newest record per id wins); `ack` appends a `delivered` record instead of rewriting history.
- **`hive supervise status|pause|resume [--json] [--reason R]`** — composes state from
  `.hive/supervise/`, the task counts and the pending anomaly count.

`hive mcp` is a dependency-free stdio server: one newline-delimited JSON-RPC 2.0 message per
line, `initialize` / `notifications/initialized` / `ping` / `tools/list` / `tools/call`,
and stdout carries replies only. It exposes **20 tools**: `board`, `status`, the nine
`tasks_*` verbs (list, show, add, edit, split, supersede, reopen, retry, rm), `intervene`,
`intervene_abort`, `intervene_guide`, `review`, `anomalies_list`, `anomalies_ack`,
`supervise_status`, `supervise_pause` and `supervise_resume`. `hive init` merges this entry
into `.mcp.json`:

```json
{ "mcpServers": { "hive": { "command": "npx", "args": ["-y", "@d86e/hive", "mcp"] } } }
```

## Roles

`.hive/roles.yaml` is the one file the umbrella owns. It maps a role to the settings the runner uses:

```yaml
queen:
  adapter: dsh
  model: deepseek-pro
  prompt: .hive/roles/queen.md
```

`adapter` is the coding host (`dsh`, `claude`, `codex`; the runner defaults to `dsh`), `model` is passed to the adapter, and `prompt` is the contract file, resolved from the repository root and injected at the top of the task prompt. Inline maps (`queen: { model: deepseek-pro }`) are accepted too.

The queen contract is not a stub: `hive init` writes `.hive/roles/queen.md` (English) and
`.hive/roles/queen.zh-CN.md` (Chinese reference) from
`templates/roles/queen.md` / `templates/roles/queen.zh-CN.md`, covering the full
responsibility matrix — planning, ordering, supervision, failure triage, conflict handling,
quality gates, architecture review, test orchestration, conventions, knowledge management
and reporting — plus the hard boundaries (no code, no commit, no claim).

The four built-in roles are `queen`, `coder`, `tester` and `worker` (the generic executor).
`hive init` writes them but keeps an existing built-in contract; `hive init --force` refreshes
the built-in contracts (and the `queen.zh-CN.md` reference translation) from the templates and
appends any built-in missing from `.hive/roles.yaml`, so an older repository picks up contract
fixes. Custom role files and user-edited roles.yaml entries are never rewritten. `hive roles
rm` refuses built-ins: add a new role or rename instead.

| Command | What it does |
| --- | --- |
| `hive roles list [--json]` | name, adapter, model, prompt existence and whether the role is built-in |
| `hive roles add <name> [--adapter dsh] [--model M] [--prompt PATH] [--description TEXT] [--force]` | create a role and `.hive/roles/<name>.md`; `--force` updates an existing role and rewrites its contract |
| `hive roles rm <name> [--keep-file]` | drop a role from the yaml; built-in roles are refused; the contract is kept, `--keep-file` silences the hint |

`add` validates names (`^[a-z][a-z0-9-]{1,31}$`) and is byte-idempotent with `--force`. `--description TEXT` replaces the placeholder under `## Contract` in the generated `.hive/roles/<name>.md`: newlines are folded to spaces, the text is trimmed, and more than 2000 characters is rejected; `--force` writes the new description too. The file is read and written by a line-oriented subset parser — no YAML dependency — so comments, indentation and quoting in lines it does not change are preserved.

## How to know it works

`npm run test:e2e` is the acceptance gate: eight scenarios, real git and the real CLI
binaries in throwaway repositories (no mocks), one temporary repository per
scenario. Hive counts as working only when all eight pass:

1. **Overlapping announcements** — `hive claim src/a.ts` exits 0 for A; the same claim from B also
   exits 0 and reports A as an overlap; a `hive guard` from a third agent reports B; a commit lands
   while the path is announced — nothing is refused.
2. **TTL expiry** — an announcement taken with `--ttl 1s` is reported as an overlap while live
   and simply stops being reported after it expires (`sleep 1.4s`; B's claim still exits 0, now with no overlap).
3. **Advisory freeze** — `hive mode freeze` pauses dispatch: a normal task claim is refused with the reason,
   a `fix`-tagged task still claims, and `hive mode free` resumes. Announcements and writes are never blocked.
4. **Board visibility** — after a claim, `hive board --json` (and `refs/hive/v1/board/<agent>`)
   shows the agent, its task and its files.
5. **Merge on commit** — two writers edit different lines of the same file and
   commit in sequence; the later commit contains both changes (three-way merge),
   and `.git/hooks/pre-commit` runs merge-on-commit while chaining the hook it replaced.
6. **Stage chains** — a code → test task advances on `done` (stage `test`, stage state
   `pending`, task still `pending`); the tester's `done` finishes the task; an `onFail` stage
   rewinds to its target instead of failing the task.
7. **Reopen** — a `done` task reopens to `pending` with attempt + 1; a failed `--review-of` task
   reopens its upstream task.
8. **Packaging** — every local sibling is npm-packed and installed into a scratch project;
   the packed `@d86e/hive` carries the four core CLIs as dependencies, and its `init` wires
   a fresh repository from the umbrella's own node_modules with portable hooks and the full
   `.hive` scaffold (no global install on `PATH`).

The suite finds the sibling checkouts by default and accepts explicit binaries;
it needs the real CLIs, no install step:

```bash
HIVE_E2E_HIVE_BIN=/path/to/hive/bin/hive.js \
HIVE_E2E_CONSENSUS_BIN=/path/to/hive-consensus/bin/hive.js \
HIVE_E2E_TASKS_BIN=/path/to/hive-tasks/bin/hive-tasks.js \
HIVE_E2E_MOC_BIN=/path/to/merge-on-commit/bin/moc.js \
npm run test:e2e
```

Each scenario creates its own `git init` repository under the OS temp directory and
deletes it afterwards; the suite never writes to the checkouts it tests. On a machine
without the sibling checkouts and without the CLIs on PATH, the suite skips with the list
of missing binaries instead of failing — `npm test` (the unit suite) is enough for a
standalone checkout.

## Day-two operations

- **Lesson decay** — `hive recall` counts a recall and ranks by `wins - losses`;
  `hive lesson record` scores the lessons a task used, and `hive lesson stale` lists decayed
  advice read-only — nothing is deleted.
- **Archive and event rotation** — `hive gc --archive --before <ISO>` archives settled,
  unreferenced tasks into write-once batch refs, deletes their run refs, packs refs and
  trims `.hive/events.jsonl` (newest 4 MiB kept by default); it refuses while a task is claimed.
- **Read-only cross-repo watches** — `.hive/watch.json` lets the DSH supervisor observe another
  repository's refs and, when a watched change lands behind a green gate, record a
  `cross_repo_change` event or create an adapter task; the watched repository is never written.
- **Task-scope enforcement** — with `HIVE_TASK_ID` + `HIVE_TASK_SCOPE` exported (the runner does
  this for workers), the pre-commit hook refuses staged paths outside the task scope (exit 1);
  `.hive/` and `HIVE_SCOPE_ALLOW` are exempt, and missing/broken/disabled declarations fail open.

`hive gc --list`, `hive lesson record|stale`, scope enforcement and the watch format are documented in
[docs/OPERATIONS.md](docs/OPERATIONS.md); the panels expose the archive action in Settings.

## Token discipline

Every agent turn resends the growing conversation, so prompt tokens grow with the square of the
session length; tool outputs and repeated injections add on top. Eight disciplines keep the
curve down: one task per worker (done = stop), locate-before-read, output only the patch,
conclusion or commands, lessons by scope top-3, announcement deltas, a stable prompt prefix,
compression at the threshold, and reasoning strength chosen by complexity. The DeepSeek runtime
exposes `off`/`low`/`high`/`max`; Hive's task vocabulary adds `none` (read as `off`) and
`medium` (read as `high`).

Model and effort hints are capability-gated: they apply only when the host's "subagents may
choose their own model" switch is on and the value is on its authorized list. Otherwise —
switch off, unauthorized or unsupported — the worker inherits the parent, the run record carries
a capability-gap marker, and the task never fails. After dispatch the child Session's actual
model/effort is verified and a mismatch is recorded as the same gap. Subagents inherit the parent
by default; when the parent thinks, a subagent can still be set `off`/`low`. The queen adjusts
only herself
with `hive_set_model(provider, model, reasoningEffort)`, effective from the next step, and says
so honestly when the tool is unavailable.

The queen does this for you automatically, no request needed: she splits the goal into small
tasks (each task carries only its own context, and a failure reruns just that task), writes
precise scopes (workers read fewer unrelated files and fight over fewer files, so conflicts and
retries drop), asks workers for targeted reads (only the relevant snippets enter context),
segments long work into several tasks (short sessions keep history from growing with the square
of its length, and done = stop), and sets `effort` by complexity (mechanical work does not
think, only architecture gets `max`, and a simple change never pays for high thinking). You only
provide the goal and the acceptance — specifying tasks or scopes is optional, never required.
Details: [docs/OPERATIONS.md](docs/OPERATIONS.md).

## Deliberately not built

- No topology (mesh, ring, hierarchical): the board already shows who is doing what; a topology is accounting.
- No consensus protocol: the shared state is git refs; git already makes every write atomic.
- No tool catalogue: tools belong to the host, not the coordinator.
- No embedded model or vector store: lessons are text, scoped to a path; prove the cheap thing is insufficient before buying the expensive one.
- No write actions in the panel: seeing is the feature.

## Limits

- Single repository per swarm: hub-and-spoke adds remote workers over SSH, but the task tree stays
  single-writer (the hub); refs are local until you push them.
- Distributed sync implements hub-and-spoke only: remote claim CAS/retry, run-result sync and
  federated mode (multi-writer task tree, discovery) are documented next phases, not
  implemented. Presence is lease-derived — there is no heartbeat service.
- Announcements are advisory: hive-consensus installs no gate at all — only an announce-only pre-commit hook — and hooks can be bypassed (`--no-verify`).
- The runner is not a scheduler: it never decides *when* to work, only *how* one round proceeds.
- Text lessons only; retrieval is by path and substring.
- Not built for millisecond realtime or very high concurrency: each unit of work is a git ref
  plus a local process.

## License

MIT