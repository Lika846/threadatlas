import { describe, expect, it } from "vitest";
import type { Association } from "./group";
import { chunkVotes, MIN_VOTES, tallyVotes, votesOf } from "./votes";

const unit = (...xs: number[]) => Float64Array.from(xs);
const kept = (cluster: number): Association => ({ cluster, weight: 1, primary: true, kept: true, sections: [0] });
const centroids = [unit(1, 0), unit(0, 1)];
const zero = unit(0, 0);

describe("chunkVotes", () => {
  it("proposes a theme with enough votes that the conversation isn't already in", () => {
    const chunks = [unit(1, 0), unit(1, 0), unit(0, 1), unit(0, 1)];
    expect(chunkVotes(chunks, [kept(0)], centroids, zero, 0.2)).toEqual([{ cluster: 1, score: 1 }]);
    expect(chunkVotes(chunks, [kept(0), { ...kept(1), primary: false }], centroids, zero, 0.2)).toEqual([]);
  });

  it(`needs at least ${MIN_VOTES} votes and the share`, () => {
    const one = [unit(1, 0), unit(1, 0), unit(1, 0), unit(0, 1)];
    expect(chunkVotes(one, [kept(0)], centroids, zero, 0.2)).toEqual([]);
    const two = [...one, unit(0, 1)];
    expect(chunkVotes(two, [kept(0)], centroids, zero, 0.5)).toEqual([]);
    expect(chunkVotes(two, [kept(0)], centroids, zero, 0.4)).toHaveLength(1);
  });

  it("is the tally of the chunks' votes, which the map reuses to find the chunks behind a proposal (D4.1d)", () => {
    const chunks = [unit(1, 0), unit(0, 1), unit(1, 0.1), unit(0.1, 1), unit(0, 1)];
    const votes = votesOf(chunks, centroids, zero);
    expect(votes.map((v) => v.theme)).toEqual([0, 1, 0, 1, 1]);
    expect(tallyVotes(votes, [kept(0)], 0.2)).toEqual(chunkVotes(chunks, [kept(0)], centroids, zero, 0.2));
    expect(tallyVotes(votes, [], 0.2)).toEqual([]);
  });

  it("proposes nothing without a kept association or without themes", () => {
    expect(chunkVotes([unit(0, 1), unit(0, 1)], [], centroids, zero)).toEqual([]);
    expect(chunkVotes([unit(0, 1), unit(0, 1)], [kept(0)], [], zero)).toEqual([]);
  });
});
