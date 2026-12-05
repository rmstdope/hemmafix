# hf-v0m — the bonus e2e test fails now and then on its own

## What happened

`e2e/bonus.spec.ts`, "an adult adds, gives away, changes and removes a bonus chore", failed once in
a local run (mobile): after saving a wait of 30, the reopened edit form showed 1 (line 83). Repeated
20 times, it failed once on the code without this bead's change and not at all with it.

## Why

Not established. A likely cause is that "Ändra" is pressed after the notice but before the refreshed
task has reached the page, and the form takes its starting values only when it opens.

## Cost

Two repeat runs and a rebuild, a few minutes, to show the failure was not the change's.

## Prevent by

A bead for the test (and, if the cause holds, for the form): before reopening in
`e2e/bonus.spec.ts`, wait for something on the row that shows the new wait, or make the edit form
follow the refreshed task.

## Seen before

Not found in `docs/retrospectives/`.
