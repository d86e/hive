# Changelog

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