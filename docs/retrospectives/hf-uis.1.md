# hf-uis.1 — retrospective

- **Implementer:** Cyclops
- **Date:** 2026-11-29
- **PR:** #198

## The 320 px tab-bar test counted no tabs in CI

**What happened.** `e2e-shard (4)` of run 46225726600 was flaky, so red: `e2e/parts.spec.ts:152` "at
320px the four tabs share the bar and nothing overflows" failed once after 492 ms with
`expect(links).toHaveLength(4)`, received 0, and passed on retry. Neither the test nor the tab bar is
in this diff. The full local suite and 30 local repeats of the test passed.
**Why.** The test reads the links with `.all()` right after `goto`, and `.all()` does not wait. That
the bar had not yet been drawn in that run is inferred from the received 0, not traced.
**Cost.** One CI run and about ten minutes.
**Prevent by.** A bug bead for `e2e/parts.spec.ts`: wait with
`await expect(parts(page).getByRole("link")).toHaveCount(4)` before calling `.all()`.
**Seen before.** none found for this test.
