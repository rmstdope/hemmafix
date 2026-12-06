# hf-67j — comparing a flaky test against a main that kept moving

## What happened

`e2e/bonus.spec.ts:29` failed in the local gate and then 5 times in 10 on repeat. To compare, the
tree's `src` was replaced with `git checkout origin/main -- src`. `origin/main` had moved since the
branch was made (it was fetched again during the pass), so the "baseline" held other beads' code,
left their new files staged in the tree, and had to be thrown away. With the exact base commit the
test failed 5 of 40, with the change 8 of 40. Load average was 60-120 throughout, and
`routines.spec.ts:50` and `parts.spec.ts:54` also failed once each and passed 12 of 12 on repeat.

## Why

`origin/<default>` is a moving ref shared by every worktree. The bonus flake itself: see
`hf-v0m.md`; its cause is still not established, and no bead for it was found.

## Cost

About an hour of repeat runs, two of them against the wrong code.

## Prevent by

A line in `.cerebro/traps.md`: a baseline is the branch's own base
(`git merge-base HEAD origin/main`), never `origin/main`, and best in its own throwaway clone. And a
bugfix bead for `e2e/bonus.spec.ts:29`, which `hf-v0m.md` already asks for.

## Seen before

`hf-v0m.md` (the same test, 1 in 20 then).
