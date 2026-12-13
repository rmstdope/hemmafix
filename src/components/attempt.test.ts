import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SAVE_FAILED } from "@/lib/routine-texts";
import { answered, answerOr, attempt } from "./attempt";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

const noAnswer = () => Promise.reject(new TypeError("Failed to fetch"));

beforeEach(() => vi.mocked(toast.error).mockClear());

describe("answerOr", () => {
  it("gives the answer, or the fallback when the request throws", async () => {
    expect(await answerOr(async () => "saved", "failed")).toBe("saved");
    expect(await answerOr<string>(noAnswer, "failed")).toBe("failed");
  });

  it("answers a run that throws before it returns a promise", async () => {
    const broken = () => {
      throw new Error("broken");
    };
    expect(await answerOr<string>(broken, "failed")).toBe("failed");
  });
});

describe("answered", () => {
  it("marks a request with no answer, with the general words", async () => {
    expect(await answered(noAnswer)).toEqual({ ok: false, error: SAVE_FAILED, unanswered: true });
  });

  it("passes the home's own answer on as it is, without a notice", async () => {
    const refusal = { ok: false, error: "Det rummet finns redan" };
    expect(await answered(async () => refusal)).toBe(refusal);
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("attempt", () => {
  it("says why a save was refused", async () => {
    expect(await attempt(async () => ({ ok: false, error: "Det rummet finns redan" }))).toBe(false);
    expect(toast.error).toHaveBeenCalledWith("Det rummet finns redan");
  });

  it("says the general words when there is no answer or no reason", async () => {
    expect(await attempt(noAnswer)).toBe(false);
    expect(await attempt(async () => ({ ok: false }))).toBe(false);
    expect(vi.mocked(toast.error).mock.calls).toEqual([[SAVE_FAILED], [SAVE_FAILED]]);
  });

  it("is quiet about a save that worked", async () => {
    expect(await attempt(async () => ({ ok: true }))).toBe(true);
    expect(toast.error).not.toHaveBeenCalled();
  });
});
