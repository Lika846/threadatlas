# Impeccable design guidance (vendored text, documentation only)

> **Status:** adopted by the owner on 2026-12-05 as documentation only.
> **Not affiliated:** ThreadAtlas is not affiliated with or endorsed by Impeccable or its author,
> and does not install, run or integrate any Impeccable software.

ThreadAtlas uses a small, pinned selection of the **text** of
[Impeccable](https://impeccable.style)'s design playbooks (by Paul Bakaus; source:
<https://github.com/pbakaus/impeccable>) as reference material
for interface reviews and design work. Nothing of Impeccable's infrastructure is installed or run.

## What this is, and what it is not

| | |
| --- | --- |
| **Is** | 18 Markdown playbooks, copied byte for byte, plus Impeccable's `LICENSE` and `NOTICE.md`, read by people and by Claude as guidance |
| **Is not** | The Impeccable skill, plugin, CLI, native engine, hooks, MCP server, Live Mode, browser extension or account integration |
| **Never** | Installed with `/plugin`, `npx impeccable`, `npx skills` or the `curl` setup prompt; never placed in `.claude/skills/`, so Claude Code does not load it as a skill; never allowed to change `~/.claude/`, `CLAUDE.md`, `settings*.json` or any other agent configuration |

The files sit under `docs/`, so Claude Code does not discover them automatically. They apply
only when a task names them, through [DESIGN.md](../DESIGN.md) or this file.

## Provenance

- **Source:** `https://github.com/pbakaus/impeccable`, tag **`skill-v4.13.2`** (commit
  `179c3919db60d1b097268e241c96cd198698a929`, 2026-12-02). Files are from
  `plugin/skills/impeccable/reference/`, plus `LICENSE` and `NOTICE.md` from the repository root.
- **Reviewed:** source, documentation and privacy notes at `main` `fd00b34` (2026-12-04), read
  only, on 2026-12-05, before adoption. The selected files were checked for instructions that run
  the engine, download dependencies, enable hooks or change configuration (substitute table below).
- **Unmodified:** every file is identical to the tag. Checksums are in the table below.
  ThreadAtlas-specific rules live in this README and in [DESIGN.md](../DESIGN.md), never in the copies.

## Licence and attribution

- Impeccable is © 2025 Paul Bakaus, licensed under the **Apache License 2.0**
  ([`skill-v4.13.2/LICENSE`](skill-v4.13.2/LICENSE)). Its README notes that it started from
  Anthropic's `frontend-design` skill.
- `NOTICE.md` is included unmodified, as Apache-2.0 §4(d) requires. Its third-party entries
  cover files *not* included here (the iOS/Android references and the browser extension).
- The copies are unmodified, so §4(b)'s modification notice does not apply. If a copy is ever
  edited, it must say so in a prominent notice at the top of that file.
- **Adapted material.** PRODUCT.md, DESIGN.md (§10 and the quality-floor items it names) and the
  method of the 2026-12-05 UX audit adapt ideas from the playbooks listed in DESIGN.md §10. They
  are paraphrased and condensed for ThreadAtlas, not copied (apart from a few short quoted
  phrases), and each says so where it does it, with the version and a link. To be safe, they are
  treated as Apache-2.0 derivative material: the licence and notice above accompany them, and
  their provenance notes act as the statement of changes (§4(b)).
- ThreadAtlas is MIT licensed. Redistributing Apache-2.0 files inside an MIT repository is
  allowed when their licence and notice travel with them, as they do here.
- Public credit: the README's *Acknowledgements* section.

## Publication

The 18 playbooks in `skill-v4.13.2/reference/` are kept **in the private repository only** for
now: the publication builder excludes that folder. The public repository carries this README,
`skill-v4.13.2/LICENSE` and `skill-v4.13.2/NOTICE.md`, so the licence and notice travel with the
adapted material in [PRODUCT.md](../PRODUCT.md), [DESIGN.md](../DESIGN.md) and the UX audit
method. Anyone can read the same files at the pinned tag upstream.

## Selection

Chosen for an **Operate/Read** product (a knowledge tool and a reading surface), for refining
an existing interface without redesigning it.

| File | Used for |
| --- | --- |
| `operate.md`, `mode-operate.md`, `mode-read.md` | Product-UI and reading-surface principles: earned familiarity, restraint, type scale, density |
| `craft-floor.md` | Quality floor: contrast, focus, spacing, type checks; its bans are read critically (see DESIGN.md §10) |
| `audit.md` | Technical audit dimensions: accessibility, performance, theming, responsive, anti-patterns; report format |
| `critique-rubric.md` | Heuristic scoring (Nielsen's ten) and persona walkthroughs |
| `layout.md`, `typeset.md`, `colorize.md` | Hierarchy, spacing and rhythm; reading typography; semantic colour |
| `clarify.md`, `harden.md`, `onboard.md` | Copy and errors; edge, empty and failure states; first run |
| `distill.md`, `quieter.md`, `polish.md` | Reducing clutter and noise; final-pass checklist |
| `adapt.md`, `animate.md` | Responsive behaviour; purposeful motion and reduced motion |
| `shape.md` | Writing a UX brief before code (for example G2 Rediscover's proposal) |

**Not included, on purpose:**
- `live`, `generate`: browser injection and source edits.
- `new-work*`, `visualize`, `craft`: visual-world and comp generation, image models.
- `bolder`, `overdrive`, `delight`: amplification works against "no unnecessary redesign".
- `init`, `document`, `extract`, `component-review`: engine-driven; their outputs are replaced by
  our own [PRODUCT.md](../PRODUCT.md) and [DESIGN.md](../DESIGN.md).
- `hooks`, `doctor`, `foundations`, `routing`, `optimize`, the native-platform references and
  `SKILL.md`: engine setup, or not applicable.

## Rules of use

1. **Read, don't run.** Every command in the copies that starts with
   `"<skill-base-dir>/scripts/impeccable"`, `impeccable …`, `npx …` or `/impeccable …` is
   **not executed**. Use the substitute in the next table.
2. **Our product decisions win.** Where a playbook conflicts with [PRODUCT.md](../PRODUCT.md)
   or [DESIGN.md](../DESIGN.md), ours apply. In particular, the visualisation and
   uncertainty rules in DESIGN.md §6–§8 have no counterpart in Impeccable.
3. **Refinement, not redesign.** Use the playbooks to find and fix problems in the existing
   interface. Its push towards a "committed visual world" applies only if the owner asks for a
   redesign.
4. **Synthetic data only.** Screenshots and walkthroughs use the hand-written synthetic sets on
   a temporary database (procedure below), never the owner's archive and never a plain
   `npm run dev`, which opens `data/threadatlas.db`.
5. **No new dependencies or network services.** Font fetching, image generation, design
   "rolls", uploads and version checks are all outside scope.

### Substitutes for engine references in the copies

| Reference in the playbooks | Where | ThreadAtlas substitute |
| --- | --- | --- |
| `impeccable shot <page>` (desktop + mobile screenshots) | `craft-floor.md:7`, `polish.md:22` | Synthetic Playwright walkthrough (below) at 1440×900, 390×844 and 640 px (200% zoom), light and dark |
| `impeccable detect …` (anti-pattern scan) | `audit.md:69`, `layout.md:28`, `typeset.md:27` | Manual review with DESIGN.md §10; the `web-interface-review` skill (Vercel guidelines + React Flow checklist); `styles.test.ts` contrast tests |
| `impeccable motion-capture …` | `animate.md:88–89` | Playwright with `reducedMotion: "reduce"` and `"no-preference"`; inspect transitions by hand |
| `impeccable font-fetch` / Google Fonts | `craft-floor.md:39` | Not applicable: system fonts only (no web fonts, no network) |
| `audit-storage`, `critique-storage` | `audit.md:157`, `polish.md:32,102` | Write the report to `docs/ui-review/<date>/README.md` |
| `impeccable context`, hooks | `polish.md:95`, `craft-floor.md:3` | Read PRODUCT.md and DESIGN.md directly; no hook runs |
| `impeccable concept-seed` | `mode-operate.md:3`, `mode-read.md:3` | Read the sections below the line as plain guidance |
| CDP / `--remote-debugging-port` | `audit.md:69` | Not applicable (no desktop shell) |
| `/impeccable <command>` hand-offs and "Suggested command" lists | most files; `audit.md:112,131` | Name the playbook file instead, e.g. "see `polish.md`" |
| Live-mode parameters, `live.md` | `colorize.md:80–86`, `layout.md:84` | Ignore |
| Links to files not included (`SKILL.md`, `new-work.md`, `live.md`) | `operate.md:3`, `colorize.md:23`, `layout.md:11`, `shape.md:39`, `typeset.md:11` | Ignore; DESIGN.md takes their place |
| `.impeccable/…` directories | `animate.md:88–89` | Never created; use the system temp directory, then `docs/ui-review/` for kept results |
| "written by `impeccable init`" | `critique-rubric.md:480` | Our PRODUCT.md, written by hand |

### Synthetic screenshot procedure

The baseline audit used this procedure ([docs/ui-review/2026-12-05](../../ui-review/2026-12-05/README.md#method)).
1. Rebuild the hand-written v2 set (`docs/spikes/mindmap/v2/build.mjs --out <tmp>`) and convert it to a
   ChatGPT-shaped export in the system temp directory.
2. Migrate a temporary database there (`DATABASE_URL=file:<tmp>/…`, `THREADATLAS_TEST=1`, so the
   isolation guard refuses anything outside the temp directory). Build and start a production
   server on `127.0.0.1` with its own port.
3. Drive it with Playwright Chromium (`--enable-unsafe-swiftshader` for WebGL). Import and index
   through the UI. Block and log every request to another origin, and record console errors.
4. Keep the scripts in a temporary folder inside the project and delete it afterwards. Delete the
   temporary database. Copy only selected screenshots into `docs/ui-review/<date>/`.

## Checksums (SHA-256)

Verify with `shasum -a 256 -c` from `docs/design/impeccable/skill-v4.13.2/`:

```
02bb8c3b4e70190e3986c0404ad2fd8d639b4f534252d82379cc1b502b6d1812  LICENSE
01bf53e5d24d64e19e9e1c33b24c37cef0d314323df7bf678c6ba22d4528a115  NOTICE.md
ea9dfb9576f5f6566d488e3f2b9b3770e974e2b4b05d6e69724898f1e16845dd  reference/adapt.md
30360260d03394b748f05a5bd07e125256f26a5460cbe02ec3b26f915f81c45b  reference/animate.md
72fa29142b39072d94cac58c0d14d35e3a3a8f8f1ab302d75a5452539e1abdd5  reference/audit.md
6c382f8283756e8a693d832b750f7e4cbff1ca5bdcc3825b2b4ef4da9f21876a  reference/clarify.md
d1fbd55074abb2251bdaa03749d34acc42c38e46e47549f18f5848df57d43c42  reference/colorize.md
782736b2fabab3510fa429707a8ac16fed4c240137899883c12f0cf869aa8436  reference/craft-floor.md
ba070404e3f61c62b40c25a5d096b803825408de12a0fbb559b1587c89692866  reference/critique-rubric.md
a5702d46b5a17a38c555044439c2e76585848ee8c5a74b8470fa5de06aaa03f8  reference/distill.md
98244db22d907a134cac0c94ffb829ba480ba61cfac67ae155ac2f46444da7c9  reference/harden.md
1d6d2658482b7e2df0c4d27b1b29c5195f0803b402278b96590598f4d3e57aa7  reference/layout.md
7a52dd7a94ee75f6ae89542c86a1b6e1d306812b16e0d9dbf12d4acad44d148b  reference/mode-operate.md
a569989e6a3d6453b4c45e9474e162a15cc54e11732ac6baa7990a6e7cccc0b5  reference/mode-read.md
9fa9e5cd55b00cc17ddf0d8053b8f238ad833d0d4527933257d9f1622833c8de  reference/onboard.md
a9d2203acd45ca33a13d5c68b02b23ed512425ac15f0e8438318ed124b43729d  reference/operate.md
9f72c0e802821cacbd034398b7456d27ecd8230e3049d48f71b6773ece166ec8  reference/polish.md
51592b206ae91048701d221391a1ecd9011c6a103ecf8f2c29d7c0896198ecf5  reference/quieter.md
a55f016c046cb6a27c55bd7f346375aeb506a755c4fbca19a5f92dbd42309c23  reference/shape.md
9f1ba0efbe234b905f11b30bcd71249b007dd26c4669ce5f1accf91df7d3646b  reference/typeset.md
```

## Updating

Only with the owner's approval. Re-read the new tag's files in full, check them for new
infrastructure references, update the substitute table and checksums, and record the change in
the development log. Do not follow upstream `main`.
