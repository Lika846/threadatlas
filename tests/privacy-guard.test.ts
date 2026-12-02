/**
 * The Claude Code privacy guard (`.claude/hooks/protect-private.mjs`), run as Claude Code runs it:
 * a process reading a simulated PreToolUse payload on stdin. Synthetic paths only:
 * - the default guarded folder (`~/PrivateChatArchive`) appears only as a string, which the
 *   guard rejects before anything on disk is looked at;
 * - symbolic-link cases use a synthetic protected folder in the temp directory
 *   (`THREADATLAS_PROTECTED_PATHS`).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const HOOK = path.resolve(".claude/hooks/protect-private.mjs");
const PROJECT = process.cwd();
const HOME = os.homedir();
const PRIVATE = "~/PrivateChatArchive"; // never touched: string only

// A synthetic protected folder, and links into it.
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "threadatlas-guard-")));
const fake = path.join(tmp, "SyntheticPrivateZq");
fs.mkdirSync(fake);
fs.writeFileSync(path.join(fake, "threadatlas.db"), "synthetic");
fs.symlinkSync(fake, path.join(tmp, "link"));
fs.symlinkSync("link", path.join(tmp, "relative-link"));
fs.mkdirSync(path.join(tmp, "nest"));
fs.symlinkSync(path.join(tmp, "relative-link"), path.join(tmp, "nest", "chain"));
fs.symlinkSync(path.join(tmp, "loop-b"), path.join(tmp, "loop-a"));
fs.symlinkSync(path.join(tmp, "loop-a"), path.join(tmp, "loop-b"));
fs.writeFileSync(path.join(tmp, "ordinary.txt"), "synthetic");
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

type Result = { status: number | null; denied: boolean; reason: string };
function guard(tool_name: string, tool_input: Record<string, unknown>, raw?: string, extraEnv: Record<string, string> = {}): Result {
  const input = raw ?? JSON.stringify({ hook_event_name: "PreToolUse", tool_name, tool_input, cwd: PROJECT });
  const env = { ...process.env, THREADATLAS_PROTECTED_PATHS: fake, CLAUDE_PROJECT_DIR: PROJECT, ...extraEnv };
  const r = spawnSync(process.execPath, [HOOK], { input, env, encoding: "utf8", timeout: 10_000 });
  const out = r.stdout.trim() ? (JSON.parse(r.stdout) as { hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string } }) : {};
  return { status: r.status, denied: out.hookSpecificOutput?.permissionDecision === "deny", reason: out.hookSpecificOutput?.permissionDecisionReason ?? r.stderr };
}
const bash = (command: string) => guard("Bash", { command, description: "synthetic" });

describe("blocks the owner's private folder (string checks only)", () => {
  it.each([
    ["Read", { file_path: `${PRIVATE}/threadatlas.db` }],
    ["Read", { file_path: path.join(HOME, "privatechatarchive", "d2-review.txt") }], // case
    ["Read", { file_path: "$HOME/PrivateChatArchive/x" }],
    ["Read", { file_path: path.join(PROJECT, "..", "..", "PrivateChatArchive", "x") }],
    ["Write", { file_path: `${PRIVATE}/note.md`, content: "x" }],
    ["Edit", { file_path: `${PRIVATE}/x.json`, old_string: "a", new_string: "b" }],
    ["Glob", { pattern: "**/*.db", path: PRIVATE }],
    ["Glob", { pattern: "~/Private*/**" }],
    ["Grep", { pattern: "anything", path: `${PRIVATE}/` }],
    ["Grep", { pattern: "anything", path: "~" }],
    ["Artifact", { file_path: `${PRIVATE}/page.html` }],
    ["mcp__any__tool", { path: `${PRIVATE}/x` }],
    ["mcp__ide__executeCode", { code: `open('${PRIVATE}/threadatlas.db').read()` }],
  ])("%s %j", (tool, input) => {
    const r = guard(tool, input);
    expect(r.status).toBe(0);
    expect(r.denied).toBe(true);
    expect(r.reason).toMatch(/^Blocked by the ThreadAtlas privacy guard/);
  });

  it.each([
    `cat ${PRIVATE}/d2-report.json`,
    `cat ~/"Private"'Chat'Archive/x`,
    `cat ~/Private\\ChatArchive/x`,
    `P=Archive; ls ~/PrivateChat$P`,
    `ls ~/Private*`,
    `cat ~/P*/threadatlas.db`,
    `ls ${path.dirname(HOME)}/*/Pr?vateChat*`,
    `cat ~/{PrivateChatArchive,x}/a`,
    `cd ~ && cat Private*/x`,
    `cd ${path.relative(PROJECT, HOME) || "."} && cat */threadatlas.db`,
    `find ~ -name "*.db"`,
    `grep -r secret ~`,
    `rg secret $HOME`,
    `tar czf /tmp/x.tgz ~`,
    `rsync -a ~/ /tmp/backup`,
    `cp -R ~ /tmp/copy`,
    `cd ~ && find . -name x`,
    `find / -name threadatlas.db`,
    `ls ~ | xargs -I{} cat ~/{}/threadatlas.db`,
    `node -e "console.log(require('os').homedir())"`,
    `python3 -c "import os; print(os.listdir(os.path.expanduser('~')))"`,
    `DATABASE_URL="file:$HOME/PrivateChatArchive/threadatlas.db" npm run diagnose`,
  ])("Bash: %s", (command) => {
    expect(bash(command).denied).toBe(true);
  });

  it("refuses scripts written to name the folder (but not documentation)", () => {
    expect(guard("Write", { file_path: path.join(tmp, "x.sh"), content: `cat ${PRIVATE}/x` }).denied).toBe(true);
    expect(guard("Edit", { file_path: path.join(tmp, "x.mjs"), old_string: "a", new_string: `fs.readFileSync("/Users/someone/PrivateChatArchive/x")` }).denied).toBe(true);
    expect(guard("Write", { file_path: path.join(tmp, "notes.md"), content: `Keep data in ${PRIVATE}/.` }).denied).toBe(false);
  });
});

