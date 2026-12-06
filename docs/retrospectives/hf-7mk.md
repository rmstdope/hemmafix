# hf-7mk — retrospective

- **Implementer:** Cyclops
- **Date:** 2026-12-06
- **PR:** #239

## A coin assertion on the pill passed with the tick giving no coins

**What happened.** An e2e assertion on the coin pill after a tick stayed green with the app broken to
give 0 coins.
**Why.** The pill counts up optimistically, before the server has answered.
**Cost.** One extra RED round.
**Prevent by.** In `.cerebro/traps.md`: reload before asserting what the server gave.
**Seen before.** None found.

## Local `test:int` timed out under machine load

**What happened.** Integration tests failed on 5 s timeouts at load averages of 100-240, also with
`--no-file-parallelism`.
**Why.** Load from outside this worktree.
**Cost.** About 40 minutes.
**Prevent by.** A longer `testTimeout` for the integration project in the Vitest configuration.
**Seen before.** hf-g2o, hf-j0n, hf-998, hf-5rp, hf-78l, hf-qjk, hf-6nq.

## The pull request conflicted with test-slimming work, and one requirement line stopped being true

**What happened.** `ship` returned #239 for a conflict. hf-2sf, merged meanwhile, had removed the
child's "sees the coming days" test, so CAL-1's line named a spec that no longer showed a child any
events.
**Why.** This bead and hf-2sf and hf-koj were built at the same time on the same specs; the
conflict markers did not touch `e2e/calendar.spec.ts`, so only rereading the requirement showed it.
**Cost.** A second pass: rebase, one more assertion, another review.
**Prevent by.** A dependency edge, set at filing, between a bead that names proofs and open beads
that thin the same specs.
**Seen before.** None found.
