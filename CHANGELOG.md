# Changelog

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