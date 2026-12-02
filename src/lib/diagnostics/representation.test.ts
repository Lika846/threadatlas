import { describe, expect, it } from "vitest";
import { centre } from "../semantic/conversation-vectors";
import { compareGrouping, type Placement } from "./grouping";
import { binOf, lengthReport, LengthReport, matchedControl, shapeOf, windowCount, windowProbe, type Shape } from "./representation";

const unit = (v: number[]) => {
  const l = Math.hypot(...v);
  return Float64Array.from(v, (x) => x / l);
};
const axis = (k: number, dims = 6, noise = 0) => unit(Array.from({ length: dims }, (_, d) => (d === k ? 1 : 0) + noise * Math.sin(7 * k + 3 * d + noise)));
const zero = (dims = 6) => new Float64Array(dims);

describe("lengths and windows", () => {
  it("bins by used chunks; windows of 5–9 chunks, 2 to 64 of them", () => {
    expect([1, 3, 4, 10, 11, 30, 31, 100, 101, 300, 301, 5000].map(binOf)).toEqual(["1-3", "1-3", "4-10", "4-10", "11-30", "11-30", "31-100", "31-100", "101-300", "101-300", "301+", "301+"]);
    expect([0, 9, 10, 14, 15, 25, 40, 132, 320, 1000].map(windowCount)).toEqual([0, 0, 2, 2, 3, 5, 8, 26, 64, 64]);
  });

  it("shapeOf: windows are contiguous in reading order; the resultant falls as chunks spread", () => {
    const a = axis(0);
    const b = axis(1);
    const s = shapeOf(10, (k) => (k < 5 ? a : b), zero());
    expect(s.windows).toHaveLength(2);
    expect(s.windows[0]![0]).toBeCloseTo(1, 6);
    expect(s.windows[1]![1]).toBeCloseTo(1, 6);
    expect(s.resultant).toBeCloseTo(Math.SQRT1_2, 6);
    expect(shapeOf(10, () => a, zero()).resultant).toBeCloseTo(1, 6);
    expect(shapeOf(4, () => a, zero()).windows).toEqual([]);
  });
});

describe("windowProbe", () => {
  // Themes 0, 1, 2 around axes 0, 1, 2 (three members each). Conversation 9 sits in theme 2, but
  // its two halves are about axes 0 and 1; conversation 10 sits in theme 0 and stays on axis 0.
  const centred = [0, 0, 0, 1, 1, 1, 2, 2, 2].map((k, i) => axis(k, 6, 0.05 * (i + 1)));
  centred.push(axis(2), axis(0));
  const p: Placement = { name: "current", themeCut: 0.9, minThemeSize: 2, theme: Int32Array.from([0, 0, 0, 1, 1, 1, 2, 2, 2, 2, 0]), themes: 3 };
  const shapes: Shape[] = centred.map(() => ({ length: 3, resultant: 1, windows: [] }));
  shapes[9] = shapeOf(10, (k) => (k < 5 ? axis(0) : axis(1)), zero());
  shapes[10] = shapeOf(15, () => axis(0), zero());
  const probe = windowProbe(p, centred, shapes);

  it("a mean between two subjects: mostly elsewhere and orphaned (no window prefers its theme)", () => {
    expect(probe.mostlyElsewhere[9]).toBe(true);
    expect(probe.orphaned[9]).toBe(true);
    expect(probe.agreement[9]).toBe(0);
    expect(probe.cohesion[9]).toBeCloseTo(0, 6);
  });

  it("a focused conversation agrees with its theme; short ones are not probed", () => {
    expect(probe.mostlyElsewhere[10]).toBe(false);
    expect(probe.orphaned[10]).toBe(false);
    expect(probe.agreement[10]).toBe(1);
    expect(probe.agreement[0]).toBeNull();
  });
});

describe("matchedControl", () => {
  it("draws the same number per length stratum from the others, the same way each time", () => {
    const shapes: Shape[] = [2, 2, 2, 2, 20, 20, 20, 20, 20, 200].map((length) => ({ length, resultant: 1, windows: [] }));
    const removed = new Set([0, 4, 5]);
    const c = matchedControl(shapes, removed, 1);
    expect(c.size).toBe(3);
    for (const i of c) expect(removed.has(i)).toBe(false);
    expect([...c].filter((i) => shapes[i]!.length === 2)).toHaveLength(1);
    expect([...c].filter((i) => shapes[i]!.length === 20)).toHaveLength(2);
    expect(matchedControl(shapes, removed, 1)).toEqual(c);
  });
});

describe("lengthReport", () => {
  it("fills every stratum, as numbers only", () => {
    const raw = Array.from({ length: 40 }, (_, i) => axis(i % 4, 6, 0.1 * (1 + (i % 7))));
    const centred = centre(raw);
    const mean = zero();
    const shapes: Shape[] = raw.map((v, i) => shapeOf([2, 8, 20, 60][i % 4]!, (k) => (k % 2 ? v : axis((i + 1) % 4)), mean));
    const r = LengthReport.parse(lengthReport(compareGrouping(centred), raw, centred, shapes, mean));
    expect(Object.keys(r.lengths)).toEqual(["1-3", "4-10", "11-30", "31-100", "101-300", "301+"]);
    expect(Object.values(r.lengths).reduce((s, b) => s + b.conversations, 0)).toBe(40);
    expect(r.lengths["101-300"]).toMatchObject({ conversations: 0, share: 0 });
    expect(r.singleVector.probed).toBe(r.lengths["11-30"].windows.probed + r.lengths["31-100"].windows.probed);
    expect(() => LengthReport.parse({ ...r, lengths: { ...r.lengths, "My title": r.lengths["1-3"] } })).toThrow();
  });
});
