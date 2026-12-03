# Hive

**English** · [简体中文](README.zh-CN.md)

[![CI](https://github.com/d86e/hive/actions/workflows/ci.yml/badge.svg)](https://github.com/d86e/hive/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**One command entry for a swarm that lives in git refs. Hive wires the four tools together, writes the role contracts, and routes every subcommand — so people and agents only remember one word.**

```bash
npx @thf85/hive init
hive tasks add --title "auth takes an object" --role coder --scope src/auth.ts
hive run --once --agent w1
hive panel
```

## What it wires

| Piece | Role |
| --- | --- |
| [merge-on-commit](https://github.com/d86e/merge-on-commit) | commit-time three-way merge |
| [hive-consensus](https://github.com/d86e/hive-consensus) | leases, board, mode, verdicts, lessons |
| [hive-tasks](https://github.com/d86e/hive-tasks) | task cards in one tree |
| [hive-runner](https://github.com/d86e/hive-runner) | one round of agent work |
| [hive-panel](https://github.com/d86e/hive-panel) | read-only board |

`hive init` runs moc init, hive init and hive-tasks init, then writes:

```
.hive/roles.yaml          queen / coder / tester -> model, prompt
.hive/roles/queen.md      plans, never codes
.hive/roles/coder.md      scope, commit, acceptance
.hive/roles/tester.md     evidence, not features
```

Existing files are kept; pass --force to rewrite them.

## Commands

| Command | Goes to |
| --- | --- |
| hive init | the three inits + role files |
| hive tasks <cmd> | hive-tasks |
| hive run <cmd> | hive-runner |
| hive plan --goal ... | hive-runner plan (the queen) |
| hive board / mode / claim / release / renew / verdict / learn / recall / events | hive-consensus |
| hive commit ... | merge-on-commit |
| hive stats [--since 24h] [--json] | hive-tasks stats |
| hive panel | hive-panel |
| hive doctor | wiring check |

## Resolution

Each underlying binary is found in this order: an env override (HIVE_TASKS_BIN,
HIVE_BIN, HIVE_RUN_BIN, MOC_BIN, HIVE_PANEL_BIN), then node_modules, then PATH.

## Design

- No state of its own: the umbrella only routes and scaffolds.
- Every subcommand is the underlying CLI verbatim; nothing is wrapped or hidden.
- init is idempotent; --force is the only way to overwrite role files.

## Limits

- Requires the two CLIs to be installed (or pointed at with the env overrides).
- The panel is optional; hive panel reports a missing hive-panel instead of failing.

## License

MIT