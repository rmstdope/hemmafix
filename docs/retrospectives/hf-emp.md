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
