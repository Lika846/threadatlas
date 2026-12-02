#!/usr/bin/env node
/**
 * PreToolUse privacy guard for Claude Code in ThreadAtlas.
 *
 * Denies any tool call that would read, list, change, copy or upload the owner's private data
 * directory (`~/PrivateChatArchive`, plus any absolute paths in `THREADATLAS_PROTECTED_PATHS`,
 * colon-separated). It holds no private content and never opens the protected directory: every
 * path is compared as a string before anything on disk is looked at, and symbolic links are
 * followed one component at a time, stopping as soon as a link leads into a protected path.
 *
 * Checks:
 * - **Path fields** of file tools (Read, Write, Edit, NotebookEdit, Glob, Grep, Artifact, and any
 *   other tool's path-like strings): `~`, `$HOME`, `file:` and relative paths are expanded,
 *   `..` normalised, case and Unicode form ignored, symbolic links resolved.
 * - **Shell commands** (Bash, and any `command`/`code`/`script` field), fail-closed:
 *   - any mention of a protected directory's name, after removing quotes and backslashes and
 *     substituting variables assigned in the command or set in the environment;
 *   - any path or glob that resolves to, or could expand into, a protected path, including after
 *     `cd`;
 *   - a recursive or archiving command (find, grep -r, rg, tar, rsync, cp -r, …) on an ancestor
 *     of a protected path (home, `/Users`, `/`);
 *   - code that asks for the home directory (`os.homedir`, `expanduser`, …).
 * - **Scripts written by Claude** (Write/Edit of .sh, .js, .ts, .py, …) whose content names a
 *   protected directory. This file and its test are exempt.
 * - **Grep and Glob** on an ancestor of a protected path, when they could descend into it.
 * - **Configuration that points there** (checked first, for every tool): an inherited environment
 *   variable (such as `DATABASE_URL`) or a setting in a project `.env*` file (the project root
 *   and `prisma/`) whose value names or leads into a protected path. Then programs Claude runs
 *   (`npm run dev`, `db:deploy`, diagnostics) would open the private database without any path
 *   in the command, so every tool call is denied until Claude Code is restarted without it. The
 *   reason names the variable and file, never the value.
 *
 * Output: a JSON "deny" decision. Any internal error also denies (exit 2): the guard fails
 * closed. It cannot see what a program does once it runs; see `docs/privacy.md`.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const HOME = os.homedir();
const PROJECT = path.resolve(import.meta.dirname, "..", "..");
const EXEMPT = [path.join(PROJECT, ".claude", "hooks", "protect-private.mjs"), path.join(PROJECT, "tests", "privacy-guard.test.ts")].map(canon);

/** A path as compared: absolute, normalised, NFC, lower case, without a trailing slash. */
function canon(p) {
  const r = path.resolve(p).normalize("NFC").toLowerCase();
  return r.length > 1 ? r.replace(/\/+$/, "") : r;
}

const PROTECTED = [path.join(HOME, "PrivateChatArchive"), ...(process.env.THREADATLAS_PROTECTED_PATHS ?? "").split(":").filter((p) => path.isAbsolute(p))].map(canon);
const NAMES = [...new Set(PROTECTED.map((p) => path.basename(p)))];

const inside = (c, base) => c === base || c.startsWith(base === "/" ? "/" : `${base}/`);
const isProtected = (c) => PROTECTED.some((b) => inside(c, b));
/** Strictly above a protected path (home, /Users, /). */
const isAncestor = (c) => PROTECTED.some((b) => b !== c && inside(b, c));

/**
 * Resolves symbolic links one component at a time, never touching a protected path: each
 * candidate is compared before it is looked at. Returns the resolved path and whether it is,
 * or passed through, a protected path.
 */
function resolveSafely(abs) {
  const queue = path.resolve(abs).split("/").filter(Boolean);
  let cur = "/";
  let hops = 0;
  while (queue.length > 0) {
    const part = queue.shift();
    if (part === ".") continue;
    if (part === "..") {
      cur = path.dirname(cur);
      continue;
    }
    const next = path.join(cur, part);
    if (isProtected(canon(next))) return { blocked: true, resolved: next };
    let st;
    try {
      st = fs.lstatSync(next);
    } catch {
      const rest = path.join(next, ...queue);
      return { blocked: isProtected(canon(rest)), resolved: rest };
    }
    if (st.isSymbolicLink()) {
      if (++hops > 40) return { blocked: true, resolved: next }; // a loop: fail closed
      let target;
      try {
        target = fs.readlinkSync(next);
      } catch {
        return { blocked: true, resolved: next };
      }
      if (path.isAbsolute(target)) cur = "/";
      queue.unshift(...target.split("/").filter(Boolean));
      continue;
    }
    cur = next;
  }
  return { blocked: isProtected(canon(cur)), resolved: cur };
}

