# hf-ppq.1

## The integration suite failed in 9 of 25 files on a loaded machine

**What happened:** the rerun of `pnpm run test:int` after a review fix ran 596 s and failed with
`Timeout waiting for worker to respond`, `Failed to start forks worker` and a few test timeouts.
The same suite had passed in the gate earlier. `pnpm run test:int --maxWorkers=2` then passed
(609 tests) in 41 s.

**Why:** the load average was about 34, from processes outside this worktree. Whether the lower
worker count or a drop in load made the difference is not established.

**Cost:** about an hour on the clock, most of it the failed run and waiting on it.

**Prevent by:** a `maxWorkers` cap for the integration project in `vitest.config.ts`, or a line in
*Pre-merge checklist* in `CLAUDE.md` to rerun with `--maxWorkers=2` on worker timeouts.

**Seen before:** search `docs/retrospectives/` for "Timeout waiting for worker" and "load average"
(hf-qjk, hf-5rp, hf-998 and others mention them).
