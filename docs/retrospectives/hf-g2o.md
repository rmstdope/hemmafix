# hf-g2o — retrospective

- **Implementer:** Cyclops
- **Date:** 2026-12-06
- **PR:** #231

## The local suites could not give a clean verdict on a loaded machine

**What happened.** With load averages between 50 and 190, `pnpm run test:int` failed twice on 5 s
timeouts, deadlocks and `too many clients already`; with `--maxWorkers=2` and longer timeouts the
same tree passed 630/630. The local e2e run took 44 minutes on one worker and failed 7 of 635; the
three list, bonus and shop files passed on re-run, and a `shutdown.spec.ts` case failed now and then
until the load dropped (then 15 of 15).
**Why.** Not established beyond the load: what else was running on the machine and against its
Postgres was not checked.
**Cost.** About two hours of waiting and re-running.
**Prevent by.** `vitest.config.mts`, integration project: cap `maxWorkers` and raise `testTimeout`,
so a busy machine runs slower instead of failing.
**Seen before.** The files in `docs/retrospectives/` that mention load or `too many clients`
(`grep -rlE "too many clients|load average" docs/retrospectives/`).
