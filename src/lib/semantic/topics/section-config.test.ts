import { describe, expect, it } from "vitest";
import { ADAPTIVE } from "../sections/cuts";
import { CHUNK_VOTE_SHARE } from "../sections/votes";
import { FROZEN_HIERARCHY } from "../../diagnostics/hierarchy-variants";
import { FROZEN_PARAMS } from "../../diagnostics/associations";
import { PRODUCTION_NAMING } from "./naming-config";
import { mapExperimentsEnabled, parseSectionConfig, PRODUCTION_SECTION_CONFIG, SECTION_CONFIG_PARTS, SECTION_CONFIGS } from "./section-config";

describe("section map configurations (D4.1d)", () => {
  it("A, B and C: the baseline, the adaptive cut, and the adaptive cut with chunk votes", () => {
    expect(SECTION_CONFIGS).toEqual(["baseline", "adaptive", "adaptive-votes"]);
    expect(SECTION_CONFIG_PARTS).toEqual({ baseline: { cut: "d2", votes: false }, adaptive: { cut: "adaptive", votes: false }, "adaptive-votes": { cut: "adaptive", votes: true } });
  });

  it("uses the frozen research parameters (D3d adaptive cut, D3c chunk votes)", () => {
    expect(ADAPTIVE).toEqual(FROZEN_HIERARCHY.adaptive);
    expect(CHUNK_VOTE_SHARE).toBe(FROZEN_PARAMS.chunks);
  });

  it("C is the production configuration (D4.1e)", () => {
    expect(PRODUCTION_SECTION_CONFIG).toBe("adaptive-votes");
    expect(PRODUCTION_NAMING).toBe("improved");
  });

  it("reads a configuration from the URL; anything else is the production one", () => {
    expect(parseSectionConfig("baseline")).toBe("baseline");
    expect(parseSectionConfig("adaptive")).toBe("adaptive");
    expect(parseSectionConfig("adaptive-votes")).toBe("adaptive-votes");
    for (const v of [null, undefined, "", "BASELINE", "ADAPTIVE", "c", "adaptive "]) expect(parseSectionConfig(v)).toBe("adaptive-votes");
  });

  it("is offered only when the server opts in explicitly", () => {
    expect(mapExperimentsEnabled({})).toBe(false);
    expect(mapExperimentsEnabled({ THREADATLAS_MAP_EXPERIMENTS: "0" })).toBe(false);
    expect(mapExperimentsEnabled({ THREADATLAS_MAP_EXPERIMENTS: "true" })).toBe(false);
    expect(mapExperimentsEnabled({ THREADATLAS_MAP_EXPERIMENTS: "1" })).toBe(true);
  });
});
