# Hive umbrella contract

Status: 0.2.3.

## 1. Scope

The umbrella owns no state beyond the role configuration it scaffolds. It writes `.hive/roles.yaml`, scaffolds the role contracts and routes subcommands.

## 2. init

```
hive init [--force]
```

1. moc init
2. hive init (hive-consensus)
3. hive-tasks init
4. write .hive/roles.yaml and .hive/roles/{queen,coder,tester}.md when missing

Existing role files are kept; --force rewrites them. Exit 1 if any init step fails.

## 3. roles

```
hive roles list [--json]
hive roles add <name> [--adapter dsh] [--model M] [--prompt PATH] [--description TEXT] [--force]
hive roles rm <name> [--keep-file]
```

`.hive/roles.yaml` maps a role name to `adapter`, `model` and `prompt` (the contract file,
resolved from the repository root); inline flow maps are accepted. `list` reports name,
adapter, model and whether the prompt file exists. `add` upserts one role entry and writes
`.hive/roles/<name>.md`; names match `^[a-z][a-z0-9-]{1,31}$` and a duplicate is an error
unless `--force` rewrites the entry and its contract. `--description TEXT` replaces the
placeholder under `## Contract` in the generated contract: newlines are folded to
spaces, the text is trimmed and more than 2000 characters is rejected. `rm` deletes the
entry but keeps the contract file, unless `--keep-file` silences the hint. The parser is a
zero-dependency,
line-oriented subset of YAML; unchanged lines keep their comments, indentation and quotes.
Exit 2 for argument errors (bad name, duplicate, unknown option), exit 1 outside git or
without `.hive` (run `hive init` first).

## 4. Routing

| Subcommand | Core |
| --- | --- |
| tasks | hive-tasks |
| run, plan | hive-runner |
| board, mode, claim, release, renew, verdict, learn, recall, events, status | hive-consensus |
| hook | hive-consensus (internal: invoked by the installed git hook) |
| commit | merge-on-commit |
| stats | hive-tasks stats |
| panel | hive-panel |

Arguments and the exit code are passed through unchanged.

## 5. Binary resolution

env override -> the repository's node_modules/<pkg> -> the umbrella's own installed
dependencies -> PATH. Overrides: HIVE_TASKS_BIN, HIVE_BIN, HIVE_RUN_BIN, MOC_BIN,
HIVE_PANEL_BIN.

The umbrella declares hive-consensus, hive-tasks, hive-runner and merge-on-commit as
dependencies (not optional). npm installs them with the umbrella, nested under the package
or hoisted next to it in the same node_modules; both layouts are resolved, which is what
makes `npx @d86e/hive init` work without a global install. The umbrella's own dependencies
are tried before PATH so a stale global command cannot shadow the versions npx installed.

## 6. doctor

Checks: git repository, HEAD, the four binaries, the task ref, roles.yaml, the pre-commit
hook. Exit 1 when any check warns.

## 7. Non-goals

- No state, no database, no daemon.
- No reimplementation of the underlying commands.
