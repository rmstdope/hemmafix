# hf-nd0 — retrospective

- **Producer:** Cyclops
- **Date:** 2026-12-05
- **PR:** #222

## A spec's second add turned CI red: two "Uppgiften är tillagd" notices

**What happened.** On head 4feaa80, `e2e-shard (5)` failed on
`[mobile] › e2e/bonus.spec.ts` "a bonus chore comes back by itself": `addBonus` runs twice in a row
and `getByText("Uppgiften är tillagd")` resolved to 2 elements. The PR did not touch that spec.

**Why.** The first add's notice was still showing when the second appeared. When it passed, the
second call could also be satisfied by the first notice alone, before its own chore was saved.

**Cost.** One return from shipping, a new producer pass, another review and CI run.

**Prevent by.** A helper that adds something and may be called twice proves each add by what it
added (its row), never by the notice alone; `addBonus` now does.

**Seen before.** hf-fh6, the same notice in `e2e/board.spec.ts` (there it covered a button).
