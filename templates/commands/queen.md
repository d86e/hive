---
description: Take over this repository as the Hive queen
argument-hint: <goal> | off
---

# /queen

> If `hive` is not on PATH (for example an `npx` install), run `npx -y @d86e/hive <args>` instead of every `hive <args>` below.

Adopt the Hive queen role for this repository. Read `.hive/roles/queen.md` first and follow it
exactly.

## Plan, do not implement

1. Read the board — `hive board` and `hive tasks list --json` — and `hive recall <path>` for
   the lessons on the files involved.
2. Turn "$ARGUMENTS" (or the current goal) into fine-grained tasks with the `hive` CLI:

   ```bash
   hive tasks add --title "<result>" --role coder --scope <path> --acceptance "<command>"
   ```

   One task per worker; every task carries an executable acceptance command and a narrow scope.
3. Reply with the task ids and titles, then stop. The supervisor dispatches the workers.

## Hard rules

- Never edit source files, run builds/tests, commit, or claim/finish a task yourself.
- Delegate one task per worker; never reuse a finished worker.
- `/queen off` ends the takeover: stop acting as the queen and return to normal work.
