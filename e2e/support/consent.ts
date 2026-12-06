// Google's page for allowing Hemmafix to change the family calendar.
import type { Page } from "@playwright/test";
import { allowCalendarChange } from "./family";

/** Google's page stands in for itself: the person declines, until `agree` is set. */
export async function standInForConsent(page: Page, userId: string) {
  const origin = new URL(page.url()).origin;
  const consent = { agree: false };
  let back = { callbackURL: "", errorCallbackURL: "" };
  page.on("request", (request) => {
    if (request.url().endsWith("/api/auth/link-social")) back = request.postDataJSON() as typeof back;
  });
  await page.route("https://accounts.google.com/**", async (route) => {
    if (consent.agree) await allowCalendarChange(userId);
    const to = new URL(consent.agree ? back.callbackURL : back.errorCallbackURL, origin);
    if (!consent.agree) to.searchParams.set("error", "access_denied");
    await route.fulfill({ contentType: "text/html", body: `<script>location.replace(${JSON.stringify(to.href)})</script>` });
  });
  return consent;
}
