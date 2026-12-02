import { describe, expect, it } from "vitest";
import { waitAtMost } from "./wait";

describe("waitAtMost", () => {
  it("returns the value when it comes in time", async () => {
    expect(await waitAtMost(Promise.resolve(7), 50)).toEqual({ done: true, value: 7 });
  });

  it("says not done when the work takes longer, and leaves it running", async () => {
    let finished = false;
    const work = new Promise<number>((resolve) => setTimeout(() => resolve((finished = true) ? 1 : 0), 60));
    expect(await waitAtMost(work, 10)).toEqual({ done: false });
    expect(await work).toBe(1);
    expect(finished).toBe(true);
  });

  it("a rejection within the wait reaches the caller; one after it is never unhandled", async () => {
    await expect(waitAtMost(Promise.reject(new Error("x")), 50)).rejects.toThrow("x");
    const late = new Promise<number>((_, reject) => setTimeout(() => reject(new Error("late")), 30));
    expect(await waitAtMost(late, 5)).toEqual({ done: false });
    await expect(late).rejects.toThrow("late");
  });
});
