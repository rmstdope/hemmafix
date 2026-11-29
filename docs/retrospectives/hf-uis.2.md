# hf-uis.2 — retrospective

- **Implementer:** Storm
- **Date:** 2026-11-29
- **PR:** #199

## The review packet was too large to paste into the reviewer's prompt, once more

**What happened.** `review-packet hf-uis.2 199` wrote 237 KB (37 changed files). `produce-bead`,
*The review loop*, says to paste it whole into the sub-agent's prompt; the reviewer was given the
path of the unedited file instead.
**Why.** The Agent tool takes its prompt only as text the producer writes. No generated file was
involved here: the diff and the bead's own acceptance and design were that large.
**Cost.** One rule not followed as written.
**Prevent by.** `produce-bead`, *The review loop*: say that the prompt may name the file
`review-packet` was redirected to, unedited.
**Seen before.** hf-pkn, hf-998, hf-19m.3, hf-sn7.

## The integration tests passed locally and failed in CI with `TypeError: Invalid URL`

**What happened.** CI's *Integration tests* step reported 600 passed and one unhandled rejection from
`src/app/actions.int.test.ts`: `ERR_INVALID_URL, input: ''` in the OAuth provider plugin's init. The
local gate was green at the same head.
**Why.** `actions.ts` came to import the real auth setup (through the calendar actions), which needs
`BETTER_AUTH_URL`. `vitest.config.mts` loads `.env`, and a worktree gets the main checkout's, so the
variable was set locally and not in CI. Reproduced with `BETTER_AUTH_URL= pnpm run test:int`.
**Cost.** One fix attempt and one CI cycle.
**Prevent by.** `vitest.config.mts`: clear the app's `.env` values other than the database address
for the integration project, so each test file sets what it needs, as CI already requires.
**Seen before.** none found.
