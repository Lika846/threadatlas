import { describe, expect, it } from "vitest";
import { BUSY_TIMEOUT_MS, CLIENT_OPTIONS } from "../db/client";
import { DatabaseConfigError } from "../db/path";
import { DiagnoseError, DiagnosticsReport, errorCode, linkBoundaries, quantiles, READ_ONLY_CLIENT } from "./diagnose";

const q = { p10: 0, p50: 0, p90: 0, p99: 0, max: 0 };
const links = { mean: 0, noneShare: 1, histogram: [1, 0, 0, 0, 0, 0] };
const valid = {
  version: 1,
  archive: { conversations: 1, indexed: 1, notIndexed: 0, chunks: 2, chunksPerConversation: q, shortChunkShare: 0, chunksLeftOutShare: 0 },
  conversationsPerYear: { "2025": 1 },
  languages: { conversations: { en: 1, no: 0, ru: 0, other: 0 }, chunks: { en: 1, no: 0, ru: 0, other: 0 } },
  similarity: { randomPairs: q, nearestNeighbour: q, linksPerConversation: { "0.30": links, "0.35": links, "0.40": links, "0.45": links }, nearDuplicatePairs: 0 },
  map: { computed: false, reason: "size-guard" },
  cost: { ms: { vectors: 1, map: 0, related: 1, total: 2 }, distanceMatrixMB: 0, peakRssMB: 100 },
};

describe("DiagnosticsReport (the output schema)", () => {
  it("accepts numbers and fixed keys", () => {
    expect(DiagnosticsReport.parse(valid)).toEqual(valid);
  });

  it("refuses any text: an extra key, a string value, a title as a year", () => {
    expect(() => DiagnosticsReport.parse({ ...valid, note: "x" })).toThrow();
    expect(() => DiagnosticsReport.parse({ ...valid, archive: { ...valid.archive, conversations: "Synthetic title" } })).toThrow();
    expect(() => DiagnosticsReport.parse({ ...valid, conversationsPerYear: { "My secret project": 1 } })).toThrow();
    expect(() => DiagnosticsReport.parse({ ...valid, languages: { ...valid.languages, chunks: { ...valid.languages.chunks, de: 0 } } })).toThrow();
    expect(() => DiagnosticsReport.parse({ ...valid, map: { computed: false, reason: "/Users/someone/data/threadatlas.db" } })).toThrow();
  });
});

describe("errorCode", () => {
  it("gives a fixed code and never the error's message (which can hold a path)", () => {
    const path = "/Users/someone/Projects/threadatlas/data/threadatlas.db";
    expect(errorCode(new Error(`SQLITE_CANTOPEN: unable to open database file ${path}`))).toBe("DB_MISSING");
    expect(errorCode(Object.assign(new Error(`database is locked ${path}`), { code: "SQLITE_BUSY" }))).toBe("DB_BUSY");
    expect(errorCode(new Error("attempt to write a readonly database"))).toBe("DB_NEEDS_RECOVERY");
    expect(errorCode(new Error("no such table: Conversation"))).toBe("DB_NOT_MIGRATED");
    expect(errorCode(new DatabaseConfigError(`bad ${path}`))).toBe("DB_CONFIG");
    expect(errorCode(new DiagnoseError("INDEX_EMPTY"))).toBe("INDEX_EMPTY");
    expect(errorCode(new Error(`anything else ${path}`))).toBe("DB_ERROR");
    expect(errorCode("not an error")).toBe("DB_ERROR");
  });
});

describe("quantiles", () => {
  it("nearest rank; zeros for nothing", () => {
    expect(quantiles([])).toEqual(q);
    expect(quantiles([5, 1, 3, 2, 4, 6, 7, 8, 9, 10])).toEqual({ p10: 1, p50: 5, p90: 9, p99: 10, max: 10 });
  });
});

describe("linkBoundaries", () => {
  it("sorts each listed link by where its two ends sit on the map", () => {
    // 0, 1: theme 0 topic 0; 2: theme 0 topic 1; 3: theme 0, no topic; 4: theme 1 topic 2; 5: Other
    const at = { theme: Int32Array.from([0, 0, 0, 0, 1, -1]), topic: Int32Array.from([0, 0, 1, -1, 2, -1]) };
    const lists = [[1, 2, 3, 4, 5], [0], [], [], [], []];
    expect(linkBoundaries(lists, at)).toEqual({ links: 6, sameTopic: 0.3333, sameThemeOtherTopic: 0.3333, otherTheme: 0.1667, involvesOther: 0.1667 });
    expect(linkBoundaries([[], []], at)).toEqual({ links: 0, sameTopic: 0, sameThemeOtherTopic: 0, otherTheme: 0, involvesOther: 0 });
  });
});

it("opens SQLite with the app client's options and busy timeout", () => {
  expect(READ_ONLY_CLIENT).toEqual({ CLIENT_OPTIONS, BUSY_TIMEOUT_MS });
});
