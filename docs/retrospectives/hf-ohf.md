# hf-ohf — retrospective

- **Implementer:** Cyclops
- **Date:** 2026-12-13
- **PR:** #267

## An assertion on the reopened form passed on the form that had not closed yet

**What happened.** A new test pressed Spara and then expected the field of a form named `/^Ändra /`
to hold the saved value. It passed on the unfixed code: the form was still open, holding what had
just been typed. A second, throwaway run with logging showed the reopened form holding the old
value a second after the save.

**Why.** A retrying `expect` is satisfied by the first element that matches, and the form before
Spara and the form reopened afterwards have the same role, name and fields.

**Cost.** Three extra e2e runs to find why the red tests were not red where expected.

**Prevent by.** A test that reopens a form waits for the first one to be gone before asserting
(`e2e/after-save.spec.ts`, `pageAtClose`).

**Seen before.** none found.
