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

# hf-v0m — the notice passed its test but nobody could see it

## What happened

#218 was merged with a green e2e test, and verification failed: in "Ny uppgift" the error toast was
drawn behind the modal `<dialog>`. The test asserted `toBeVisible()`, which does not see what covers
an element. The edit form, which is not a dialog, was fine.

## Why

A modal `<dialog>` is in the browser's top layer, above any z-index, so the page's toaster cannot
show over it.

## Cost

A failed verification and a second pull request.

## Prevent by

A check in the repository's e2e support (the `elementFromPoint` one now in
`e2e/chore-number-range.spec.ts`) used for every notice raised while a dialog is open; other forms in
a `Sheet` or `Modal` that call `toast.error` may have the same fault.

## Seen before

`src/components/calendar/event-sheet.tsx` already had a toaster of its own for this reason.
