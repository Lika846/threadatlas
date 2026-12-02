import { describe, expect, it } from "vitest";
import { similarityMatrix, themeFit } from "../../diagnostics/grouping";
import { associate, associationsOf, groupsOfTwo, themeMargins, topicAssociationsOf } from "./group";
import { normalise } from "./vec";

/** Deterministic pseudo-random unit vectors around a few directions. */
function vectors(n: number, dims: number, seed = 7): Float64Array[] {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) * 2 - 1;
  const centres = Array.from({ length: 3 }, () => normalise(Float64Array.from({ length: dims }, rnd)));
  return Array.from({ length: n }, (_, i) => normalise(Float64Array.from(centres[i % 3]!, (x) => x + 0.6 * rnd())));
}

describe("themeMargins", () => {
  it("equals the margins from the full similarity matrix", () => {
    const v = vectors(40, 16);
    const cut = { theme: Int32Array.from(v, (_, i) => (i % 7 === 0 ? -1 : i % 3)), themes: 3 };
    const fast = themeMargins(v, cut);
    const slow = themeFit(similarityMatrix(v), cut.theme, cut.themes);
    for (let i = 0; i < v.length; i++) {
      if (cut.theme[i]! < 0) {
        expect(fast.margin[i]).toBeNaN();
        continue;
      }
      expect(fast.own[i]).toBeCloseTo(slow.own[i]!, 6);
      expect(fast.margin[i]).toBeCloseTo(slow.margin[i]!, 6);
    }
  });

  it("gives NaN for a theme of one and for sections outside themes", () => {
    const v = vectors(3, 4);
    const { own } = themeMargins(v, { theme: Int32Array.from([0, 1, 1]), themes: 2 });
    expect(own[0]).toBeNaN();
    expect(Number.isFinite(own[1]!)).toBe(true);
  });
});

describe("associations", () => {
  it("primary is the heaviest theme; a secondary needs a fitting section and enough weight", () => {
    const cut = { theme: Int32Array.from([0, 1, 1, 0]), themes: 2 };
    const margin = Float64Array.from([0.1, -0.2, 0.3, 0.1]);
    // Conversation 0: sections 0 (6 chunks, theme 0) and 1 (4 chunks, theme 1, misfit).
    // Conversation 1: sections 2 (2 chunks, theme 1) and 3 (8 chunks, theme 0).
    const chunks = [6, 4, 2, 8];
    const owner = [0, 0, 1, 1];
    const [a, b] = associationsOf(cut, margin, chunks, owner, 2);
    expect(a!.map((x) => [x.cluster, x.primary, x.kept])).toEqual([
      [0, true, true],
      [1, false, false],
    ]);
    expect(b!.map((x) => [x.cluster, x.weight, x.kept])).toEqual([
      [0, 0.8, true],
      [1, 0.2, true],
    ]);
    expect(associationsOf(cut, margin, chunks, owner, 2, 0.3)[1]!.map((x) => x.kept)).toEqual([true, false]);
  });

  it("weighs topics by all of a conversation's chunks, sections outside themes included", () => {
    const cut = { theme: Int32Array.from([0, -1]), themes: 1 };
    const assoc = associationsOf(cut, Float64Array.from([0, NaN]), [3, 1], [0, 0], 1);
    const topics = topicAssociationsOf(assoc, Int32Array.from([0, -1]), [3, 1], [0, 0]);
    expect(topics[0]).toEqual([{ cluster: 0, weight: 0.75, primary: true, kept: true, sections: [0] }]);
  });

  it("is deterministic", () => {
    const v = vectors(30, 8, 3);
    const cut = { theme: Int32Array.from(v, (_, i) => i % 3), themes: 3 };
    const owner = v.map((_, i) => Math.floor(i / 3));
    const chunks = v.map((_, i) => 1 + (i % 4));
    expect(associate(cut, v, chunks, owner, 10)).toEqual(associate(cut, v, chunks, owner, 10));
  });
});

it("groupsOfTwo numbers groups of two or more, largest first", () => {
  expect(Array.from(groupsOfTwo([5, 5, 9, 7, 7, 7]).id)).toEqual([1, 1, -1, 0, 0, 0]);
});
