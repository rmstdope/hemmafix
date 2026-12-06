# Retrospective: hf-j0n

- **Bead:** hf-j0n (one writer for the board's tab and filter in the URL)
- **PR:** #234

## `migrations.int.test.ts` timed out at 5 s under fleet load

**What happened.** The local gate failed in `test:int`: first six files on hook and test timeouts, then on a rerun two tests in `src/db/migrations.int.test.ts` over the 5 s test timeout. The file passed 25 of 25 with `--testTimeout=60000`. No server code had changed.

**Why.** Load average between 60 and 120 from other sessions. Those two tests run several migrations inside the default 5 s.

**Cost.** One failed gate run, a rerun, and a gate finished step by step by hand.

**Prevent by.** Give the integration project a longer `testTimeout` in the Vitest config.

**Seen before.** Other retrospectives mention timeouts under load (`grep` for `5000 ms`, `TestTimeoutError`); not compared one by one.
