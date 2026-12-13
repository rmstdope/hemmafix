# hf-04d — retrospective

- **Implementer:** Wolverine
- **Date:** 2026-12-13
- **PR:** #270

## A shutdown test's own server never answered in a parallel local e2e run

**What happened.** In a full local run with `E2E_WORKERS=3`,
`e2e/shutdown.spec.ts` "the server exits promptly on SIGTERM when an event stream is asked for
afterwards" (mobile) timed out waiting for `/healthz` of the server it had started: `fetch failed`
for 30 s. The change touched only client components. The spec passed when run again alone, and in
the two later full runs.

**Why.** Not established.

**Cost.** One extra run and reading the failure, a few minutes.

**Prevent by.** `e2e/shutdown.spec.ts` `withServer`: put the started server's `stderr` and exit code
in the failure message of the `/healthz` wait, so the next time says why it did not answer.

**Seen before.** `docs/retrospectives/hf-9yc.md` and `hf-u4z.md` are about the same spec, but a slow
exit, not a server that never answered.

## The content-exclusion guard refused ordinary commands

**What happened.** The Axis guard hook blocked a command that only listed the variable names of the
worktree's `.env` (an excluded file, and the whole compound command with it), one that used
`$(…)` to run the project's gate in the background, and one with a long `sed` expression, which it
read as a file name ("File name too long").

**Why.** The hook reads file paths out of the command line, and refuses what it cannot resolve.

**Cost.** Three refused calls and their reruns. The gate had to be run leg by leg instead of by the
`produce-bead` recipe for a background process.

**Prevent by.** In `.claude/skills/produce-bead` *Waiting, without ending your run*: give the gate
recipe with literal paths and no `$(…)`, and say to change files with the edit tool, not `sed`.

**Seen before.** None found.
