# Changelog

Notable changes to ThreadAtlas. Releases are source code only: there are no installers,
packages or hosted versions.

## Versioning

ThreadAtlas follows [Semantic Versioning](https://semver.org/) in its pre-1.0 form:
**0.MINOR.PATCH**.

- **MINOR** (0.2.0, 0.3.0, …): a release with new features. Before 1.0, a minor release may
  also change behaviour, and the release notes then say so.
- **PATCH** (0.2.1, …): fixes only, with no new features and no changes to how data is stored.
- **Database:** each release upgrades an existing local database with `npm run db:deploy`,
  using Prisma migrations that keep data. If a release ever needs a re-import or a new index,
  its notes say so first.
- **Tags** are `v` plus the version (`v0.2.0`). They are set on the public repository's commit
  for that release, and the GitHub release is created from that tag.
- The version in `package.json` matches the latest release. The private development history is
  not part of the public repository; each public update is one consolidated commit.

## [0.2.0] — Public Preview (2026-12-06)

The first tagged release. It contains everything since 0.1.0: the section-based mind map, the
semantic graph and the pre-G2 UX work.

### Added

- **Mind map by sections:** the mind map groups the topical sections of conversations by
  default (adaptive themes, secondary "also touching on" associations, improved theme names).
  Grouping whole conversations is one switch away. The atlas is prepared in a worker thread
  (ADR 0003).
- **Graph:** a global semantic landscape of every indexed conversation (UMAP layout in a worker
  thread, drawn with Sigma.js and Graphology). It has theme colours and a theme filter, title
  search, and measured links with score, provenance and evidence passages. A text list is its
  accessible equivalent. **Connections** shows one conversation and what it links to (ADR 0004).
- **Design documents:** a product brief and design guidelines (`docs/design/`), and a baseline
  UX audit on synthetic data (`docs/ui-review/2026-12-05/`).
- **Research and evaluation:** numbers-only diagnostics (`npm run diagnose*`), the D0–D5
  research spikes with synthetic data sets and negative findings, and an evaluation organised
  by kind of evidence (`docs/evaluation.md`).

### Changed

- **One set of terms:** Mind map, Graph (Landscape and Connections), Theme and Topic, Related
  conversations, Why related?
- **Search by meaning** says "closest in meaning" rather than "matching", because it always
  returns the nearest conversations, even for a nonsense query.
- **Mind map orientation:** opening, closing or switching a theme no longer moves the other
  themes. The view moves only as far as needed to show the selection, never below a readable
  zoom.
- **Passages** in search results and under *Why related?* are shown as plain text: unambiguous
  Markdown syntax is left out, while code, identifiers and maths stay as written.
- **Related counts** say what each one counts (this conversation's list, other conversations'
  lists, conversations shown).
- **Indexing controls:** finished notices are cleared, and **Start indexing** is hidden when
  there is nothing to index.
- Related conversations are computed off the server's main thread.

### Fixed

- **Last import status:** the panel no longer reports a running import as stopped, and it
  refreshes itself.
- **Narrow screens:** at 390 px the main navigation wraps instead of hiding entries, and dates
  never break across lines.
- **Dark mode:** the mind map outline's current item stays readable while hovered.
- **Small screens and 200% zoom:** the Map tab scrolls the map into view, and the drawing is
  shown after switching from the list (it stayed empty).
- **Keyboard on the mind map:** a link reached by Tab outside the visible area is brought into
  view.
- **Code scanning:** the theme script uses a literal storage key, and end-to-end tests compare
  URLs exactly (CodeQL).

### Known issues and limitations

- **Accessibility:** pressing **Start indexing** from the keyboard moves focus back to the page
  (the status line still announces the progress). Not tested with a real screen reader, Safari
  or Firefox.
- **Search by meaning** always returns the closest conversations, with no indication of how
  strong a match is.
- **Dates** are shown in UTC; local time is planned.
- **Groupings and the landscape** were tuned on synthetic data: some themes mix unrelated
  conversations, and the landscape is approximate and changes when the index changes.
- **Branches:** other branches of a conversation are marked but can't be opened.
- The remaining UX audit findings are kept as a backlog in `docs/ui-review/2026-12-05/`, and
  the full list of limitations is in [docs/limitations.md](docs/limitations.md). The database
  schema is unchanged since 0.1.0.

### Dependencies

umap-js 1.4.0, sigma 3.0.3 and graphology 0.26.0 were added (MIT, no install scripts).
cross-spawn was updated from 7.0.6 to 7.1.2 (GHSA-ghv9-86vm-4v8m).

## [0.1.0] (2026-11-19)

The first public version, published as the commit "ThreadAtlas 0.1.0" and not tagged at the
time. It contains:

- import of the official ChatGPT export;
- reading conversations, with safe Markdown;
- keyword search (SQLite FTS5);
- local search by meaning with `multilingual-e5-small`;
- related conversations, each with evidence;
- a mind map of themes and topics;
- delete-all.

[0.2.0]: https://github.com/Lika846/threadatlas/releases/tag/v0.2.0
[0.1.0]: https://github.com/Lika846/threadatlas/commit/bf4ebc00be5803c39b42c212787443e3d757aba1
