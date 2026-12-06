import type { SnippetSegment } from "@/lib/search/snippet";

/**
 * Passages shown as plain text (UX audit F17): relationship evidence and search result
 * passages are short excerpts, so unambiguous Markdown syntax is removed instead of rendered.
 * Display only: stored text, embeddings, ranking, evidence selection and message links are
 * untouched. Conservative by design: anything that could be code, maths or an identifier
 * stays exactly as written.
 *
 * Removed:
 * - code fences: a run of three or more backticks between whitespace (or at the start or
 *   end), with its language tag when one is attached (```ts). Passages often have their line
 *   breaks collapsed into spaces, so a fence can sit in the middle of a line; a whole line of
 *   ~~~ counts too. The code between fences is kept verbatim and no other rule applies to it.
 *   A passage cut out of a longer message may start inside a code block: a bare first fence
 *   with an odd number of fences is taken as a closing fence;
 * - ## to ###### heading markers at the start of a line (a single # may be a code comment);
 * - **strong** and *emphasis* with asterisks, only when the delimiters touch neither a letter,
 *   a digit nor another asterisk on the outside (so a**b, 2*3*4, **kwargs and src/**\/*.ts stay),
 *   and *emphasis* only around words;
 * - links to web addresses: [text](https://…) becomes "text (https://…)".
 * Kept: inline `code` (its backticks mark code), underscores (snake_case, __init__), single
 * #, quotes (>), lists, tables, and any syntax that isn't on this list.
 *
 * Search highlighting is preserved: the input is highlight segments, and characters inside a
 * match are never removed; a rule that would touch one is skipped.
 */

type Op = [index: number, replacement: string];

const FENCE = /(?<=^|\s)`{3,}[\w+#.-]*(?=\s|$)|(?<=^|\n) {0,3}~{3,}[^\n~]*(?=\n|$)/g;
const HEADING = /(?<=^|\n) {0,3}#{2,6}[ \t]+(?=\S)/g;
const INLINE_CODE = /`[^`\n]+`/g;
const STRONG = /(?<![\p{L}\p{N}*\\])\*\*(?=[^\s*])(?:(?:(?!\*\*)[^\n])*?[^\s*\\])?\*\*(?![\p{L}\p{N}*])/gu;
const EMPHASIS = /(?<![\p{L}\p{N}*\\])\*(?=\p{L})[\p{L}\p{N} ,.'’-]*[\p{L}\p{N}.]\*(?![\p{L}\p{N}*])/gu;
const LINK = /\[([^[\]\n]+)\]\((https?:\/\/[^\s()<>]+)\)/g;

const range = (from: number, to: number, r = ""): Op[] => Array.from({ length: to - from }, (_, k) => [from + k, k === 0 ? r : ""]);

function edits(text: string, isMatch: (i: number) => boolean): Map<number, string> {
  const out = new Map<number, string>();
  const apply = (ops: readonly Op[]) => {
    if (ops.some(([i]) => isMatch(i) || out.has(i))) return;
    for (const [i, r] of ops) out.set(i, r);
  };

  // Fences, and the code between them (protected from every other rule).
  const fences = [...text.matchAll(FENCE)];
  const code = new Uint8Array(text.length);
  let inCode = fences.length % 2 === 1 && /^\s*`+$/.test(fences[0]![0]);
  let from = 0;
  for (const f of fences) {
    if (inCode) code.fill(1, from, f.index);
    inCode = !inCode;
    from = f.index + f[0].length;
    code.fill(1, f.index, from);
    // The fence and one whitespace character beside it (after it, or else before it).
    const after = /\s/.test(text[from] ?? "") ? 1 : 0;
    const before = !after && /\s/.test(text[f.index - 1] ?? "") ? 1 : 0;
    const ops = range(f.index - before, from + after);
    if (ops.some(([i]) => isMatch(i))) apply(range(f.index, f.index + /^\s*[`~]+/.exec(f[0])![0].length)); // keep a matched language tag
    else apply(ops);
  }
  if (inCode) code.fill(1, from, text.length);
  const touchesCode = (a: number, b: number) => code.subarray(a, b).some((x) => x === 1);

  for (const m of text.matchAll(HEADING)) if (!touchesCode(m.index, m.index + m[0].length)) apply(range(m.index, m.index + m[0].length));
  const spans = [...text.matchAll(INLINE_CODE)].map((m) => [m.index, m.index + m[0].length] as const);
  const inInline = (i: number) => spans.some(([a, b]) => i >= a && i < b);
  for (const m of text.matchAll(STRONG)) {
    const [a, b] = [m.index, m.index + m[0].length];
    if (touchesCode(a, b) || [a, a + 1, b - 2, b - 1].some(inInline)) continue;
    apply([...range(a, a + 2), ...range(b - 2, b)]);
  }
  for (const m of text.matchAll(EMPHASIS)) {
    const [a, b] = [m.index, m.index + m[0].length];
    if (touchesCode(a, b) || inInline(a) || inInline(b - 1)) continue;
    apply([
      [a, ""],
      [b - 1, ""],
    ]);
  }
  for (const m of text.matchAll(LINK)) {
    const [a, b] = [m.index, m.index + m[0].length];
    const [label, url] = [m[1]!, m[2]!];
    if (touchesCode(a, b) || inInline(a)) continue;
    const close = a + 1 + label.length; // "]"
    apply(label === url ? [...range(a, close + 2), [b - 1, ""]] : [[a, ""], [close, " "]]);
  }
  return out;
}

/** Highlight segments with unambiguous Markdown removed; matches are kept whole. */
export function plainSegments(segments: readonly SnippetSegment[]): SnippetSegment[] {
  const text = segments.map((s) => s.text).join("");
  const matched = new Uint8Array(text.length);
  let at = 0;
  for (const s of segments) {
    if (s.match) matched.fill(1, at, at + s.text.length);
    at += s.text.length;
  }
  const ops = edits(text, (i) => matched[i] === 1);
  const out: SnippetSegment[] = [];
  at = 0;
  for (const s of segments) {
    let t = "";
    for (let k = 0; k < s.text.length; k++) t += ops.get(at + k) ?? s.text[k];
    at += s.text.length;
    if (t.length > 0) out.push({ text: t, match: s.match });
  }
  if (out[0] && !out[0].match) out[0] = { ...out[0], text: out[0].text.trimStart() };
  const last = out.length - 1;
  if (out[last] && !out[last].match) out[last] = { ...out[last], text: out[last].text.trimEnd() };
  return out.filter((s) => s.text.length > 0);
}

/** A plain-text passage (relationship evidence): the same rules as `plainSegments`. */
export function plainPassage(text: string): string {
  return plainSegments([{ text, match: false }])
    .map((s) => s.text)
    .join("");
}
