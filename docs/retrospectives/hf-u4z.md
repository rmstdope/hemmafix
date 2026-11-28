# hf-u4z — retrospective

- **Implementer:** Bishop
- **Date:** 2026-11-28
- **PR:** #195

## A per-route fix for a slow shutdown left main red one merge later

**What happened.** #194 (hf-9yc) failed the SIGTERM test in its own CI run. It fixed that by having its two calendar routes answer with `Connection: close`, and its PR run went green. On main the same test failed twice, at 5048 ms and 5099 ms, so nothing was published. Locally it passed 15 of 15 runs, and still passed with the CPU throttled 6×.
**Why.** Any request still being answered at SIGTERM keeps its connection open after the answer, for Node's 5 s keep-alive timeout, and only routes that opted in closed it. A freshly loaded page sends RSC prefetches for every part in its bar, and on a slow runner one of them was still in flight at SIGTERM. Logging the page's requests showed the race locally: the prefetches finish about 200 ms before the stream opens. The hf-9yc retrospective blamed one route; the cause was general.
**Cost.** One release held on main (the calendar did not reach production) and one P0 bugfix pass.
**Prevent by.** A shutdown fix closes connections in `src/server/shutdown.ts` for every request, never per route. `e2e/shutdown.spec.ts` keeps a page (`/`) and a route that never opted in (`/healthz`) among its under-way cases, so a new per-route opt-out cannot pass for a fix.
**Seen before.** `docs/retrospectives/hf-9yc.md`: the same symptom, fixed there for two routes only.
