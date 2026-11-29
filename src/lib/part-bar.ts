/**
 * The arithmetic of a part's header shrinking into the slim bar as the page scrolls
 * (src/components/part-bar.tsx). Lengths are CSS pixels.
 */

/** The shortest scroll the shrink may take: about the height of the home's name line. */
const MIN_DISTANCE = 24;
/** The tabs belong to the bar when no more than this lies between them and the header. */
const JOINED = 16;
/** Room left between the bar and an item scrolled out from under it, for its focus ring. */
const CLEARANCE = 8;

/** How far the header has shrunk at a scroll position: 0 is full, 1 is slim. */
export const shrinkProgress = (scrollY: number, distance: number) => Math.min(1, Math.max(0, scrollY / distance));

/** How far to scroll to shrink all the way: the height the header loses, so content follows it. */
export const shrinkDistance = (fullHeight: number, slimHeight: number) => Math.max(MIN_DISTANCE, fullHeight - slimHeight);

/** A size on the way from the full header's to the slim bar's. */
export const between = (from: number, to: number, progress: number) => from + (to - from) * progress;

/** Where the frosted bar ends: under the tabs, switch and chips, unless content lies between. */
export const bandBottom = (headerBottom: number, under: { top: number; bottom: number } | null) =>
  under && under.top - headerBottom <= JOINED ? Math.max(headerBottom, under.bottom) : headerBottom;

/** How far to scroll (never downwards) so that an item at `top` is clear of the bar. */
export const hiddenBy = (top: number, barBottom: number) => Math.min(0, top - barBottom - CLEARANCE);

/** The screen-reader name of the slim bar's title, which scrolls to the top. */
export const toTopLabel = (name: string) => `${name}, till toppen`;
