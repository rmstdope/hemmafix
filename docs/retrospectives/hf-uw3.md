# hf-uw3 — retrospective

- **Implementer:** Wolverine
- **Date:** 2026-12-06
- **PR:** #235

## The local gate took over two hours under load, for a CSS-only change

**What happened.** `pnpm run test:int` failed on timeouts (29 of 628 at the default, 1 with
`--testTimeout=90000 --maxWorkers=2`); the remaining file passed alone. `pnpm run test:e2e` took
27 minutes and failed two desktop tests (`bonus.spec.ts:29`, `parts.spec.ts:135`) that passed on rerun.
Load average was between 45 and 270; `ps` showed other `rustc` builds and a Playwright run.
**Why.** Not established beyond the load.
**Cost.** About two hours of waiting and reruns.
**Prevent by.** A machine-wide limit on concurrent gate runs in the fleet view or `smoke-port`, or a
raised `testTimeout` for the integration project in `vitest.config.ts`.
**Seen before.** Many: search `docs/retrospectives/` for "load average".
