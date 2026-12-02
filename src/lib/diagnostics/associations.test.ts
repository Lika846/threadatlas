import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { centre } from "../semantic/conversation-vectors";
import { centringMean, FROZEN_PARAMS, partVector, propose, themeCentroids, withProposals, type SectionInput } from "./associations";
import type { Association } from "./sections";

const axis = (k: number, dims = 4) => Float64Array.from({ length: dims }, (_, d) => (d === k ? 1 : 0));
const unit = (xs: number[]) => {
  const l = Math.hypot(...xs);
  return Float64Array.from(xs, (x) => x / l);
};
const centroids = [axis(0), axis(1), axis(2)];
const zero = new Float64Array(4);
const primary0: Association[] = [{ cluster: 0, weight: 1, primary: true, kept: true, sections: [0] }];
const section = (chunks: Float64Array[], user: boolean[] = chunks.map(() => false), prose: number[] = chunks.map(() => 1), centred = unit([1, 0, 0, 0])): SectionInput => ({ centred, chunks, user, prose });

describe("shared space", () => {
  it("a part is centred exactly as `centre` centres section vectors (duplicates counted once)", () => {
    const vs = [unit([1, 2, 0, 1]), unit([0, 1, 3, 1]), unit([2, 0, 1, 0]), unit([0, 1, 3, 1])];
    const mean = centringMean(vs);
    const expected = centre(vs);
    vs.forEach((v, i) => partVector([v], [1], mean)!.forEach((x, d) => expect(x).toBeCloseTo(expected[i]![d]!, 12)));
    expect(partVector([], [], mean)).toBeNull();
    expect(partVector([vs[0]!], [0], mean)).toBeNull();
  });

  it("a theme's centroid is the normalised sum of its sections; sections outside themes are ignored", () => {
    const c = themeCentroids([axis(0), axis(1), axis(2)], Int32Array.from([0, 0, -1]), 1);
    expect(c).toHaveLength(1);
    expect(c[0]![0]).toBeCloseTo(Math.SQRT1_2);
    expect(c[0]![1]).toBeCloseTo(Math.SQRT1_2);
    expect(c[0]![2]).toBe(0);
  });
});

describe("propose", () => {
  it("d2, a conversation without a primary, or no themes: nothing", () => {
    const s = [section([axis(1)], [false], [1], unit([1, 1, 0, 0]))];
    expect(propose("d2", s, primary0, centroids, zero, 1)).toEqual([]);
    expect(propose("section", s, [], centroids, zero, 1)).toEqual([]);
    expect(propose("section", s, primary0, [], zero, 1)).toEqual([]);
  });

  it("section: themes within delta of the section's most similar one", () => {
    const s = [section([], [], [], unit([1, 0.9, 0, 0]))];
    expect(propose("section", s, primary0, centroids, zero, 0.1).map((p) => p.cluster)).toEqual([1]);
    expect(propose("section", s, primary0, centroids, zero, 0.02)).toEqual([]);
  });

  it("chunks: a theme with enough of the conversation's chunks, and at least two of them", () => {
    const s = [section([axis(0), axis(0), axis(0), axis(1), axis(1), axis(2)])];
    expect(propose("chunks", s, primary0, centroids, zero, 0.2).map((p) => p.cluster)).toEqual([1]); // theme 2: one chunk only
    expect(propose("chunks", s, primary0, centroids, zero, 0.4)).toEqual([]);
  });

  it("roles: a part of at least two chunks whose most similar theme beats the primary by the gap", () => {
    const user = [true, true, false, false, false];
    expect(propose("roles", [section([axis(1), axis(1), axis(0), axis(0), axis(0)], user)], primary0, centroids, zero, 0.05).map((p) => p.cluster)).toEqual([1]);
    expect(propose("roles", [section([axis(1), axis(0), axis(0), axis(0), axis(0)], [true, false, false, false, false])], primary0, centroids, zero, 0)).toEqual([]);
    const close = [unit([1, 1.02, 0, 0]), unit([1, 1.02, 0, 0]), axis(0)];
    expect(propose("roles", [section(close, [true, true, false])], primary0, centroids, zero, 0.05)).toEqual([]);
  });

  it("content: the prose and non-prose parts propose separately; a kept theme is never proposed again", () => {
    const s = [section([axis(1), axis(1), axis(0), axis(0)], [false, false, false, false], [1, 1, 0, 0])];
    expect(propose("content", s, primary0, centroids, zero, 0).map((p) => p.cluster)).toEqual([1]);
    const both: Association[] = [...primary0, { cluster: 1, weight: 0.3, primary: false, kept: true, sections: [1] }];
    expect(propose("content", s, both, centroids, zero, 0)).toEqual([]);
  });
});

it("withProposals keeps D2's kept associations first and adds proposals as kept secondaries", () => {
  const d2: Association[] = [...primary0, { cluster: 2, weight: 0.1, primary: false, kept: false, sections: [1] }];
  const out = withProposals(d2, [{ cluster: 1, score: 0.4 }]);
  expect(out.map((a) => [a.cluster, a.primary, a.kept])).toEqual([
    [0, true, true],
    [1, false, true],
  ]);
});

it("the frozen parameters match the spike's frozen.json", () => {
  const file = path.join(process.cwd(), "docs/spikes/d3c-associations/frozen.json");
  expect(JSON.parse(fs.readFileSync(file, "utf8")).params).toEqual(FROZEN_PARAMS);
});
