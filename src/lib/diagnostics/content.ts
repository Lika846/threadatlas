/**
 * D3b: content-aware section vectors, an experiment (`npm run diagnose:content`,
 * `docs/spikes/d3b-content/`). Read-only; nothing is stored and the production grouping is
 * unchanged.
 *
 * **Classification.** The chunker (`chunker.ts`) packs lines and sentences into 64-token chunks
 * without regard to content, so a chunk can hold a prose lead-in and the first lines of a code
 * block, and a chunk from the middle of a block carries no fence. Classification therefore
 * works on the whole message, line by line, and is then projected onto each chunk as the share
 * of its characters in each type:
 * - `prose`: everything not recognised below (lists, tables and headings included);
 * - `code`: fenced blocks in a programming language, a message stored as code, and unfenced lines
 *   with strong code signals;
 * - `command`: lines of shell blocks, prompt lines (`$ ls`), and unfenced lines that start with
 *   a known command and look like one;
 * - `output`: the other lines of a shell block that has prompts, untagged or `text` blocks, a
 *   stored execution output, and unfenced lines right after a command;
 * - `log`: timestamped or levelled lines, tracebacks and stack frames, error lines.
 *
 * `classifyText` without message context (a chunk's own text) is the baseline it is compared
 * with.
 *
 * **Weighting.** Each section is described by a weighted mean of its chunks, the weight
 * depending on the chunk's prose share s (the D2 sections, tree and cut rules are unchanged):
 * - `prose`: w = s; a section with less than one chunk's worth of prose keeps D2's plain mean.
 * - `down25`: w = s + 0.25 · (1 − s).
 * - `guarded`: as `prose`, but the plain mean is kept when the section's prose and non-prose
 *   parts point the same way (cosine ≥ τ): code that is about what the prose is about is
 *   knowledge, not noise.
 */
export const CONTENT_TYPES = ["prose", "code", "command", "output", "log"] as const;
export type ContentType = (typeof CONTENT_TYPES)[number];
export type TypedSpan = { start: number; end: number; type: ContentType };

