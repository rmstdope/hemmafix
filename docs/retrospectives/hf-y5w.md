# hf-y5w — retrospective

- **Implementer:** Cyclops
- **Date:** 2026-12-05
- **PR:** #215

## A bonus e2e test failed once on desktop with the old wait in a reopened edit form

**What happened.** `pnpm run test:e2e e2e/bonus.spec.ts`: "an adult adds, gives away, changes and
removes a bonus chore" (desktop) saved a wait of 30, saw "Uppgiften är ändrad", reopened Ändra and
found 1 in the field for the whole 5 s timeout. The bead's diff did not touch editing. With
`-g "adds, gives away" --repeat-each=5` it then passed 10 of 10.
**Why.** Not established.
**Cost.** One extra e2e run and reading the trace output.
**Prevent by.** A bead for `e2e/bonus.spec.ts` and the edit form: find whether the form can be
opened with values from before the save was reflected in the row, and fix the form or make the test
wait for the row.
**Seen before.** none found.
