# Hive umbrella contract

Status: 0.3.0.

## 1. Scope

The umbrella owns no state beyond the role configuration it scaffolds. It writes `.hive/roles.yaml`, scaffolds the role contracts and the project DSH skill, and routes subcommands. The coordinator role contract and its governance model (responsibility matrix, gate pipeline, ADR/conventions skeletons) are documented in [docs/QUEEN.md](docs/QUEEN.md).

## 2. init

```
hive init [--force] [--stealth]
```

1. hive-consensus init
2. hive-tasks init
3. merge-on-commit init — last, so its commit hook chains the consensus hook
4. enable git rerere locally (`git config --local rerere.enabled true`, idempotent;
   `rerere.autoupdate` is never set, so a reused resolution is never staged silently)
5. write .hive/roles.yaml and .hive/roles/{queen,coder,tester,worker}.md when missing
6. write .hive/roles/queen.zh-CN.md (reference translation of the queen contract)
7. write .dsh/skills/hive-queen/SKILL.md (project skill discovered by DSH from
   <repo>/.dsh/skills/<name>/SKILL.md; frontmatter requires name + description);
   with `--stealth` the skill stays in .hive/skills/hive-queen/SKILL.md
8. install the `hive guard` PreToolUse hook in .claude/settings.json (write tools
   Write/Edit/MultiEdit; unreadable JSON is left alone and reported); with `--stealth`
   the hook goes to .claude/settings.local.json instead
9. sync the marked block in AGENTS.md (`<!-- hive:start -->` … `<!-- hive:end -->`);
   with `--stealth` a tracked AGENTS.md is skipped and reported instead

Existing files are kept. `--force` refreshes the template-managed scaffolding: it rewrites
the built-in contracts (queen, coder, tester, worker and the `queen.zh-CN.md` reference
translation) from the templates and appends a missing built-in role to `.hive/roles.yaml`;
custom role files and existing roles.yaml entries are never rewritten. Exit 1 if any init
step fails. The built-in roles are `queen`, `coder`, `tester` and `worker` (the generic
executor).

`--stealth` installs the same capability into a repository the caller does not own, without
writing anything the upstream repository would see:

- it writes exactly one ignore file: `.git/info/exclude` (a local, never committed file)
  with a marked block listing `.hive/`, `.claude/settings.local.json` and a local
  `AGENTS.md`; `.gitignore` is never created, edited or appended to — the upstream ignore
  rules stay byte-identical — and re-running rewrites the block instead of duplicating it;
- tracked files are never modified: a tracked `AGENTS.md` or `.claude/settings.json` is
  skipped and printed as `skipped`; a tracked `.claude/settings.local.json` is skipped too,
  and nothing tracked is created or rewritten;
- the guard hook is written to `.claude/settings.local.json`; git hooks still go to
  `.git/hooks`; roles, the queen skill and lessons stay under `.hive/`;
- the command prints the `excluded` and `skipped` lists;
- `--stealth` outside a git repository exits 1 (there is no `.git/info/exclude`).

## 3. roles

```
hive roles list [--json]
hive roles add <name> [--adapter dsh] [--model M] [--prompt PATH] [--description TEXT] [--force]
hive roles rm <name> [--keep-file]
```

`.hive/roles.yaml` maps a role name to `adapter`, `model` and `prompt` (the contract file,
resolved from the repository root); inline flow maps are accepted. `list` reports name,
adapter, model, whether the prompt file exists and whether the role is built-in. `add` upserts one role entry and writes
`.hive/roles/<name>.md`; names match `^[a-z][a-z0-9-]{1,31}$` and a duplicate is an error
unless `--force` rewrites the entry and its contract. `--description TEXT` replaces the
placeholder under `## Contract` in the generated contract: newlines are folded to
spaces, the text is trimmed and more than 2000 characters is rejected. `rm` deletes the
entry but keeps the contract file, unless `--keep-file` silences the hint. The four built-in
roles cannot be removed: `rm` refuses them with a hint to add or rename instead. The parser
is a zero-dependency, line-oriented subset of YAML; unchanged lines keep their comments,
indentation and quotes.
Exit 2 for argument errors (bad name, duplicate, unknown option), exit 1 outside git or
without `.hive` (run `hive init` first).

### Queen coordination contract