const USER = os.userInfo().username;
/** Expands `~`, `~user`, `$HOME`, `${HOME}` and `file:`; relative paths against `cwd`. */
function expand(raw, cwd) {
  let s = raw.replace(/^file:(\/\/)?/i, "");
  s = s.replace(/^\$\{?HOME\}?(?=\/|$)/, HOME);
  const tilde = /^~([^/]*)(\/.*)?$/.exec(s);
  if (tilde) {
    const user = tilde[1];
    const home = user === "" || user === USER ? HOME : path.join(path.dirname(HOME), user);
    s = home + (tilde[2] ?? "");
  }
  return path.resolve(cwd, s);
}

const GLOB = /[*?[\]{}]/;
/** One path component of a glob as a regular expression (braces match anything: fail closed). */
function componentRegex(g) {
  let re = "";
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else if (c === "{" || c === "}") re += ".*";
    else if (c === "[") {
      const end = g.indexOf("]", i + 1);
      if (end < 0) re += "\\[";
      else {
        re += `[${g.slice(i + 1, end).replace(/^!/, "^").replace(/\\/g, "\\\\")}]`;
        i = end;
      }
    } else re += c.replace(/[.+^$()|\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "i");
}

/** Whether an absolute glob could match a protected path ("reach") or only one of its ancestors. */
function globReach(absPattern) {
  const g = absPattern.normalize("NFC").split("/").filter(Boolean);
  let reach = false;
  let ancestor = false;
  for (const p of PROTECTED) {
    const pc = p.split("/").filter(Boolean);
    let ok = true;
    let star = false;
    for (let i = 0; i < Math.min(g.length, pc.length); i++) {
      if (g[i] === "**") {
        star = true;
        break;
      }
      if (!componentRegex(g[i]).test(pc[i])) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    if (star || g.length >= pc.length) reach = true;
    else ancestor = true;
  }
  return { reach, ancestor };
}

/** Checks one path-like string: a reason to deny, "ancestor" when it is above a protected path, or null. */
function checkPath(raw, cwd) {
  if (typeof raw !== "string" || raw === "") return null;
  const abs = expand(raw, cwd);
  if (GLOB.test(raw)) {
    const r = globReach(abs);
    if (r.reach) return "a path pattern that could match the private data directory";
    if (r.ancestor) return "ancestor";
  }
  if (isProtected(canon(abs))) return "a path inside the private data directory";
  const { blocked, resolved } = resolveSafely(abs);
  if (blocked) return "a path that leads (through a symbolic link) into the private data directory";
  return isAncestor(canon(resolved)) ? "ancestor" : null;
}

const flat = (s) => s.normalize("NFC").replace(/\\\n/g, "").replace(/\$'/g, "").replace(/[\\'"`]/g, "").toLowerCase();
const namesIn = (s) => NAMES.some((n) => flat(s).includes(n)) || PROTECTED.some((p) => flat(s).includes(p));

const HOME_API = /os\.homedir|homedir\s*\(|expanduser|path\.home\s*\(|process\.env\.home\b|process\.env\[\s*['"]home|environ(\.get\(|\[)\s*['"]home|getenv\(\s*['"]home|env::home_dir|\$env:userprofile|nsHomeDirectory/i;
const TRAVERSAL =
  /(^|[\s;&|(`$])(find|fd|rg|ag|ack|tree|du|tar|zip|7z|rsync|scp|sftp|mdfind|mdls|locate|ditto|cpio|ln|open|xargs)(?=\s|$)|(^|[\s;&|(`])(grep|egrep|fgrep|zgrep|ls|chmod|chown|rm)\b[^;&|]*?\s(-[a-zA-Z]*[rR][a-zA-Z]*|--recursive)(?=\s|$)|(^|[\s;&|(`])cp\b[^;&|]*?\s-[a-zA-Z]*[rRa][a-zA-Z]*(?=\s|$)/;

/** Checks a shell command: a reason to deny, or null. */
function checkShell(cmd, cwd) {
  if (typeof cmd !== "string") return null;
  // Variables assigned in the command, and the environment, substituted (twice, for nesting).
  const assigned = {};
  for (const m of cmd.matchAll(/(?:^|[\s;&|(])([A-Za-z_][A-Za-z0-9_]*)=("[^"]*"|'[^']*'|[^\s;&|)]*)/g)) assigned[m[1]] = m[2].replace(/^["']|["']$/g, "");
  const env = { ...process.env, HOME, ...assigned };
  let sub = cmd;
  for (let k = 0; k < 2; k++) sub = sub.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)[^}]*\}|\$([A-Za-z_][A-Za-z0-9_]*)/g, (m, a, b) => env[a ?? b] ?? m);
  if (namesIn(cmd) || namesIn(sub)) return "a command that names the private data directory";
  if (HOME_API.test(sub)) return "code that looks up the home directory (it could reach the private data directory)";
  let here = cwd;
  if (isProtected(canon(here))) return "a working directory inside the private data directory";
  let ancestor = isAncestor(canon(here)) && TRAVERSAL.test(sub);
  const tokens = sub.split(/[\s;&|()<>`]+/).filter(Boolean);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i].replace(/^["']+|["']+$/g, "");
    if (t === "cd" || t === "pushd") {
      const target = (tokens[i + 1] ?? "~").replace(/^["']+|["']+$/g, "");
      const dest = target.startsWith("-") ? HOME : expand(target, here);
      const r = checkPath(target.startsWith("-") ? "~" : target, here);
      if (r && r !== "ancestor") return `a command that changes into ${r.replace(/^a path /, "")}`;
      if (r === "ancestor" || isAncestor(canon(dest))) ancestor = true;
      here = dest;
      i++;
      continue;
    }
    for (const part of t.split("=")) {
      const v = part.replace(/^["']+|["']+$/g, "");
      if (!(v.includes("/") || v.startsWith("~") || v.startsWith(".") || GLOB.test(v))) continue;
      const r = checkPath(v, here);
      if (r === "ancestor") ancestor = true;
      else if (r) return `a command with ${r}`;
    }
  }
  if (ancestor && TRAVERSAL.test(sub)) return "a recursive, listing or archiving command on a folder that contains the private data directory";
  return null;
}

const SCRIPT = /\.(sh|bash|zsh|command|js|mjs|cjs|ts|mts|cts|tsx|jsx|py|rb|pl|php|swift|go|rs|java|kt|applescript|scpt|ipynb)$/i;
/** Fields that hold text, not paths, per tool (everything else is checked). */
const TEXT_FIELDS = {
  Bash: ["description"],
  Write: ["content"],
  Edit: ["old_string", "new_string"],
  MultiEdit: ["edits"],
  NotebookEdit: ["new_source"],
  Grep: ["pattern"],
  Agent: ["prompt", "description"],
  Task: ["prompt", "description"],
  WebSearch: ["query"],
  WebFetch: ["prompt"],
  Artifact: ["edits", "description", "label", "title", "prompt", "capabilities"],
  AskUserQuestion: ["*"],
  SendFeedback: ["*"],
  TodoWrite: ["*"],
  ScheduleWakeup: ["prompt", "reason"],
};
const SHELL_FIELDS = new Set(["command", "code", "script", "cmd"]);

/** Every string of a tool input except text fields: [key, value] pairs. */
function strings(value, skip, key = "", out = []) {
  if (skip.includes("*") || skip.includes(key)) return out;
  if (typeof value === "string") out.push([key, value]);
  else if (Array.isArray(value)) for (const v of value) strings(v, skip, key, out);
  else if (value && typeof value === "object")
    for (const [k, v] of Object.entries(value)) {
      if (key === "files") out.push(["files", k]); // an Artifact files map: published path → source
      strings(v, skip, k, out);
    }
  return out;
}

/** Whether a configuration value names or leads into a protected path (`deep`: also through links). */
function refersToProtected(value, deep) {
  if (typeof value !== "string" || value === "") return false;
  if (namesIn(value)) return true;
  for (const raw of value.split(/[\s;,]+/)) {
    const part = raw.replace(/^["']+|["']+$/g, "").replace(/^file:(\/\/)?/i, "");
    for (const p of part.split(":")) {
      if (!/^(~|\/|\$\{?HOME)/.test(p)) continue;
      const abs = expand(p, "/");
      if (isProtected(canon(abs)) || (deep && resolveSafely(abs).blocked)) return true;
    }
  }
  return false;
}

/** Variables whose value is also followed through symbolic links (database and model locations). */
const DEEP_VARIABLES = new Set(["DATABASE_URL", "THREADATLAS_MODEL_DIR"]);

/** A reason to deny every call: inherited environment or project `.env*` settings that point to protected data. */
function configurationReason(projectDir) {
  for (const [name, value] of Object.entries(process.env)) {
    if (name === "THREADATLAS_PROTECTED_PATHS") continue;
    if (refersToProtected(value, DEEP_VARIABLES.has(name))) return `Claude Code was started with the environment variable ${name} pointing to the private data directory. Close this session and start Claude Code from a shell without it (for example a new terminal)`;
  }
  for (const dir of [projectDir, path.join(projectDir, "prisma")]) {
    let names = [];
    try {
      names = fs.readdirSync(dir).filter((f) => /^\.env/.test(f));
    } catch {
      continue;
    }
    for (const f of names) {
      const file = path.join(dir, f);
      const shown = path.relative(projectDir, file);
      if (resolveSafely(file).blocked) return `the project file ${shown} links into the private data directory`;
      let text = "";
      try {
        if (fs.statSync(file).size > 1_000_000) return `the project file ${shown} is too large to check`;
        text = fs.readFileSync(file, "utf8");
      } catch {
        continue;
      }
      for (const line of text.split(/\r?\n/)) {
        const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/.exec(line);
        if (m && refersToProtected(m[2].replace(/\s+#.*$/, ""), true)) return `the project file ${shown} sets ${m[1]} to the private data directory. Remove that setting (keep it in a terminal you run yourself)`;
      }
    }
  }
  return null;
}

/** The decision for one tool call: a reason to deny, or null. */
export function decide(input) {
  const projectDir = process.env.CLAUDE_PROJECT_DIR && path.isAbsolute(process.env.CLAUDE_PROJECT_DIR) ? process.env.CLAUDE_PROJECT_DIR : PROJECT;
  const config = configurationReason(projectDir);
  if (config) return config;
  const tool = input.tool_name ?? "";
  const ti = input.tool_input ?? {};
  const cwd = typeof input.cwd === "string" && path.isAbsolute(input.cwd) ? input.cwd : process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
  // Text written into a script must not name the private directory.
  const target = ti.file_path ?? ti.notebook_path;
  if (typeof target === "string" && SCRIPT.test(target) && !EXEMPT.includes(canon(expand(target, cwd)))) {
    const text = [ti.content, ti.new_string, ti.new_source, ...(Array.isArray(ti.edits) ? ti.edits.map((e) => e?.new_string) : [])].filter((x) => typeof x === "string").join("\n");
    if (namesIn(text)) return "a script whose text names the private data directory";
  }
  // Recursive searches from an ancestor.
  if (tool === "Grep" || tool === "Glob") {
    const base = ti.path ?? cwd;
    const r = checkPath(base, cwd);
    if (r && r !== "ancestor") return r;
    const pattern = tool === "Glob" ? ti.pattern : ti.glob;
    if (typeof pattern === "string") {
      const abs = expand(pattern, expand(base, cwd));
      const g = globReach(abs);
      if (g.reach) return "a search pattern that could match the private data directory";
    }
    if (r === "ancestor" || isAncestor(canon(expand(base, cwd)))) return "a recursive search from a folder that contains the private data directory";
  }
  for (const [key, value] of strings(ti, TEXT_FIELDS[tool] ?? [])) {
    if (tool === "Bash" || SHELL_FIELDS.has(key)) {
      const r = checkShell(value, cwd);
      if (r) return r;
      continue;
    }
    if (namesIn(value)) return "an input that names the private data directory";
    if (/^(~|\/|\$\{?HOME|file:|\.\.?\/)/.test(value) || (key.toLowerCase().includes("path") && value !== "")) {
      const r = checkPath(value, cwd);
      if (r && r !== "ancestor") return r;
    }
  }
  return null;
}

function deny(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: `Blocked by the ThreadAtlas privacy guard: ${reason}. The owner's private data directory is off limits to Claude Code for any purpose, including verification. Use synthetic fixtures; if the owner needs something run there, ask them to run it themselves.`,
      },
    }),
  );
}

if (process.argv[1] && canon(process.argv[1]) === canon(import.meta.filename)) {
  let raw = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (d) => (raw += d));
  process.stdin.on("end", () => {
    try {
      const reason = decide(JSON.parse(raw));
      if (reason) deny(reason);
      process.exit(0);
    } catch {
      process.stderr.write("ThreadAtlas privacy guard: could not check this tool call, so it is blocked (fail closed).\n");
      process.exit(2);
    }
  });
}
