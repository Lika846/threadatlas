import { describe, expect, it } from "vitest";
import type { ConceptVector } from "./concept-names";
import { CONCEPTS } from "./concepts";
import { chunkSpace, distinguishLabels, LABEL_RULE, labelThemes, labelVocabulary, type ContentName, type ThemeLabel } from "./theme-labels";

/**
 * The improved theme labels (D4.1d.1) on small hand-made vectors (10 dimensions): broad names A–D
 * on axes 0–3, specific names A1 (A + axis 4), A2 (A + axis 5), B1 (B + axis 6), C1 (C + axis 7);
 * axes 8 and 9 are subjects the vocabulary lacks. Each unit (a conversation or a section) is a
 * few unit-length chunks along a direction, with a little deterministic noise.
 */
const DIMS = 10;
const axis = (...parts: [number, number][]) => {
  const v = new Float32Array(DIMS);
  for (const [i, w] of parts) v[i] = w;
  return v;
};
const vocabulary: ConceptVector[] = [
  { name: "A", broad: true, vector: axis([0, 1]) },
  { name: "B", broad: true, vector: axis([1, 1]) },
  { name: "C", broad: true, vector: axis([2, 1]) },
  { name: "D", broad: true, vector: axis([3, 1]) },
  { name: "A1", broad: false, vector: axis([0, 1], [4, 1]) },
  { name: "A2", broad: false, vector: axis([0, 1], [5, 1]) },
  { name: "B1", broad: false, vector: axis([1, 1], [6, 1]) },
  { name: "C1", broad: false, vector: axis([2, 1], [7, 1]) },
];

let seed = 7;
const noise = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31 - 0.5) * 0.1;
/** A unit: three chunks along the given direction. */
const unit = (...parts: [number, number][]) =>
  Array.from({ length: 3 }, () => {
    const v = Float64Array.from(axis(...parts), (x) => x + noise());
    const n = Math.hypot(...v);
    return v.map((x) => x / n);
  });

/** Units, groups of their indices, and the space over all of them (the archive). */
function archive(groups: Record<string, [number, number][][]>) {
  const units: Float64Array[][] = [];
  const index: Record<string, number[]> = {};
  // Background so that the archive's mean is not any one subject.
  for (const dir of [[[0, 1]], [[1, 1]], [[2, 1]], [[3, 1]], [[0, 1]], [[1, 1]], [[2, 1]], [[3, 1]]] as [number, number][][]) units.push(unit(...dir));
  for (const [name, dirs] of Object.entries(groups)) index[name] = dirs.map((d) => units.push(unit(...d)) - 1);
  const chunks = units.flat();
  const chunkIds: number[][] = [];
  let k = 0;
  for (const u of units) chunkIds.push(u.map(() => k++));
  return { index, space: chunkSpace(DIMS, units.length, (u) => chunkIds[u]!, (c) => chunks[c]!) };
}
const content =
  (words: string[][]) =>
  (g: number): ContentName => ({ words: words[g] ?? [], title: `Title ${g}` });
const vocab = labelVocabulary(vocabulary)!;
const A1: [number, number][] = [
  [0, 1],
  [4, 0.8],
];
const A2: [number, number][] = [
  [0, 1],
  [5, 0.8],
];
const B: [number, number][] = [[1, 1]];
const C: [number, number][] = [[2, 1]];

