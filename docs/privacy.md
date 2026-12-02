# Privacy and local-first design

How ThreadAtlas keeps imported conversations on your computer, and every network request it or
its tooling makes. Design record: [ADR 0001](adr/0001-stack-and-privacy.md).

## In short

Your conversations are imported, stored, indexed, grouped and searched on your computer, and
their content is not sent to any external service: no cloud API, no remote model, no
telemetry. ThreadAtlas is a local web application, so it does use networking, all of it on
the same machine except the setup downloads below:

| Connection | When | What it carries |
| --- | --- | --- |
| Browser ↔ ThreadAtlas server, HTTP on `127.0.0.1` | While you use the app | Pages and the app's own JSON endpoints, including your conversations' text, never leaving the computer |
| Server ↔ inference process, IPC (a child process) | Indexing and search by meaning | Text to embed and the resulting vectors, on the same computer |
| Server ↔ SQLite file | Always | Your archive, in a local file (`data/threadatlas.db` by default) |
| `npm run model:fetch` → `huggingface.co` | Once, when you run it | Plain downloads of four pinned model files; nothing about you or your data is sent |
| `npm ci` and package install scripts → registries | When you install | Downloads of dependencies; no app data |

While running, the app makes no outbound requests: the model is loaded from disk, fonts and
assets are bundled, and the Content-Security-Policy below stops the browser from contacting any
other host. External links (OpenAI's export instructions on the home page, and links inside
your imported messages) open in a new tab only when you click them, with no referrer. The full list of outbound requests made by
the tooling is at the end of this page.

## Configuration

ThreadAtlas is designed so imported conversation data never leaves your machine.

- **Localhost only.** `dev` and `start` bind to `127.0.0.1`, so the app is not
  reachable from other devices on your network.
- **DNS-rebinding protection.** Every request must be addressed to `127.0.0.1` or
  `localhost` (any port), or it gets `403`. This stops a malicious website from
  pointing its own domain at your machine and reading the app's pages
  (`src/proxy.ts`).
- **No Next.js telemetry.** Every Next.js script sets `NEXT_TELEMETRY_DISABLED=1`.
- **No remote fonts or assets.** No `next/font/google` or CDN assets; Tailwind's
  system font stack is used.
- **Browser locked to this origin.** A Content-Security-Policy restricts scripts,
  styles, images, fonts and network requests to `'self'`, so rendered content
  cannot make the browser contact third-party hosts. Also sent:
  `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `nosniff`, and a
  restrictive `Permissions-Policy`. The `X-Powered-By` header is disabled.
- **Search terms stay out of URLs and logs.** See [guide.md](guide.md#searching).
- **Data never committed.** `.gitignore` excludes `data/`, `exports/`,
  `imports/`, SQLite files, `conversations.json`, `chat.html` and `.zip`
  exports. Only synthetic fixtures under `tests/fixtures/` may be committed.
  Diagnostic reports (`*-report*.json`), review files (`*review*.txt`), files named
  `*.private.*`, top-level `private/` and `reports/` folders, the local development log
  (`docs/internal/`), lock files and keys are ignored too, as a backstop.
  `tests/repo-hygiene.test.ts` checks these rules and fails if a file with such a name is
  tracked or staged, including one added with `git add -f`.

## Development with Claude Code

Real data stays out of reach of the coding assistant. A real archive, its database and any
real-data reports and review files are kept outside the repository, in a private data folder
that the guard below protects.
Development and tests use synthetic fixtures only.

- **Rule** (`CLAUDE.md`, *Private data*): Claude Code never reads, lists, changes, copies or
  uploads that folder, directly or indirectly.
- **Guard** (`.claude/hooks/protect-private.mjs`, a PreToolUse hook on every tool call): it
  denies calls that reach the folder. The folder is a name under the home directory set in the
  hook; more absolute paths can be added, colon-separated, in `THREADATLAS_PROTECTED_PATHS`. It checks file paths after expansion and normalisation,
  including through symbolic links, and shell commands that name the folder, glob into it,
  change into it, search recursively from above it, or look up the home directory. It fails
  closed on errors, compares strings before touching the disk, and contains nothing private.
  If Claude Code was started with an environment variable (such as `DATABASE_URL`), or a
  project `.env*` file sets one, pointing into the folder, it denies every call until Claude
  Code is restarted without it. The message names the variable, never its value.
  Tests: `tests/privacy-guard.test.ts`, with synthetic paths only.
- **What the guard can't see:** it checks a tool call's text, not what a program does once it
  runs. A script or test that builds the path at run time, a program configured through files
  or settings it reads itself, or an encoded or otherwise obscured command can still reach the
  folder. Those are covered only by the rule. If the hook can't run (no Node.js), every call is
  blocked. If it times out, Claude Code treats that as a non-blocking error and lets the call
  through.

## Known outbound requests (no user data)

- `npm ci` (or `npm install`) contacts the npm registry.
- `npx playwright install` downloads browsers from `cdn.playwright.dev` into
  the Playwright cache (`~/Library/Caches/ms-playwright` on macOS, `~/.cache/ms-playwright` on
  Linux; outside the repo).
- `next dev` fetches `https://registry.npmjs.org/-/package/next/dist-tags` to
  show an "outdated version" hint. This is an anonymous GET carrying no app
  data; it fails silently offline.
- Next.js 16.4's automatic agent-upgrade check (`experimental.agentUpgrade`, default
  `"security"`) would make `next build` and `next dev` query `registry.npmjs.org` for
  release and advisory metadata. It is **turned off** in `next.config.ts`
  (`agentUpgrade: false`), and `tests/next-config.test.ts` fails if it is re-enabled.
  Upgrade Next.js deliberately instead.
- Installing Prisma downloads its schema-engine binary (used by migrations) from
  `binaries.prisma.sh`. Installing `better-sqlite3` downloads a prebuilt binary
  from GitHub releases (`github.com`, `release-assets.githubusercontent.com`).
- `npm run model:fetch` downloads the four pinned model files from `huggingface.co`
  (which redirects to its CDN) when, and only when, you run it. Plain GETs, no
  credentials or identifying headers.
- Installing `onnxruntime-node` runs a postinstall script. On macOS and Windows it
  downloads nothing. On **Linux x64** it fetches CUDA provider binaries from NuGet unless
  `ONNXRUNTIME_NODE_INSTALL=skip` is set (ThreadAtlas uses only the CPU provider).
- With the npm scripts, the Prisma CLI makes no network requests. Measured for
  `generate`, `validate`, `migrate diff` and `migrate deploy`; nothing was
  attempted. The Prisma Client and its SQLite adapter contain no network code.
- `umap-js` (the global graph's layout, G1e) and its dependencies (`ml-levenberg-marquardt`,
  `ml-matrix`, `ml-array-*`, `is-any-array`) are pure JavaScript with no install scripts; checked
  at installation, they contain no network, file-system or environment access. They run in the
  graph's worker thread on vectors only, never on text.
- `sigma` 3.0.3, `graphology` 0.26.0 and their dependencies (`graphology-utils`, `events`;
  `graphology-types` for type checking only), the Graph page's drawing (G1f), are MIT-licensed
  browser code with no install scripts; checked at installation, they contain no network,
  storage or `eval` code (only a `NODE_ENV` check). They draw on a canvas in the browser from
  data the page already loaded from this app: titles are painted as text, never inserted as
  HTML.
- The Graph page reads only this app's own read-only JSON endpoints (`/api/graph`,
  `/api/graph/evidence`, `/api/graph/conversation`), which check the `Host` and the request's
  site as the other routes do, are never cached and carry no error details.
