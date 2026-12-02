import { describe, expect, it } from "vitest";
import { classifyText, composition, contentVector, dominant, isMixed, proseAgreement, type TypedSpan } from "./content";

/** Each non-blank line's type, in order. */
const types = (text: string, contentType: string | null = null) => classifyText(text, contentType).map((s) => [text.slice(s.start, s.end), s.type]);

describe("classifyText", () => {
  it("fenced blocks: a language is code, a shell block is commands, prompts split commands from output", () => {
    expect(types("Here is the fix:\n\n```python\nx = 1\n```\n\nThat is all.")).toEqual([
      ["Here is the fix:", "prose"],
      ["```python", "code"],
      ["x = 1", "code"],
      ["```", "code"],
      ["That is all.", "prose"],
    ]);
    expect(types("```bash\nls -la\ncd photos\n```").map(([, t]) => t)).toEqual(["command", "command", "command", "command"]);
    expect(types("```console\n$ du -sh .\n4.0G\t.\n```").map(([, t]) => t)).toEqual(["command", "command", "output", "command"]);
    expect(types("```text\nINFO 2026-03-02 07:15:01 started\ndone\n```").map(([, t]) => t)).toEqual(["output", "log", "output", "output"]);
  });

  it("an unclosed fence runs to the end of the message, and a longer fence is not closed by a shorter one", () => {
    expect(types("Start:\n```js\nconst a = 1;\nA sentence that looks like prose.").map(([, t]) => t)).toEqual(["prose", "code", "code", "code"]);
    expect(types("````md\n```\ninner\n```\n````\nAfter.").map(([, t]) => t)).toEqual(["code", "code", "code", "code", "code", "prose"]);
  });

  it("unfenced lines: logs, tracebacks, commands with evidence, code with strong signals; output after a command", () => {
    const text = [
      "I ran it and got this:",
      "Traceback (most recent call last):",
      '  File "report.py", line 4, in <module>',
      "ValueError: could not convert string to float: 'n/a'",
      "2026-03-02 07:15:01 ERROR backup failed",
      "$ ls by-date",
      "2025-06-14_081502.jpg",
      "git push -u origin main",
      "def total(rows):",
      "    return sum(rows)",
    ].join("\n");
    expect(types(text).map(([, t]) => t)).toEqual(["prose", "log", "log", "log", "log", "command", "output", "command", "code", "code"]);
  });

  it("prose that looks structured stays prose", () => {
    const text = ["Week 12 – sow tomatoes indoors", "- 400 g chickpeas", "| Rent | 9 500 kr |", "Total = 16 400 kr", "08:15 Roma Termini → 09:50 Firenze", "Monday: squat 5 x 5 at 60 kg", "go running before work", "Error messages are confusing."].join("\n");
    expect(types(text).every(([, t]) => t === "prose")).toBe(true);
  });

  it("stored message types: code is all code, execution output is output or log", () => {
    expect(types("print(1)\nIt prints one.", "code").map(([, t]) => t)).toEqual(["code", "code"]);
    expect(types("42\nERROR failed", "execution_output").map(([, t]) => t)).toEqual(["output", "log"]);
  });

  it("spans are trimmed lines within the text, blank lines left out", () => {
    const text = "  a line  \n\n\tsecond\r\nthird";
    const spans = classifyText(text);
    expect(spans.map((s) => text.slice(s.start, s.end))).toEqual(["a line", "second", "third"]);
  });
});

describe("composition", () => {
  const spans: TypedSpan[] = [
    { start: 0, end: 10, type: "prose" },
    { start: 11, end: 41, type: "code" },
  ];
  it("shares of characters inside the range; all prose when nothing is typed", () => {
    const c = composition(spans, 0, 41);
    expect(c.prose).toBeCloseTo(0.25);
    expect(c.code).toBeCloseTo(0.75);
    expect(dominant(c)).toBe("code");
    expect(isMixed(c)).toBe(true);
    expect(composition(spans, 11, 20)).toMatchObject({ prose: 0, code: 1 });
    expect(composition([], 0, 5)).toMatchObject({ prose: 1 });
    expect(isMixed(composition(spans, 0, 12))).toBe(false);
  });
});

describe("contentVector", () => {
  const axis = (k: number) => Float64Array.from({ length: 3 }, (_, d) => (d === k ? 1 : 0));
  // Two prose chunks on axis 0, four code chunks on axis 1.
  const chunks = [axis(0), axis(0), axis(1), axis(1), axis(1), axis(1)];
  const prose = [1, 1, 0, 0, 0, 0];

  it("d2 is the plain mean; prose keeps only the prose; down25 counts non-prose at a quarter", () => {
    const d2 = contentVector(chunks, prose, "d2").vector;
    expect(d2[1]).toBeGreaterThan(d2[0]!);
    expect(Array.from(contentVector(chunks, prose, "prose").vector)).toEqual([1, 0, 0]);
    const down = contentVector(chunks, prose, "down25").vector;
    expect(down[0]! / down[1]!).toBeCloseTo(2, 6); // 2 × 1 against 4 × 0.25
  });

  it("too little prose keeps the plain mean; no non-prose is plain", () => {
    expect(contentVector(chunks, [0.5, 0, 0, 0, 0, 0], "prose").choice).toBe("fallback");
    expect(contentVector([axis(0), axis(0)], [1, 1], "prose").choice).toBe("plain");
  });

  it("guarded keeps the plain mean when prose and non-prose agree", () => {
    expect(contentVector(chunks, prose, "guarded", 0.7).choice).toBe("weighted");
    const agreeing = [axis(0), axis(0), axis(0)];
    expect(contentVector(agreeing, [1, 0, 0], "guarded", 0.7).choice).toBe("guard");
    expect(proseAgreement(chunks, prose)).toBeCloseTo(0, 6);
    expect(proseAgreement(agreeing, [1, 1, 1])).toBeNull();
    expect(() => contentVector([], [], "prose")).toThrow();
  });
});
