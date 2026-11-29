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
