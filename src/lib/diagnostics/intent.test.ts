import { describe, expect, it } from "vitest";
import { adjustedRand, INTENT_VARIANTS, roleVector, userWeightOf } from "./intent";

const axis = (k: number, dims = 4) => Float64Array.from({ length: dims }, (_, d) => (d === k ? 1 : 0));
const many = (k: number, n: number) => Array.from({ length: n }, () => axis(k));

describe("roleVector", () => {
  // One user chunk on axis 0, five assistant chunks on axis 1: D2's plain mean would lean to the assistant.
  const rc = { user: many(0, 1), assistant: many(1, 5), context: [] };

  it("mixes the roles' averages by the user weight, whatever their lengths", () => {
    expect(Array.from(roleVector(rc, 1).vector)).toEqual([1, 0, 0, 0]);
    expect(Array.from(roleVector(rc, 0).vector)).toEqual([0, 1, 0, 0]);
    const half = roleVector(rc, 0.5).vector;
    expect(half[0]).toBeCloseTo(Math.SQRT1_2, 6);
    expect(half[1]).toBeCloseTo(Math.SQRT1_2, 6);
    expect(roleVector(rc, 0.75).vector[0]).toBeGreaterThan(roleVector(rc, 0.75).vector[1]!);
  });

  it("short user follow-ups count only when a section has no other user text", () => {
    const withContext = { user: many(0, 1), assistant: many(1, 1), context: many(2, 3) };
    expect(roleVector(withContext, 1)).toMatchObject({ user: "used" });
    expect(roleVector(withContext, 1).vector[2]).toBe(0);
    const onlyContext = { user: [], assistant: many(1, 1), context: many(2, 3) };
    expect(roleVector(onlyContext, 1)).toMatchObject({ user: "context", assistant: true });
    expect(Array.from(roleVector(onlyContext, 1).vector)).toEqual([0, 0, 1, 0]);
  });

  it("a missing role falls back to the other one at any weight", () => {
    expect(roleVector({ user: [], assistant: many(1, 2), context: [] }, 1)).toMatchObject({ user: "none", assistant: true });
    expect(Array.from(roleVector({ user: [], assistant: many(1, 2), context: [] }, 1).vector)).toEqual([0, 1, 0, 0]);
    expect(Array.from(roleVector({ user: many(0, 2), assistant: [], context: [] }, 0).vector)).toEqual([1, 0, 0, 0]);
    expect(() => roleVector({ user: [], assistant: [], context: [] }, 0.5)).toThrow();
  });

  it("variant names and weights", () => {
    expect(INTENT_VARIANTS.map(userWeightOf)).toEqual([null, 1, 0.75, 0.5, 0.25, 0]);
  });
});

describe("adjustedRand", () => {
  it("1 for the same grouping under other names; outside items are singletons", () => {
    expect(adjustedRand([0, 0, 1, 1, -1], [5, 5, 3, 3, -1])).toBe(1);
    expect(adjustedRand([0, 0, 1, 1], [0, 1, 0, 1])).toBeLessThan(0.01);
    expect(adjustedRand([-1, -1, -1], [-1, -1, -1])).toBe(1);
  });
});