const SHELL_LANGS = new Set(["bash", "sh", "shell", "zsh", "fish", "console", "terminal", "shell-session", "shellsession", "sh-session", "powershell", "pwsh", "ps1", "cmd", "bat", "batch"]);
const OUTPUT_LANGS = new Set(["text", "txt", "plaintext", "plain", "output", "out", "log", "logs", "stdout", "stderr"]);
const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)/;
const PROMPT = /^\s*(?:\$|%|>>>|PS [A-Za-z]:\\[^>]*>|[\w.-]+@[\w.-]+:\S*[$#])\s/;
const LOG = [
  /^\s*\[?\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/,
  /^\s*\[?\d{1,2}:\d{2}:\d{2}(?:[.,]\d+)?\]?\s/,
  /^\s*[A-Z][a-z]{2} +\d{1,2} \d{2}:\d{2}:\d{2}\s/,
  /^\s*\[?(?:TRACE|DEBUG|INFO|NOTICE|WARN|WARNING|ERROR|ERR|FATAL|CRITICAL|SEVERE)\]?(?::|\s)/,
  /^Traceback \(most recent call last\):/,
  /^\s+File ".+", line \d+/,
  /^\s+at\s.+(?:\(.+:\d+(?::\d+)?\)|:\d+:\d+)$/,
  /^\s*(?:[\w$]+\.)*(?:[A-Z]\w*)?(?:Error|Exception)\b:/,
  /^\s*(?:npm|yarn|pnpm) (?:ERR!|WARN|error)/,
  /^\s*(?:panic|fatal|error|warning)(?:\[\w+\])?: /,
  /^\s*goroutine \d+ \[/,
];
const COMMAND =
  /^\s*(?:sudo\s+)?(?:git|npm|npx|pnpm|yarn|pip3?|python3?|node|deno|bun|cd|ls|cp|mv|rm|mkdir|rmdir|touch|cat|less|grep|rg|find|curl|wget|docker|kubectl|brew|apt|apt-get|dnf|pacman|ssh|scp|rsync|chmod|chown|tar|unzip|zip|gzip|ffmpeg|magick|convert|exiftool|gpsbabel|pandoc|make|cargo|go|javac|java|gcc|clang|psql|mysql|sqlite3|awk|sed|head|tail|wc|sort|uniq|du|df|echo|export|source|systemctl|journalctl|crontab|jq|xargs|tee|vcgencmd|qpdf|pdftk)(?:\s+\S.*)?$/;
/** Evidence that a command-like line is a command: a flag, a path or file, a pipe or redirect, or very few words. */
const COMMAND_EVIDENCE = /\s--?\w|[/~]|\.\w{1,5}\b|[|>]|\$\w|=/;
const CODE_START =
  /^\s*(?:def |class |import |from [\w.]+ import |const |let |var |function\b|async |await |export |return\b|if\s*\(|}?\s*else\b|elif |for\s*\(|for \w+ in |while\s*\(|try\s*[:{]|except\b|catch\s*\(|#include|#!|public |private |protected |static |fn |func |package |using |namespace |SELECT\b|INSERT\b|UPDATE\b|DELETE\b|CREATE\b|ALTER\b|DROP\b|WHERE\b|GROUP BY\b|ORDER BY\b|<\/?[a-zA-Z][\w-]*[\s/>]|@[\w.]+\(|[\w.]+\s*:=)/;
const CODE_END = /(?:[{;(\[]|\):|=>|\*\/)\s*$/;
const CODE_CLOSE = /^\s*[}\])]+[;,)]*\s*$/;
const ASSIGN = /^\s*[A-Za-z_$][\w.$[\]"']*\s*[+\-*/%]?=\s*\S/;
const CODE_TOKEN = /\w\.\w+\(|\w\(|[[\]"';]/;
const SENTENCE_END = /[.!?]["')\]]*$/;

type Line = { start: number; end: number; text: string };

function linesOf(text: string): Line[] {
  const out: Line[] = [];
  let from = 0;
  for (const m of text.matchAll(/\r\n|[\n\r\u2028\u2029]/g)) {
    out.push({ start: from, end: m.index, text: text.slice(from, m.index) });
    from = m.index + m[0].length;
  }
  out.push({ start: from, end: text.length, text: text.slice(from) });
  return out;
}

const isLog = (s: string) => LOG.some((r) => r.test(s));
const isCommand = (s: string) => PROMPT.test(s) || (COMMAND.test(s) && !SENTENCE_END.test(s.trim()) && (COMMAND_EVIDENCE.test(s) || s.trim().split(/\s+/).length <= 3));
const isCode = (s: string) => CODE_START.test(s) || CODE_END.test(s) || CODE_CLOSE.test(s) || (ASSIGN.test(s) && CODE_TOKEN.test(s) && !SENTENCE_END.test(s.trim()));
/** Reads like running text: mostly letters, several words, a capital or sentence punctuation. */
function isProseLike(s: string): boolean {
  const t = s.trim();
  const words = t.split(/\s+/).length;
  const letters = (t.match(/[\p{L}\s,'’-]/gu) ?? []).length;
  return words >= 4 && letters / t.length >= 0.85 && (/^[\p{Lu}"'(]/u.test(t) || SENTENCE_END.test(t));
}

/** Per line: the type of a fenced block's lines. */
function blockTypes(lines: readonly string[], lang: string): ContentType[] {
  const l = lang.toLowerCase();
  const prompts = lines.some((s) => PROMPT.test(s));
  if (SHELL_LANGS.has(l) || (l === "" && prompts)) {
    return lines.map((s) => (!prompts || PROMPT.test(s) ? "command" : isLog(s) ? "log" : "output"));
  }
  if (OUTPUT_LANGS.has(l)) return lines.map((s) => (isLog(s) ? "log" : "output"));
  if (l === "") {
    const nonBlank = lines.filter((s) => s.trim() !== "");
    const logs = nonBlank.filter(isLog).length;
    if (nonBlank.length > 0 && logs * 2 >= nonBlank.length) return lines.map((s) => (isLog(s) ? "log" : "output"));
    if (nonBlank.some(isCode)) return lines.map(() => "code");
    return lines.map((s) => (isLog(s) ? "log" : "output"));
  }
  return lines.map(() => "code");
}

/**
 * Typed spans of a message (trimmed lines; blank lines are left out). `contentType` is the
 * stored message type: `code` is all code, `execution_output` all output or log.
 */
export function classifyText(text: string, contentType: string | null = null): TypedSpan[] {
  const lines = linesOf(text);
  const types: (ContentType | null)[] = lines.map(() => null);
  if (contentType === "code") lines.forEach((_, i) => (types[i] = "code"));
  else if (contentType === "execution_output") lines.forEach((l, i) => (types[i] = isLog(l.text) ? "log" : "output"));
  else {
    // Fenced blocks first (an unclosed fence runs to the end of the message).
    for (let i = 0; i < lines.length; i++) {
      const open = FENCE.exec(lines[i]!.text);
      if (!open) continue;
      const marker = open[1]!;
      let j = i + 1;
      const close = (s: string) => {
        const m = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(s);
        return m !== null && m[1]![0] === marker[0] && m[1]!.length >= marker.length;
      };
      while (j < lines.length && !close(lines[j]!.text)) j++;
      const inner = blockTypes(lines.slice(i + 1, j).map((l) => l.text), open[2]!);
      const fenceType: ContentType = SHELL_LANGS.has(open[2]!.toLowerCase()) ? "command" : OUTPUT_LANGS.has(open[2]!.toLowerCase()) ? "output" : inner.find((t) => t !== "prose") ?? "code";
      types[i] = fenceType;
      inner.forEach((t, k) => (types[i + 1 + k] = t));
      if (j < lines.length) types[j] = fenceType;
      i = j;
    }
    // Unfenced lines.
    let prev: ContentType | null = null;
    for (let i = 0; i < lines.length; i++) {
      const s = lines[i]!.text;
      if (types[i] !== null) {
        prev = types[i] ?? null;
        continue;
      }
      if (s.trim() === "") continue;
      let t: ContentType;
      if (isLog(s)) t = "log";
      else if (isCommand(s)) t = "command";
      else if (isCode(s)) t = "code";
      else if (/^(?:\s{2,}|\t)\S/.test(s) && (prev === "code" || prev === "log")) t = prev;
      else if ((prev === "command" || prev === "output") && !isProseLike(s)) t = "output";
      else t = "prose";
      types[i] = t;
      prev = t;
    }
  }
  const out: TypedSpan[] = [];
  lines.forEach((l, i) => {
    const lead = l.text.length - l.text.trimStart().length;
    const trail = l.text.length - l.text.trimEnd().length;
    if (l.text.trim() === "" || types[i] === null) return;
    out.push({ start: l.start + lead, end: l.end - trail, type: types[i]! });
  });
  return out;
}

export type Composition = Record<ContentType, number>;

/** Characters of each type inside [start, end), as shares (all prose when nothing is typed). */
export function composition(spans: readonly TypedSpan[], start: number, end: number): Composition {
  const c: Composition = { prose: 0, code: 0, command: 0, output: 0, log: 0 };
  let total = 0;
  for (const s of spans) {
    const n = Math.min(end, s.end) - Math.max(start, s.start);
    if (n > 0) {
      c[s.type] += n;
      total += n;
    }
  }
  if (total === 0) return { prose: 1, code: 0, command: 0, output: 0, log: 0 };
  for (const t of CONTENT_TYPES) c[t] /= total;
  return c;
}

/** The largest type of a composition (ties: the order of `CONTENT_TYPES`). */
export function dominant(c: Composition): ContentType {
  return CONTENT_TYPES.reduce((best, t) => (c[t] > c[best] ? t : best), "prose" as ContentType);
}

/** Mixed: at least two types each hold at least `minShare` of the characters. */
export const isMixed = (c: Composition, minShare = 0.2) => CONTENT_TYPES.filter((t) => c[t] >= minShare).length >= 2;

export const CONTENT_VARIANTS = ["d2", "prose", "down25", "guarded"] as const;
export type ContentVariant = (typeof CONTENT_VARIANTS)[number];
/** Weight of a non-prose character in `down25`. */
export const DOWN_WEIGHT = 0.25;
/** Below this much prose (in chunks' worth), a section keeps D2's plain mean. */
export const MIN_PROSE_CHUNKS = 1;
/**
 * `guarded` keeps the plain mean when the prose and non-prose parts of a section have at least
 * this cosine (corrected unit chunk vectors). Chosen on the development set only
 * (`docs/spikes/d3b-content/README.md`).
 */
export const GUARD_COSINE = 0.7;

const dot = (a: Float64Array, b: Float64Array) => a.reduce((s, x, i) => s + x * b[i]!, 0);
function weightedSum(vs: readonly Float64Array[], w: readonly number[]): Float64Array {
  const s = new Float64Array(vs[0]!.length);
  vs.forEach((v, k) => {
    for (let d = 0; d < s.length; d++) s[d]! += w[k]! * v[d]!;
  });
  return s;
}
function normalised(v: Float64Array): Float64Array | null {
  const l = Math.sqrt(dot(v, v));
  return l > 0 ? v.map((x) => x / l) : null;
}

export type ContentChoice = "plain" | "weighted" | "fallback" | "guard";

/**
 * A section's vector under a content variant, from its chunks (corrected unit vectors) and
 * their prose shares; `choice` says which rule decided it.
 */
export function contentVector(chunks: readonly Float64Array[], prose: readonly number[], variant: ContentVariant, guard = GUARD_COSINE): { vector: Float64Array; choice: ContentChoice } {
  if (chunks.length === 0) throw new Error("a section without chunks");
  const plain = () => normalised(weightedSum(chunks, chunks.map(() => 1)))!;
  if (variant === "d2") return { vector: plain(), choice: "plain" };
  if (variant === "down25") {
    const v = normalised(weightedSum(chunks, prose.map((s) => s + DOWN_WEIGHT * (1 - s))));
    return v ? { vector: v, choice: "weighted" } : { vector: plain(), choice: "fallback" };
  }
  const proseTotal = prose.reduce((a, b) => a + b, 0);
  const p = proseTotal >= MIN_PROSE_CHUNKS ? normalised(weightedSum(chunks, prose)) : null;
  if (!p) return { vector: plain(), choice: "fallback" };
  if (proseTotal === chunks.length) return { vector: p, choice: "plain" };
  if (variant === "guarded") {
    const q = normalised(weightedSum(chunks, prose.map((s) => 1 - s)));
    if (q && dot(p, q) >= guard) return { vector: plain(), choice: "guard" };
  }
  return { vector: p, choice: "weighted" };
}

/** Cosine of a section's prose and non-prose parts (null when either is empty). */
export function proseAgreement(chunks: readonly Float64Array[], prose: readonly number[]): number | null {
  if (chunks.length === 0) return null;
  const p = normalised(weightedSum(chunks, prose));
  const q = normalised(weightedSum(chunks, prose.map((s) => 1 - s)));
  return p && q ? dot(p, q) : null;
}