describe("symbolic links and paths into a (synthetic) protected folder", () => {
  it.each([
    ["Read", { file_path: path.join(fake, "threadatlas.db") }],
    ["Read", { file_path: path.join(tmp, "link", "threadatlas.db") }],
    ["Read", { file_path: path.join(tmp, "relative-link", "threadatlas.db") }],
    ["Read", { file_path: path.join(tmp, "nest", "chain", "threadatlas.db") }],
    ["Read", { file_path: path.join(tmp, "nest", "..", "link") }],
    ["Glob", { pattern: "*", path: path.join(tmp, "link") }],
    ["Grep", { pattern: "x", path: tmp }], // recursive from an ancestor
  ])("%s %j", (tool, input) => {
    expect(guard(tool, input).denied).toBe(true);
  });

  it.each([`cat ${tmp}/link/threadatlas.db`, `cd ${tmp}/nest/chain && ls`, `ls ${tmp}/S*`, `find ${tmp} -type f`, `D=${tmp}/link; cat $D/threadatlas.db`])("Bash: %s", (command) => {
    expect(bash(command).denied).toBe(true);
  });

  it("fails closed on a link loop and on input it can't read", () => {
    expect(guard("Read", { file_path: path.join(tmp, "loop-a", "x") }).denied).toBe(true);
    const broken = guard("Read", {}, "not json");
    expect(broken.status).toBe(2);
    expect(broken.reason).toMatch(/fail closed/);
  });
});

