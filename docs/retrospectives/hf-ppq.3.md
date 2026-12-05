# hf-ppq.3

## The late-lock-press end-to-end test was green locally and red in CI

**What happened:** `ship` sent pull request #214 back: in e2e shard 7, "a press on the lock just
after the wait ended does the chore" failed once and passed on retry, which fails the job. The press
only showed the lock's message. The test moved the browser's clock two hours on while the page could
still apply a live refresh read before the move.

**Why:** the board takes the server's clock offset from each payload's `now`. A payload read before
the jump and applied after it gives an offset of -2 h (seen as -7200033 ms when the order was forced
with a held `/?_rsc=` response). The test also loaded the child's page without waiting for the
adult's tick to be saved. The test now aborts `/api/events` for that page and waits for both.

**Cost:** one return from shipping and a second builder pass.

**Prevent by:** a line under *Testing* in `CLAUDE.md`: a test that moves `page.clock` with
`setSystemTime` blocks `**/api/events` for that page first, so no refresh lands across the jump.

**Seen before:** nothing found for `setSystemTime` with a live refresh.