describe("labelThemes (D4.1d.1)", () => {
  it("names a coherent theme by its nearest broad name, qualified when its members agree on a specific one", () => {
    const { index, space } = archive({ g: [A1, A1, A1, A1] });
    const [l] = labelThemes([index.g!], space, vocab, content([]));
    expect(l).toMatchObject({ name: "A: A1", kind: "subject", source: "vocabulary", broad: "A", qualifier: "A1" });
    expect(l!.similarity).toBeGreaterThanOrEqual(LABEL_RULE.broad.similarity);
    expect(l!.margin).toBeGreaterThanOrEqual(LABEL_RULE.broad.margin);
  });

  it("leaves the qualifier out when fewer than half the members share it (it would name a subset)", () => {
    // A1 and A2 two members each, and one member nearest B1: no specific name is shared by half.
    const { index, space } = archive({ g: [A1, A1, A2, A2, [[1, 1], [6, 0.8]]] });
    const [l] = labelThemes([index.g!], space, vocab, content([]));
    expect(l).toMatchObject({ name: "A", kind: "subject", broad: "A", qualifier: null });
  });

  it("lets two themes share a broad name; equal labels are told apart by their content", () => {
    const { index, space } = archive({ g: [A1, A1, A1], h: [A1, A1, A1], i: [A2, A2, A2] });
    const words = content([["bread", "rye"], ["pasta"], []]);
    const labels = labelThemes([index.g!, index.h!, index.i!], space, vocab, words);
    expect(labels.map((l) => l.name)).toEqual(["A: A1", "A: A1", "A: A2"]);
    expect(distinguishLabels(labels, words).map((l) => l.name)).toEqual(["A: A1 · bread, rye", "A: A1 · pasta", "A: A2"]);
  });

  it("calls a theme mixed when its two parts fit different names clearly and really differ", () => {
    const { index, space } = archive({ g: [A1, A1, B, B, B] });
    const [l] = labelThemes([index.g!], space, vocab, content([]));
    expect(l).toMatchObject({ kind: "mixed", source: "mixed", broad: null, qualifier: null });
    expect(l!.subjects).toEqual(["B", "A"]); // the larger part first
    expect(l!.name).toBe("Mixed: B · A");
  });

  it("does not call a theme mixed for a part too small to count", () => {
    const { index, space } = archive({ g: [A1, A1, A1, A1, A1, B] });
    expect(labelThemes([index.g!], space, vocab, content([]))[0]).toMatchObject({ kind: "subject", broad: "A" });
  });

  it("names a subject the vocabulary lacks from its content, and never calls it mixed for that", () => {
    // Two different missing subjects in one theme: its parts differ, but no name fits either clearly.
    const { index, space } = archive({ g: [[[8, 1]], [[8, 1]], [[9, 1]], [[9, 1]]], h: [[[8, 1]], [[8, 1]], [[8, 1]]] });
    const labels = labelThemes([index.g!, index.h!], space, vocab, content([[], ["antenna", "coax"]]));
    expect(labels[0]).toMatchObject({ name: "Title 0", kind: "unmatched", source: "title", broad: null });
    expect(labels[1]).toMatchObject({ name: "Antenna, coax", kind: "unmatched", source: "words", broad: null });
  });

  it("without the vocabulary's vectors, names every theme from its content", () => {
    const { index, space } = archive({ g: [A1, A1], h: [C, C] });
    const labels = labelThemes([index.g!, index.h!], space, null, content([["sourdough"], []]));
    expect(labels.map((l) => [l.name, l.kind])).toEqual([
      ["Sourdough", "unmatched"],
      ["Title 1", "unmatched"],
    ]);
  });
});

describe("distinguishLabels", () => {
  const l = (name: string, kind: ThemeLabel["kind"] = "subject"): ThemeLabel => ({ name, kind, source: kind === "unmatched" ? "words" : "vocabulary", broad: null, qualifier: null, similarity: 0, margin: 0 });
  it("changes only labels shown more than once, and never a content name", () => {
    const out = distinguishLabels([l("A"), l("B"), l("A"), l("Cat, katt", "unmatched"), l("Cat, katt", "unmatched")], (i) => ({ words: [], title: `T${i}` }));
    expect(out.map((x) => x.name)).toEqual(["A · T0", "B", "A · T2", "Cat, katt", "Cat, katt"]);
  });
});

describe("labelVocabulary", () => {
  it("centres each level of the production vocabulary", () => {
    const v = labelVocabulary()!;
    expect(v.broad).toHaveLength(CONCEPTS.filter((c) => c.broad).length);
    expect(v.specific).toHaveLength(CONCEPTS.filter((c) => !c.broad).length);
    for (const level of [v.broad, v.specific]) {
      const mean = level[0]!.vector.map((_, d) => level.reduce((s, c) => s + c.vector[d]!, 0) / level.length);
      expect(Math.max(...mean.map(Math.abs))).toBeLessThan(1e-6);
    }
  });

  it("is null without vectors", () => {
    expect(labelVocabulary(null)).toBeNull();
  });
});
