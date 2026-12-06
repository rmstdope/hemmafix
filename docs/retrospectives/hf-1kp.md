# hf-1kp — retrospective

- **Implementer:** Cyclops
- **Date:** 2026-12-06
- **PR:** #232

## A second flaky end-to-end test kept the fix for the first one from merging

**What happened.** `ship` sent PR #232 (only `e2e/parts.spec.ts`) back as red. In run 47588289990,
`e2e-shard (2)` failed on `e2e/bonus.spec.ts:168` "a bonus chore comes back by itself when its wait
ends": at line 188 the list stayed "Bära ut soporna", "Plocka ur diskmaskinen" for 5 s, although the
latter's row already read as available. It passed on retry, which `failOnFlakyTests` counts as red.
Locally, `CI=1 pnpm exec playwright test e2e/bonus.spec.ts -g "comes back by itself when its wait
ends" --project=mobile --repeat-each=40` gave 2 flaky and 38 passed, both at line 25 (`addBonus`:
the new row not visible within 5 s), not at line 188.
**Why.** Not established, for either line. Whether line 188 is the test's fault or the app's order
after a wait ends is open.
**Cost.** A second producer pass on a finished bead, a local 40-run repeat and another CI run.
**Prevent by.** A bead of its own for `e2e/bonus.spec.ts:168` that starts from the line 188 failure
and settles whether the app can show that order.
**Seen before.** None found for this test.
