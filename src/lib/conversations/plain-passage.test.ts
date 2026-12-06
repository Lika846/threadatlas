import { describe, expect, it } from "vitest";
import { plainPassage, plainSegments } from "./plain-passage";

// Synthetic passages only (UX audit F17).
describe("plainPassage: unambiguous Markdown is removed", () => {
  it.each([
    ["strong", "**Short answer:** yes, it rises overnight.", "Short answer: yes, it rises overnight."],
    ["emphasis", "That is *really* worth trying.", "That is really worth trying."],
    ["Norwegian", "**Kort svar:** Ja, deigen kan heve *over natten*.", "Kort svar: Ja, deigen kan heve over natten."],
    ["Russian, heading and list", "### Шаги\n1. **Замесить** тесто\n2. Оставить на ночь", "Шаги\n1. Замесить тесто\n2. Оставить на ночь"],
    ["link", "See [the guide](https://example.org/a_b?x=1) first.", "See the guide (https://example.org/a_b?x=1) first."],
    ["link to itself", "Docs: [https://example.org](https://example.org).", "Docs: https://example.org."],
    ["strong around inline code", "Run **`npm test`** again.", "Run `npm test` again."],
  ])("%s", (_name, input, expected) => {
    expect(plainPassage(input)).toBe(expected);
  });

  it("code fences go; the code between them stays verbatim", () => {
    const input = "Try this:\n```python\ndef f(**kwargs):\n    return 2**10  # **not bold**\n## not a heading\n```\nThen **run** it.";
    expect(plainPassage(input)).toBe("Try this:\ndef f(**kwargs):\n    return 2**10  # **not bold**\n## not a heading\nThen run it.");
  });

  it("a passage that starts inside a code block: the bare first fence closes it", () => {
    expect(plainPassage("x = a**2 + b**2  # *keep*\n```\nThat is **Pythagoras**.")).toBe("x = a**2 + b**2  # *keep*\nThat is Pythagoras.");
  });

  it("passages with collapsed line breaks: fences in the middle of a line go, the code stays", () => {
    expect(plainPassage("Вот простой вариант: ```ts function f(**kw: T) { return a**2 } ``` Готово, **да**.")).toBe(
      "Вот простой вариант: function f(**kw: T) { return a**2 } Готово, да.",
    );
    expect(plainPassage("… resolver: zodResolver(schema) }); ``` The **same** schema validates on the server.")).toBe(
      "… resolver: zodResolver(schema) }); The same schema validates on the server.",
    );
    expect(plainPassage('… ```js content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],')).toBe('… content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],');
  });

  it("backticks that aren't a fence stay", () => {
    for (const s of ["Use `x` and ``y`` here.", "a```b and ```c``` inside a word", "Template: `${a}` and ``` alone? no"]) {
      expect(plainPassage(s)).not.toBe("");
    }
    expect(plainPassage("Use `x` and ``y`` here.")).toBe("Use `x` and ``y`` here.");
    expect(plainPassage("a```b and x```y")).toBe("a```b and x```y");
  });

  it("a passage cut inside a code block it opened keeps the code", () => {
    expect(plainPassage("Run:\n```bash\nls src/**/*.ts **/*.md\n## comment")).toBe("Run:\nls src/**/*.ts **/*.md\n## comment");
  });
});

describe("plainPassage: technical and ambiguous text is left alone", () => {
  it.each([
    ["inline code and identifiers", "Call `__init__` and `**kwargs`; snake_case_name and __dunder__ stay."],
    ["arithmetic", "a * b * c, a*b*c, 2*3*4, 2**10 and x_1 * y_2"],
    ["maths with symbols", "1001 = 7 × 11 × 13, so 1001 / 7 = 143."],
    ["globs", "Match src/**/*.ts and *.md files."],
    ["unpaired asterisks", "Use ** for powers, and **bold without an end."],
    ["mid-word", "a**b**c and x*y*z"],
    ["single # (a comment or a tag)", "# install the package\npip install x"],
    ["quotes, lists and tables", "> quoted\n- item\n* item\n| a | b |\n| --- | --- |"],
    ["underscore emphasis is ambiguous", "_maybe_ and __maybe__"],
    ["a link that isn't a web address", "arr[i](x) and [label](relative/path)"],
    ["plain prose", "Bread rises overnight in the fridge."],
  ])("%s", (_name, input) => {
    expect(plainPassage(input)).toBe(input);
  });
});

describe("plainSegments: search highlighting survives", () => {
  it("delimiters around a match go, the match stays a match", () => {
    expect(plainSegments([{ text: "Why **", match: false }, { text: "sourdough", match: true }, { text: "** rises", match: false }])).toEqual([
      { text: "Why ", match: false },
      { text: "sourdough", match: true },
      { text: " rises", match: false },
    ]);
  });

  it("a fence line holding a match keeps the match and loses only the backticks", () => {
    expect(plainSegments([{ text: "```", match: false }, { text: "python", match: true }, { text: "\nprint(1)\n```", match: false }])).toEqual([
      { text: "python", match: true },
      { text: "\nprint(1)", match: false },
    ]);
  });

  it("matches are never altered, even when a rule would touch them", () => {
    const segments = [{ text: "**", match: false }, { text: "kwargs", match: true }, { text: " and ", match: false }, { text: "**opts**", match: true }];
    expect(plainSegments(segments).filter((s) => s.match)).toEqual([
      { text: "kwargs", match: true },
      { text: "**opts**", match: true },
    ]);
  });

  it("plain segments come back unchanged", () => {
    const segments = [{ text: "Bread ", match: false }, { text: "rises", match: true }, { text: " overnight.", match: false }];
    expect(plainSegments(segments)).toEqual(segments);
  });
});
