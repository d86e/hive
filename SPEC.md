# Hive umbrella contract

Status: 0.3.0.

## 1. Scope

The umbrella owns no state beyond the role configuration it scaffolds. It writes `.hive/roles.yaml`, scaffolds the role contracts and the project DSH skill, and routes subcommands. The coordinator role contract and its governance model (responsibility matrix, gate pipeline, ADR/conventions skeletons) are documented in [docs/QUEEN.md](docs/QUEEN.md).

## 2. init

```
hive init [--force]
```

1. moc init
2. hive init (hive-consensus)
3. hive-tasks init
4. write .hive/roles.yaml and .hive/roles/{queen,coder,tester}.md when missing
5. write .hive/roles/queen.zh-CN.md (reference translation of the queen contract)
6. write .dsh/skills/hive-queen/SKILL.md (project skill discovered by DSH from
   <repo>/.dsh/skills/<name>/SKILL.md; frontmatter requires name + description)

Existing files are kept; --force rewrites them. Exit 1 if any init step fails.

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

### Queen coordination contract

The scaffolded queen contract (`templates/roles/queen.md`) is the coordinator role, not
just a planner: fine-grained planning (one independently verifiable operation per card,
mandatory acceptance, 50 cards by default with `0` = unlimited), ordering and throttling,
a patrol loop, failure triage with recorded interventions, conflict handling, quality and
architecture review, gate orchestration (`gate:group` -> `gate:overall` -> release), and
architecture/convention governance. The Chinese reference is
`templates/roles/queen.zh-CN.md`. The operational checklist with command examples and the
ADR/CONVENTIONS/AGENTS skeletons is the `hive-queen` skill
(`templates/skills/hive-queen/SKILL.md`), written to `.dsh/skills/hive-queen/SKILL.md`.
The host behaviour (anomaly digest injection, patrol, gate filtering, arch-review audit,
interventions/escalation) lives in `dsh-hive-runner` 0.7+.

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
