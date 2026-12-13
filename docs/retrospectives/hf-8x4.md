# hf-8x4 — retrospective

- **Implementer:** Rogue
- **Date:** 2026-12-13
- **PR:** #268

## The shutdown tests timed out in a full local e2e run with four workers

**What happened.** `E2E_WORKERS=4 pnpm run test:e2e` passed 585 and failed 3, all in
`e2e/shutdown.spec.ts` (30 s timeouts; the event-stream case waiting for `/api/events`).
`shutdown.spec.ts` alone on one worker then passed 4 of 4 in 12 s. The diff did not touch the server.
**Why.** Not established. The difference seen is what else ran at the same time.
**Cost.** A few minutes.
**Prevent by.** A step in the root `CLAUDE.md` *Testing*: after a run with more than two workers,
re-run a failing `shutdown.spec.ts` alone before reading it as a fault in the diff; if it recurs,
find out why it needs the machine to itself.
**Seen before.** `docs/retrospectives/hf-g2o.md`: a `shutdown.spec.ts` case failing under load.

## The command guard refused a shell loop

**What happened.** A command running the fast gate in a `for` loop was blocked before it started:
the Axis guard cannot resolve paths built from shell variables. An earlier one that only grepped
`.env` was blocked too, as that file is excluded.
**Why.** The guard analyses the command text.
**Cost.** Two rewritten commands.
**Prevent by.** A note in `.cerebro/traps.md`: write gate and wait commands with literal paths and no
loop variables or `$(...)` where the guard runs, and never name `.env` in a command.
**Seen before.** none found.
