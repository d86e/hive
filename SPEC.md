# Hive umbrella contract

Status: 0.1.0.

## 1. Scope

The umbrella owns no state. It scaffolds configuration and routes subcommands.

## 2. init

```
hive init [--force]
```

1. moc init
2. hive init (hive-consensus)
3. hive-tasks init
4. write .hive/roles.yaml and .hive/roles/{queen,coder,tester}.md when missing

Existing role files are kept; --force rewrites them. Exit 1 if any init step fails.

## 3. Routing

| Subcommand | Core |
| --- | --- |
| tasks | hive-tasks |
| run, plan | hive-runner |
| board, mode, claim, release, renew, verdict, learn, recall, events, status | hive-consensus |
| commit | merge-on-commit |
| stats | hive-tasks stats |
| panel | hive-panel |

Arguments and the exit code are passed through unchanged.

## 4. Binary resolution

env override -> node_modules/<pkg> -> PATH. Overrides: HIVE_TASKS_BIN, HIVE_BIN,
HIVE_RUN_BIN, MOC_BIN, HIVE_PANEL_BIN.

## 5. doctor

Checks: git repository, HEAD, the four binaries, the task ref, roles.yaml, the pre-commit
hook. Exit 1 when any check warns.

## 6. Non-goals

- No state, no database, no daemon.
- No reimplementation of the underlying commands.