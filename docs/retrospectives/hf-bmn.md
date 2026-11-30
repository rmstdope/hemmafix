# hf-bmn

## A phone page scrolled to its end jumped 64 px, and looked like a test-tool quirk

**What happened.** A new end-to-end case failed intermittently on mobile with the page moved 754 → 690. I first put it down to Playwright's clicks and rewrote the step to use the keyboard; it kept failing.

**Why.** `PageMark`'s layout effect had no dependency list, so every re-render took `data-parts-bar` off and put it back. A layout read in between dropped the tab bar's 4 rem of room and the browser clamped the scroll.

**Cost.** Several rounds of tracing and one wrong explanation written into a test comment.

**Prevent by.** Fixed in `src/components/page-mark.tsx` and pinned by "a live update leaves a page scrolled to its very end there" in `e2e/part-bar.spec.ts`. When a scroll moves by exactly the height of something a `:has()` mark sizes, check the mark first.

**Seen before.** No.

## A live refresh scrolls to the top after a day tab is chosen

**What happened.** On `main`, after choosing another day tab, the next live update scrolled Uppgifter to the top.

**Why.** `BoardTabs` writes the tab with `history.replaceState`; Next then treats the next refresh as a navigation and scrolls. Seen in Next 16.4.6 through a trace of `layout-router`; the router internals behind it are inferred, not established.

**Cost.** A probe against `main` and a workaround, `src/components/use-kept-scroll.ts`.

**Prevent by.** Any new `replaceState` that changes the query of a long page needs a scroll test across a live update; re-check the workaround when Next is upgraded.

**Seen before.** No.

## The calendar change specs failed now and then, here and in CI

**What happened.** `e2e/calendar-change.spec.ts` (lines 214 and 279) failed in local full runs and in CI shard 1, beside "could not read Google Calendar: fetch failed". I first blamed that message and kept-alive connections to the stand-in Google; closing them changed nothing (23 of 60 still failed).

**Why.** The app keeps a series' rule for five minutes (`src/server/calendar.ts`), and every test used the series id `serie` with its own rule, so a form could open on an earlier test's rule.

**Cost.** Several full runs, one wrong hypothesis and a CI round.

**Prevent by.** Done: `weekly()` gives each test its own series id (80 of 80 repeats pass). A new calendar spec must not share a series id between different rules.

**Seen before.** `grep` of `docs/retrospectives/` for "fetch failed" and "calendar-change" found nothing.

## The sky specs could pause the clock in the past

**What happened.** CI shard 6 failed `e2e/kalas.spec.ts:244` with "Cannot fast-forward to the past".

**Why.** `pausedClock` (`e2e/support/sky.ts`) paused 100 ms after a time read from the page; a slower round trip passes it. Reproduced by adding a 200 ms delay.

**Cost.** One CI round.

**Prevent by.** Done: the margin is one second.

**Seen before.** Not searched for under another symptom.

## A filter chosen on another day tab is sometimes lost

**What happened.** CI shard 3 failed on `e2e/board-tabs.spec.ts:122` ("each empty tab says its own words"): after choosing Mina on the Senare tab, the board kept its unfiltered words. Locally it failed 2 of 60 repeats on this branch and 7 of 120 on `main`'s `src`.

**Why.** Not established. It follows a day tab written to the URL with `history.replaceState` and then a `router.replace` for the filter, the same ground as the scroll-to-top above.

**Cost.** One CI run and a comparison build of `main`.

**Prevent by.** A bug bead: a person can meet this too, not only the test.

**Seen before.** `docs/retrospectives/hf-19m.3.md`, the same test, then put down to a loaded machine.
