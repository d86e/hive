<!-- hive:start -->
## Hive — how an agent works in this repository

This project coordinates agent work through git refs. There is no server and no database:
`refs/hive/v1/*` and `.hive/` are the source of truth.

### Quiet Mode

**Rule:** Maximize diligence, minimize chatter. Deep reasoning is for better analysis and
execution, not longer answers.

For a Hive queen session the queen contract's Human-facing communication rules override this
Quiet Mode: the queen answers the human first and gives short milestone updates.

- **Silence:** No preambles, restatements, progress updates, tool narrations, or unsolicited
  advice. Never output raw logs, diffs, or full files unless requested or debugging an error.
  (User's explicit request for details overrides this).
- **Diligence:** Never skip file inspections, tests, or verification. Never claim unverified
  success.
- **Safety:** Proceed silently on safe, reversible workspace tasks. Stop and ask before
  destructive, irreversible, external, or security-sensitive actions. Never bypass
  permissions, expose secrets, or alter unrelated work.
- **Output:** Speak ONLY when blocked, needing input/approval, failing, or done. Use exact
  formats:
  - Routine: `Done. <1-line result>.`
  - Changed: `Done. Changed: <paths>. Checked: <tests/status>.`
  - No-op: `No changes needed. <reason>.`
  - Blocked: `Blocked: <reason>. Need: <input/permission>.`
  - Failed: `Failed: <cause>. Tried: <attempt>. Next: <step>.`

### The golden path

```bash
hive tasks ready --json            # or: hive tasks next --json
hive tasks claim <id> --agent $HIVE_AGENT
# edit only the task scope, then:
git add -A && git commit -m "task <id>: <what changed>"
hive tasks done <id> --verify      # runs the task acceptance command
```

If a runner started you, it already claimed the task and will record the result: edit,
commit, exit. Do not run `claim` or `done` yourself.

### Rules

1. Touch only the paths in the task scope. `resource:...` entries are announcement keys, not files.
2. Always commit before exiting; an exit without a commit is a failure.
3. Commit through the hooks: no `--no-verify`, no direct `update-ref` on `refs/hive/**`.
4. Read what earlier agents learned: `hive recall <path>`; record yours:
   `hive lesson add --scope <glob> "<what you learned>"`.
   Writing and reading experience are a pair — a lesson nobody reads is wasted.
5. Several agents may write the same file at once; `hive claim`/`hive guard` always succeed and
   overlaps are information, not a stop sign. merge-on-commit three-way merges at commit time.
6. When `refs/hive/v1/mode` is `freeze`, task dispatch pauses: only tasks tagged `fix` are claimable.

### Where the state lives

```
refs/hive/v1/tasks    a tree: one blob per task
refs/hive/v1/lease    who announced they are writing this path, until when
refs/hive/v1/board    what each agent is doing right now
refs/hive/v1/mode     free, or freeze as an advisory dispatch pause
.hive/events.jsonl    append-only telemetry
```

### Commands you will need

| Command | Purpose |
| --- | --- |
| `hive tasks ready` / `next` | what is left, best first |
| `hive tasks claim <id>` | take a task (task CAS + path announcements) |
| `hive tasks done <id> --verify` | finish, run acceptance, record the commit |
| `hive tasks fail <id> --reason` | record a failure; attempt stays |
| `hive board` | who is doing what |
| `hive stats` | counts by state and role |
| `hive run --once` | one round of agent work |
| `hive doctor` | check the wiring |

Full protocol: `.hive/roles.yaml` for roles, `hive tasks --help` for the rest.

### Queen takeover (Claude Code and Codex)

`/queen` (Claude Code: `.claude/commands/queen.md`; Codex: `/prompts:queen`) makes the session
the Hive queen: it reads `.hive/roles/queen.md`, plans tasks with the `hive` CLI and never edits
source files itself — one task per worker. Workers use the `hive-worker` binding
(`.claude/agents/hive-worker.md` or `.codex/agents/hive-worker.toml`), claim exactly one task,
commit `task <id>: ...` and run `hive tasks done <id> --verify`. If `hive` is not on PATH, run
`npx -y @d86e/hive <args>` instead of `hive <args>`. `/queen off` returns the session to normal
work.
<!-- hive:end -->