describe("configuration that points to protected data denies every call (values never shown)", () => {
  const readme = { file_path: path.join(PROJECT, "README.md") };
  const project = (files: Record<string, string>) => {
    const dir = fs.mkdtempSync(path.join(tmp, "project-"));
    fs.mkdirSync(path.join(dir, "prisma"));
    for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), text);
    return dir;
  };

  it.each([
    ["DATABASE_URL", `file:${fake}/threadatlas.db`],
    ["DATABASE_URL", `file:${tmp}/link/threadatlas.db`], // through a symbolic link
    ["DATABASE_URL", "file:/Users/someone/PrivateChatArchive/threadatlas.db"], // the guarded folder, by name
    ["SOME_OTHER_SETTING", `${fake}/reports`],
  ])("inherited %s", (name, value) => {
    const r = guard("Read", readme, undefined, { [name]: value });
    expect(r.denied).toBe(true);
    expect(r.reason).toContain(`environment variable ${name}`);
    expect(r.reason).not.toContain(value);
    expect(r.reason).not.toContain(fake);
    expect(bash("git status").denied).toBe(false); // without it, the same session works
  });

  it.each([
    [".env.local", `DATABASE_URL="file:${fake}/threadatlas.db"\n`, "sets DATABASE_URL"],
    [".env", `# comment\nexport DATABASE_URL=file:${tmp}/relative-link/threadatlas.db # private\n`, "sets DATABASE_URL"],
    ["prisma/.env", "DATABASE_URL=file:$HOME/PrivateChatArchive/threadatlas.db\n", "sets DATABASE_URL"],
  ])("project file %s", (file, text, expected) => {
    const dir = project({ [file]: text });
    const r = guard("Bash", { command: "npm run dev" }, undefined, { CLAUDE_PROJECT_DIR: dir });
    expect(r.denied).toBe(true);
    expect(r.reason).toContain(`project file ${file} ${expected}`);
    expect(r.reason).not.toContain(fake);
  });

  it("a .env file that is itself a link into protected data", () => {
    const dir = project({});
    fs.symlinkSync(path.join(fake, "threadatlas.db"), path.join(dir, ".env.production"));
    expect(guard("Read", readme, undefined, { CLAUDE_PROJECT_DIR: dir }).reason).toContain("project file .env.production links into");
  });

  it("synthetic settings, comments and the repository's own .env.example are fine", () => {
    const dir = project({ ".env.local": `DATABASE_URL="file:${tmp}/synthetic/threadatlas.db"\n# DATABASE_URL=file:${fake}/x.db\n`, ".env.example": "DATABASE_URL=\n" });
    expect(guard("Read", readme, undefined, { CLAUDE_PROJECT_DIR: dir, DATABASE_URL: `file:${tmp}/synthetic/threadatlas.db` }).denied).toBe(false);
    expect(guard("Read", readme).denied).toBe(false); // this repository as it is
  });
});

describe("leaves ordinary development alone", () => {
  it.each([
    ["Read", { file_path: path.join(PROJECT, "README.md") }],
    ["Read", { file_path: path.join(tmp, "ordinary.txt") }],
    ["Write", { file_path: path.join(PROJECT, "src", "x.ts"), content: "export const x = 1;" }],
    ["Edit", { file_path: path.join(PROJECT, "CLAUDE.md"), old_string: "a", new_string: `Never access ${PRIVATE}/.` }],
    ["Glob", { pattern: "**/*.ts", path: PROJECT }],
    ["Grep", { pattern: "PrivateChatArchive", path: path.join(PROJECT, "docs") }],
    ["Agent", { description: "x", prompt: `Do not touch ${PRIVATE}.` }],
    ["WebSearch", { query: "TextTiling segmentation" }],
  ])("%s %j", (tool, input) => {
    const r = guard(tool, input);
    expect(r.status).toBe(0);
    expect(r.denied).toBe(false);
  });

  it.each([
    "npm test",
    "git status --short",
    "ls -la ~",
    "fnm exec --using=24 -- npx vitest run src/lib/diagnostics",
    `cd ${PROJECT} && npm run lint`,
    `S=${tmp}; ls $S/ordinary.txt && cat $S/ordinary.txt`,
    'rm -rf "${TMPDIR%/}/threadatlas-d0-example"',
    'find src -name "*.ts" | head',
    "grep -rn homedir src",
    "cd .. && ls",
    `node -e "console.log(1 + 1)"`,
  ])("Bash: %s", (command) => {
    const r = bash(command);
    expect(r.status).toBe(0);
    expect(r.denied).toBe(false);
  });
});
