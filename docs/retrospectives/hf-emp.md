# hf-emp: this machine's path guard refuses shell commands the producer skill writes out

## What happened
Two Bash calls were refused by a `PreToolUse` hook (Axis guard) on the navigator's machine.
1. A command that ended with `ls .env node_modules`, to check the worktree's setup, was blocked as
   access to an excluded file. The whole command was refused, so the plan it wrote with a heredoc
   and saved to the bead did not happen either.
2. A command starting the gate in the background, with `S=…`, a `for` loop, `$(…)` and `$!`, was
   blocked because the guard cannot resolve file paths behind variables.

## Why
The guard reads the command text. It excludes every `.env` path, and refuses commands whose paths it
cannot determine. `produce-bead`'s *Waiting, without ending your run* recipe (`nohup … &`, `echo $!`,
`$(cat …)` elsewhere) is that second kind.

## Cost
A few minutes: the plan file and one commit had to be redone. The gate ran as one literal `&&` chain
in a background call instead of the skill's pid-and-exit-file recipe.

## Prevent by
A line in `.cerebro/traps.md`: on this machine never name a `.env` file in a command, and write gate
commands with literal paths, one call, no variables or `$(…)`.

## Seen before
No earlier retrospective mentions it.

## Two refactorings of the same forms were built at once

### What happened
hf-emp (focus on the save button) and hf-04d (a failed save keeps what was typed) both rewrote every
save form. Both were filed by the same weekly sweep and built in parallel. hf-emp's pull request #269
was sent back from shipping twice for conflicts, the second time after hf-04d (#270) merged, which
had also solved part of it another way (`focusableWhenDisabled`, its own focus for calendar fields).

### Why
Neither bead depended on the other on the board, although their *Where* lists name the same files.

### Cost
A conflict in 13 files, a changed decision about Kalender's focus, a second full gate and another
review. Two ways to keep focus on a busy button now exist, `focusableWhenDisabled` and `PendingButton`.

### Prevent by
A step in the ranking or filing of Refactoring beads (`.cerebro/cerebro/agents/architect.md` or the
orchestrator's ranking): add a dependency between beads whose *Where* lists share files.

### Seen before
No earlier retrospective mentions it.
