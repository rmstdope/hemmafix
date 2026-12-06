// Importing server code builds no auth instance, so it needs none of the app's settings. CI has
// none; a run that had them from `.env` would hide a new dependency on them until CI.
import { describe, expect, it, vi } from "vitest";

const betterAuth = vi.hoisted(() => vi.fn(() => ({})));
vi.mock("better-auth", async (original) => ({ ...(await original<typeof import("better-auth")>()), betterAuth }));

describe("importing server code", () => {
  it("builds no auth instance until one is asked for, and then only one", async () => {
    await import("./dal");
    await import("./mcp-access");
    await import("./calendar");
    await import("./oauth-request");
    await import("@/app/actions");
    await import("@/app/mcp/route");
    await import("@/app/api/auth/[...all]/route");
    await import("@/app/.well-known/oauth-authorization-server/api/auth/route");
    await import("@/app/.well-known/oauth-protected-resource/mcp/route");
    const { getAuth } = await import("./auth");
    expect(betterAuth).not.toHaveBeenCalled();

    expect(getAuth()).toBe(getAuth());
    expect(betterAuth).toHaveBeenCalledTimes(1);
    // Many modules load here, which takes a while on a busy machine.
  }, 30_000);

  it("runs without the app's settings from .env", () => {
    const names = ["BETTER_AUTH_URL", "BETTER_AUTH_SECRET", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "ALLOWED_EMAILS"];
    expect(names.filter((name) => process.env[name])).toEqual([]);
  });
});
