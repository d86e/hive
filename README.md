# Hive

**English** · [简体中文](README.zh-CN.md)

[![CI](https://github.com/d86e/hive/actions/workflows/ci.yml/badge.svg)](https://github.com/d86e/hive/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

## A swarm of AI agents that coordinates itself inside git

**No server. No database. No daemon. No SDK.** Just 3,679 lines of dependency-free JavaScript
that give you task cards, path leases, merge-safe commits, an agent runner, a planner and a
board — every piece of state stored as a git ref or a file in the repository you already push.

```bash
npx @thf85/hive init
hive tasks add --title "auth takes an object" --role coder --scope src/auth.ts
hive run --once --agent w1
hive panel
```

## The bet

Agent frameworks usually start with a control plane: a server to schedule, a queue to
dispatch, a database to remember, and a catalogue of tools to call. The coordination then
lives beside your repository, and your repository becomes a payload the control plane copies
around.

Hive takes the opposite bet. **Everything a swarm must agree on already fits in git:**
who is working on what (a board of refs), what is left (a tree of cards), who may touch a
path (a lease with an expiry), and whether it worked (a verdict note). Git already gives us
atomic compare-and-swap, content addressing, history and diffs. We do not need a second
database; we need to stop treating git as only a place to put the finished diff.

That is why the whole thing is small: there is no state to keep in sync, no process to
supervise, and no protocol version to negotiate. Each tool reads and writes the same refs,
and any of them can be replaced by anything that speaks the same commands.

## What you get

| Capability | What it means |
| --- | --- |
| **Task cards** | Every unit of work is a card in one git tree: goal, scope, dependencies, priority, acceptance command, attempt count, result commit. Ready and next are computed, never stored. |
| **Path and resource leases** | A claim takes an expiring lease on every path or resource the card names. Exit code 2 means someone else holds it. Expired leases are reclaimable, so a crashed agent does not strand a card. |
| **Merge-safe commits** | Concurrent commits are merged three ways at commit time. A real conflict is committed with markers and queued as a card, so the queue never stalls on it. |
| **One round of execution** | Triage conflicts, take ready cards, spawn one agent per card, renew claims at 60% of the TTL, verify on a HEAD snapshot, record done or fail. Then exit — cron, CI or a terminal decides when the next round runs. |
| **A queen that plans** | A planner role turns one goal into a validated plan.json: every card must carry an acceptance command, at most eight cards by default, dependencies only where they are real. |
| **Verification, not self-report** | An agent that exits without a commit has failed. Acceptance runs against a clean snapshot of the commit (`git archive`), not the working tree, so a test never sees another agent half-finished edit. |
| **A board** | Read-only view of agents, task lanes and the event tail, served from the same refs. |
| **One entry point** | `hive init` wires the tools and writes role contracts; every subcommand routes to the tool that owns it. |

## Why it stays light

| Decision | What it removes |
| --- | --- |
| State lives in refs and files | No database, no migrations, no backup story, no sync bug |
| Compare-and-swap instead of locks | No lock service, no deadlock, no leader |
| Leases are efficiency, merge is correctness | A missed lease cannot corrupt the repository |
| Conflicts are committed, not blocked | The queue never waits on a human |
| The runner exits after one round | No daemon, no supervision tree, no stuck process |
| Zero runtime dependencies | No supply chain, no install step, no version matrix |

## By the numbers

| | |
| --- | --- |
| 5 tools + 1 entry point | merge-on-commit, hive-consensus, hive-tasks, hive-runner, hive-panel, hive |
| 3,679 lines | all source, including the CLIs; zero runtime dependencies |
| 55 test scenarios | concurrency races, lease expiry, merge conflicts, crash recovery, acceptance gates |
| 35+ commands | tasks, leases, board, mode, verdicts, lessons, run, plan, stats, doctor |
| 4 refs + 1 file | `refs/hive/v1/tasks`, `lease`, `board`, `mode`, and `.hive/events.jsonl` |

## The five tools

| Tool | Question it answers |
| --- | --- |
| [merge-on-commit](https://github.com/d86e/merge-on-commit) | did anyone lose their changes? |
| [hive-consensus](https://github.com/d86e/hive-consensus) | who is doing what, and may I touch this? |
| [hive-tasks](https://github.com/d86e/hive-tasks) | what is left, in what order, is it done? |
| [hive-runner](https://github.com/d86e/hive-runner) | who starts the agents? |
| [hive-panel](https://github.com/d86e/hive-panel) | what is happening right now? |

## Commands

| Command | Goes to |
| --- | --- |
| `hive init [--force]` | the three inits + `.hive/roles.yaml` + role contracts |
| `hive tasks <cmd>` | hive-tasks (add, ready, next, claim, done, fail, retry, block, plan, stats) |
| `hive run <cmd>` | hive-runner (one round; --concurrency, --budget, --shadow, --timeout) |
| `hive plan --goal ...` | the queen writes plan.json; `--apply` creates the cards |
| `hive board / mode / claim / release / renew / verdict / learn / recall / events` | hive-consensus |
| `hive commit ...` | merge-on-commit |
| `hive stats [--since 24h]` | cards and runs, aggregated |
| `hive panel [--port 7717]` | the read-only board |
| `hive doctor` | checks git, HEAD, binaries, the task ref, roles, the hook |

## What it refuses to be

- No topology (mesh, ring, hierarchical): leases already express exclusion, and a topology is just accounting.
- No consensus protocol: there is no shared state that needs one.
- No tool catalogue: tools belong to the host, not the coordinator.
- No embedded model or vector store: lessons are text, scoped to a path; prove the cheap thing is insufficient before buying the expensive one.
- No write actions in the panel: seeing is the feature.

## Limits

- Single machine, single repository; refs are local until you push them.
- Leases are advisory: the gate is a hook, and hooks can be bypassed (`--no-verify`).
- The runner is not a scheduler: it never decides *when* to work, only *how* one round proceeds.
- Text lessons only; retrieval is by path and substring.

## License

MIT