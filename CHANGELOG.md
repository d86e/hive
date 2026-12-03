# Changelog

## [0.1.0] - 2026-12-04

### Added

- hive init: runs moc init, hive init and hive-tasks init, then writes .hive/roles.yaml
  and the queen / coder / tester role contracts (idempotent, --force to overwrite).
- Unified routing: tasks, run, plan, commit, stats, panel, and the consensus commands
  (board, mode, claim, release, renew, verdict, learn, recall, events).
- hive doctor: checks git, HEAD, the four binaries, the task ref, roles.yaml, the hook.