The scaffolded queen contract (`templates/roles/queen.md`) is the coordinator role, not
just a planner. **It never implements**: `subagent`/`subagent_fork`/`subagent_claude_code`
and direct execution of the work are forbidden; a goal becomes Hive tasks (`add`/`plan`,
each with acceptance) and the supervisor dispatches them — a violation leaves the board empty
and is a production incident. Every turn the queen first classifies the intent (chitchat / progress question / goal change / direction discussion / clarification / explicit execution request): chat, progress and questions never create tasks, and a discussion creates them only when the human asks to execute (uncertain = discussion). The classification is silent; it is explained only when the interpretation changes what the human would expect (e.g. a request that sounds like execution is treated as discussion). Her tool boundary is explicit: reading uses `read`/`grep`/`glob`/`web_*`; task and state changes use only the `hive_*` tools; `write`/`edit`/`apply_patch`/`bash`/`cua` (any file-modifying or command-executing tool) are forbidden, as are `claim`/`done`/`fail` — claiming and finishing belong to workers/supervisors, and implementation is always delegated to supervisor-dispatched workers. The contract then covers fine-grained planning (one
independently verifiable operation per task, mandatory acceptance, 50 tasks by default with
`0` = unlimited), ordering and throttling,
a patrol loop, failure triage with recorded interventions, conflict handling, quality and
architecture review, gate orchestration (`gate:group` -> `gate:overall` -> release),
architecture/convention governance, and **goal evolution + task lifecycle**: classify every
human message as a goal change (add/modify/delete/narrow/widen), state it, adjust the tree with
`edit`/`split`/`supersede`/`rm` (hive-tasks 1.9+), evaluate the impact on running/claimed/
done tasks, write `task_edit`/`task_split`/`task_supersede` and `queen_intervention` events
and report what changed, why and which tasks were affected. Autonomy: inside a confirmed goal
the queen decides and acts on her own; only a changed/too-ambiguous goal, conflicting
requirements, irreversible/high-cost actions, or a third failed intervention on one task go to
the human. The Chinese reference is
`templates/roles/queen.zh-CN.md`. The operational checklist with command examples and the
ADR/CONVENTIONS/AGENTS skeletons is the `hive-queen` skill
(`templates/skills/hive-queen/SKILL.md`), written to `.dsh/skills/hive-queen/SKILL.md`.
The host behaviour (anomaly digest injection, patrol, gate filtering, arch-review audit,
interventions/escalation/abort/supersede, lifecycle tools) lives in `dsh-hive-runner` 0.8+.

## 4. Routing

| Subcommand | Core |
| --- | --- |
| tasks | hive-tasks |
| gc | hive-tasks gc (--archive [--before ISO] [--keep-events-mb N] / --list) |
| run, plan | hive-runner |
| board, mode, claim, guard, release, renew, verdict, lesson, recall | hive-consensus |
| hook | hive-consensus (internal: invoked by the installed git hook) |
| commit | merge-on-commit |
| stats | hive-tasks stats |
| panel | hive-panel |

Arguments and the exit code are passed through unchanged. Only the names listed above are
routed; anything else is rejected with `hive: unknown command` (exit 2). Lessons are
recorded with `hive lesson add --scope <glob> <text>`, curated with
`hive lesson record|stale`, and read back with `hive recall`. When a routed core binary is
missing, the router prints the package name, its `npm i -g <package>` install and the
matching `HIVE_*_BIN` override, and exits 127.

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

Checks: git repository, HEAD, the four binaries, git rerere, the task ref, roles.yaml, the
pre-commit hook and the `hive guard` PreToolUse hook. Exit 1 when any check warns.

## 7. sync (distributed, hub-and-spoke)

```
hive sync init --role hub|worker --remote <ssh> [--name NAME]
hive sync once
hive sync loop [--interval SECONDS]
hive nodes list [--json]
```

Configuration is `.hive/sync.json` (`v`, `role`, `remote`, `name`). `sync once` fetches
`refs/hive/v1/*` from the remote into `refs/hive/sync/remote/*`, pushes local refs with
`--force-with-lease=<ref>:<fetched sha>` (a rejected push exits 2 with a re-read hint), and
adopts refs it did not push. The hub is the only writer of task definitions (`tasks`,
`mode`); a worker never pushes those. `sync loop` repeats `once` in the foreground at the
given interval (no daemon).

`hive nodes list` derives node presence from leases and the board: a node is online while at
least one of its leases is unexpired; there is no heartbeat ref, and current task / last
activity / running count are computed from `refs/hive/v1/lease`,
`refs/hive/v1/board` and `refs/hive/v1/tasks`. Exit 2 for argument errors and push rejection,
1 outside git, without config, or when the remote is unreachable. Federated mode (federated
queens) is not implemented; see docs/DISTRIBUTED.md §11.

## 8. Non-goals

- No state, no database, no daemon.
- No reimplementation of the underlying commands.
