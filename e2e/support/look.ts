import type { Page } from "@playwright/test";
import { expect } from "./test";

/**
 * Moves an open Kalender's clock on to its next look (LOOK_MS in calendar-view.tsx) and waits for
 * `shows`. It moves on again if need be: a look due while an earlier read is still under way is
 * skipped. The page needs `page.clock.install()` before it loads.
 */
export async function afterNextLook(page: Page, shows: () => Promise<void>) {
  await expect(async () => {
    await page.clock.fastForward(15_000);
    await shows();
  }).toPass({ timeout: 10_000 });
}
