# Baseline UX audit — 2026-12-05

> **Status:** accepted in principle by the owner on 2026-12-05; their decisions are under
> [Owner decisions](#owner-decisions-2026-12-05) and take precedence over the recommendations.
> Synthetic data only. No application code was changed for this audit. The screenshots are kept
> in the private repository for now, so the public copy of this report lists them without images.
> Guidelines referred to: [PRODUCT.md](../../design/PRODUCT.md), [DESIGN.md](../../design/DESIGN.md).
> **Follow-up:** F1, F2 (wording), F5, F6, F9, F16, F17, F18 (wrapping), F20 and F21 were fixed
> on 2026-12-06, and the pre-G2 UX phase was closed; see [Follow-up](#follow-up) and
> [Backlog](#backlog-after-the-pre-g2-phase). The findings below describe the state at the audit.
> Previous review: [2026-11-18](../2026-11-18/).

## Summary

The interface is in good shape on fundamentals. The audit found no requests to other origins, no
application console errors, and no horizontal overflow at any width, including 200% zoom. Focus
is visible on every stop of the keyboard walks, and every drawing has a text equivalent. The
first run is clear, and the copy is already honest about uncertainty ("a rough guide for
exploring, not categories", "a reason to look, not a stated relationship").

The real problems are about **trust and consistency**, not looks:

1. Two places can **mislead** the user about their data or results. While an import is running,
   the import page says it "stopped unexpectedly" (F1). Search by meaning presents its nearest
   neighbours of nonsense as "50 matching conversations" (F2).
2. The **same concept looks or is named differently** across the map, landscape and
   connections views. Themes have colours in one view only (F3). Amber dashes mean two
   different things (F4). There are three names for the page and its views and three for the
   explanation of a link (F5). Related counts disagree (F6), and there are three evidence
   layouts (F7).
3. The **map loses orientation** when a theme opens (F9), and the connections view becomes
   cluttered and hard to read after one expansion (F11).

Most of the remaining findings are small. Recommended order: a **small fixes** slice before G2
(F1, F2 copy, F5 decision, F6, F16–F18, F20, F21), a **map orientation** slice (F9), and the
**shared visual grammar** (F3, F4, F7, F8, F13) built as part of G2, since Rediscover needs the
same evidence component, theme identity and strength wording.

## Method

| | |
| --- | --- |
| Data | The hand-written synthetic v2 set: 453 conversations, 1,867 messages, English, Norwegian and Russian, 15 themes. It was converted to a ChatGPT-shaped export with dates spread over 2024-10 to 2026-11. Imported and indexed through the UI |
| Build | Production build of the working tree at `3030227`, temporary database in the system temp directory (`THREADATLAS_TEST=1`, isolation guard on), local model `multilingual-e5-small`, server on `127.0.0.1` only |
| Browser | Playwright Chromium (`--enable-unsafe-swiftshader` for WebGL). Requests to any other origin were blocked and logged (**none** occurred); console errors were logged (none from the app; only SwiftShader's WebGL performance warnings) |
| Viewports | 1440×900, 1280×800, 768×1024, 390×844, and 640×400 CSS px (≈ 1280×800 at 200% zoom). Light and dark for the main views |
| Checks | Screenshots of each state; keyboard tab walks (focus ring, order, names); automated DOM facts (overflow, headings, landmarks, unnamed controls, target sizes; false positives removed by hand) |
| Lens | Nielsen's usability heuristics (Nielsen, 1994). Audit dimensions, severity reporting and heuristic walkthrough **adapted from Impeccable** by Paul Bakaus, version `skill-v4.13.2` (`reference/audit.md`, `reference/critique-rubric.md`; <https://impeccable.style>, <https://github.com/pbakaus/impeccable>; Apache-2.0, see [licence and attribution](../../design/impeccable/README.md#licence-and-attribution)), without running any Impeccable software. Visualisation and cognitive principles from the literature cited in [DESIGN.md](../../design/DESIGN.md#references). The severity scale, classification, synthetic procedure and findings are ThreadAtlas's own |
| Not covered | Real users; screen readers (only the accessibility tree was checked); Firefox and Safari; archives larger than 453 conversations (performance at scale is measured separately in `docs/evaluation.md`); a code-level review (the `web-interface-review` skill was not run) |

Timings on this set: import 3 s; indexing 24.6 s; search by meaning 0.5–2.7 s (first query
includes model start); exact-word search 0.5 s.

The scripts lived in a temporary folder in the project and were deleted. The temporary
database and export were deleted. The screenshots below are the only artefacts kept.

### Classification

- **Severity.** *High*: misleads the user about their data or results, or blocks a core task.
  *Medium*: slows or confuses a core task, but there is a workaround. *Low*: friction or polish
  with a small effect. *Aesthetic*: preference only, no measurable effect on use.
- **Kind.** *Usability* (genuine problem) or *Aesthetic* (subjective).
- **Effort.** S ≤ ½ day, M ≈ 1–2 days, L ≥ 3 days, including tests.
- **Risk** to existing functionality. *Low*: copy or styling, few tests affected. *Medium*:
  touches layout or interaction in a drawing, or e2e selectors. *High*: data, indexing or
  performance paths.

## Findings at a glance

| # | Area | Finding | Kind | Sev. | Effort | Risk | When |
| --- | --- | --- | --- | --- | --- | --- | --- |
| F1 | Import | "Last import" says the import stopped unexpectedly while it is still running, and never refreshes | Usability | **High** | S | Low | ✅ Fixed (2026-12-06, [follow-up](#follow-up)) |
| F2 | Search | Search by meaning has no strength signal; nonsense returns "50 matching conversations" | Usability | **High** | S (copy) / M (bands) | Low | ✅ Fixed (2026-12-06, [follow-up](#follow-up)): wording; strength: roadmap R4 |
| F3 | Cross-view | A theme has a colour in the landscape only; the map and connections views are uniform | Usability | Medium | M | Medium | In G2 |
| F4 | Cross-view | Amber dashes mean "shares conversations" on the map and "similar in meaning" in connections, and amber is also the warning colour | Usability | Low | S | Low | In G2 |
| F5 | Cross-view | Several names for one thing: Graph / Landscape / Connections / focus; Why related / Why? / Why connected | Usability | Medium | S–M | Medium | ✅ Fixed (2026-12-06, [follow-up](#follow-up)) |
| F6 | Cross-view | Related counts differ without explanation (reader 5, landscape 11, connections 10) | Usability | Medium | S | Low | ✅ Fixed (2026-12-06, [follow-up](#follow-up)) |
| F7 | Evidence | Three different evidence layouts for the same link explanation | Usability | Medium | M | Medium | In G2 |
| F8 | Map | Topic names are example titles, without saying so; long names truncated in nodes; "Sections" unexplained | Usability | Medium | S–M | Low | In G2 |
| F9 | Map | Opening a theme pushes the root off-canvas, under the zoom controls; dashed lines lead off-screen | Usability | Medium | M | Medium | ✅ Fixed (2026-12-06, [follow-up](#follow-up)) |
| F10 | Map, connections | The canvas extends below the fold at 1440×900 | Usability | Low | S | Low | Optional |
| F11 | Connections | After one expansion, the theme hub's many dotted lines clutter the drawing; node text ≈ 9–10 px | Usability | Medium | M | Medium | Optional (before G3) |
| F12 | Landscape | Region labels overlap dots; the theme list is clipped mid-row; one selected neighbour has no label | Usability | Low | M | Medium | Optional |
| F13 | Landscape | Bare scores (0.45), heavier "mutual" lines and "92 +1" counts are explained far away or not at all | Usability | Low | S | Low | In G2 |
| F14 | Map | Topics are listed three times on one screen (outline, drawing, panel) | Aesthetic / load | Low | M | Medium | Optional |
| F15 | Keyboard | The map drawing repeats the outline's tab stops (15 + 15) | Usability | Low | M | Medium | Optional |
| F16 | Responsive | At 390 px the main navigation scrolls sideways; "Import" is cut off and "Settings" hidden, with no cue | Usability | Medium | S | Low | ✅ Fixed (2026-12-06, [follow-up](#follow-up)) |
| F17 | Evidence | Evidence passages show raw Markdown (code fences, `**`) | Usability | Low | S | Low | ✅ Fixed (2026-12-06, [follow-up](#follow-up)) |
| F18 | Dates | Dates wrap in the middle ("2026-↵05-23"); UTC machine format throughout | Usability | Low | S (wrap) / M (local) | Low | ✅ Wrap fixed (2026-12-06); local time in G2 |
| F19 | Reader | The code-block language label is set in the serif at a small size | Aesthetic | Low | S | Low | Optional |
| F20 | Import | "Indexing started." and a faded "Resume indexing" button stay after indexing completes | Usability | Low | S | Low | ✅ Fixed (2026-12-06, [follow-up](#follow-up)) |
| F21 | Map, dark | The selected outline item becomes unreadable while hovered in dark mode | Usability (a11y) | Medium | S | Low | ✅ Fixed (2026-12-06, [follow-up](#follow-up)) |
| F22 | Map, connections | React Flow's attribution is an external link inside the drawing | Low (privacy posture) | Low | S | Low | Optional (owner decision) |

## Findings

### Onboarding and import

**What works.** The home page guides a first run in four steps and switches to an indexed state
with clear next actions (screenshots 01–03). The import page explains where to get the file,
what is stored and what is not. The re-import summary is exact ("453 unchanged"). Settings'
delete-all names what it will delete, requires typing DELETE, and is honest about best-effort
cleanup.

**F1 — "Last import" alarms mid-run and goes stale (High, usability).** During the import, the
*Last import* block showed a warning that the import "has not finished… stopped unexpectedly.
Accounted for 98 of 453; 355 not accounted for". It did not refresh, while the indexing status
below it updated live. The copy also read "finished not finished" in one place. The data was
intact (453 added, in 3 s). A user who reads this will think the import failed and may import
again or delete everything. *Recommendation:* show "Import in progress" with live counts while
the job runs, and the warning only when the job is no longer running. Refresh the block when the
job ends. Fix the copy. *Effort S, risk low* (status display only; the import path is untouched).
Screenshot 04 shows the finished state.

**F20 — Stale indexing controls (Low).** After all 453 were indexed, the "Indexing started."
note stayed, and a faded "Resume indexing" button remained. *Recommendation:* replace with "All
453 conversations are indexed" (already shown) and hide or relabel the button. *S, low.*

### Search

**What works.** One field, a clear exact/meaning switch, a useful empty state (06), and meaning queries that
find conversations in English, Norwegian and Russian (05).

**F2 — Search by meaning never says how strong a match is (High, usability).** A natural query
("I can't stop thinking about work in the evening") returned 14 results, so a cut-off exists.
The best ones were good. But "New chat" ("can i run this automatically every night on windows")
appeared fourth with the same label. A gibberish query (`zzqqxxyy`) passed the cut-off for the
maximum, "50 matching conversations". Every result is labelled the same "Similar meaning",
whatever its score. Without a strength signal, the user cannot tell good matches from noise,
and "matching" claims more than the system knows. This goes against *evidence before interpretation* and *explicit uncertainty*.
*Recommendation (before G2, S):* heading "Closest conversations by meaning"; a note when the best
match is weak, e.g. "Nothing is clearly related; these are only the closest". *(In G2, M):* the
strength words of DESIGN.md §8, calibrated on the synthetic sets. Owner question 3 in PRODUCT.md
decides between hiding weak results and labelling them. *Risk low:* ranking is unchanged.

### Conversation reader

**What works.** The reading column, the serif for assistant replies, boxed user turns with
message numbers, and readable code blocks (07, 09). Related conversations come after the
messages, with honest copy ("Found automatically, so some links may be loose"), and links into
the three exploration views.

**F17 — Raw Markdown in evidence passages (Low).** "Why related" passages show code fences and
Markdown syntax as text (08). They are snippets, so rendering them is not needed. Strip the
syntax to plain text. *S, low* (the safe renderer is not involved).

**F18 — Dates (Low).** Dates in the related list wrap in the middle of the value (09:
"2026-↵05-23 22:17 UTC"). All dates are `YYYY-MM-DD HH:MM UTC`, which is exact but slow to read and
not the user's time zone. *Before G2, S:* `white-space: nowrap` on dates. *In G2, M:* local time
with relative age, which G2's age signal needs anyway (owner question 4).

**F19 — Code language label (Aesthetic).** The small "python" label above code blocks inherits the
serif. It looks unintended next to the mono code. Optional.

### Mind map (primary)

**What works.** A calm, synchronized outline | drawing | panel layout, with the selection in the
URL and Back restoring it (10, 11). The page explains itself in one sentence and says the
grouping is "a rough guide for exploring, not categories". The list view on mobile is a good
default (12).

**F9 — Opening a theme loses orientation (Medium, usability).** When a theme opens, the drawing
re-centres on it: the root ("All themes, 453") slides to the left edge, partly under the zoom
controls. The amber "shares conversations" lines lead off-screen to themes the user can no longer
see (11). This breaks *preserve spatial orientation*: the user loses the path back up and the
targets of the highlighted relation. *Recommendation:* fit the opened theme together with its
parent and its related themes, with a margin that keeps clear of the controls. Alternatively,
list the related themes in the panel as links ("Shares conversations with: …"). *M, risk medium*
(React Flow camera; e2e for the map).

**F8 — Derived names are not marked as derived (Medium).** Topic names are the titles of example
conversations. The drawing shows one ("Как ускорить apply по строкам"), the panel shows two
joined by "/". Neither says these are examples, so they read as names the system understood.
Long theme and topic names are truncated in nodes ("Webhook from Stripe fails signatur…"), and
the full name appears only on hover. "Group by: Sections" uses an internal term.
*Recommendation:* mark example-derived names ("e.g." or an "examples" caption), as DESIGN.md §8
proposes. Explain "Sections" in one line beside the switch. Allow two-line labels in nodes. *S–M,
low.* In G2, because Rediscover will reuse topic names in its explanations.

**F21 — Selected outline item unreadable on hover in dark mode (Medium, accessibility).** In dark
mode, the current theme in the outline showed dark text on a dark grey background while the
pointer rested on it (dark screenshot, not kept). *Likely cause:* in
`src/app/map/atlas-outline.tsx`, the current-item hover class (`dark:hover:bg-neutral-200`)
conflicts with the base item's `dark:hover:bg-neutral-800`, and the generated CSS order lets the
dark background win. Confirm when fixing. *S, low.* Add a contrast check for the current item's
hover state.

**F14 — Topics shown three times (Low, aesthetic / cognitive load).** With a theme open, its
topics appear in the outline, in the drawing and in the panel at once (11). That is a lot of
reading for one level of the hierarchy. The duplication helps keyboard and screen-reader users,
so treat this as optional. One option is to collapse the outline to themes only while the
drawing is visible.

**F10 — Below the fold (Low).** At 1440×900 the map's drawing and the connections canvas extend
past the first screen (10, 17). Size the canvas to the viewport (`min(…, 100dvh − header)`).
Optional.

### Global semantic landscape (complementary)

**What works.** This is the strongest evidence surface in the app (13–16). A clear overview,
theme colours with names, filtering that keeps positions ("positions don't change"), a list view,
and a selection panel with score, provenance ("each lists the other…") and passages from both
sides linked to their messages. The note "closeness on the landscape is approximate" is exactly
the right uncertainty statement. On a phone the panel stacks under the canvas and stays usable
(16).

**F12 — Label collisions and clipping (Low).** Region labels sit on top of dots at the default
zoom ("Programming and software" in 15). The theme list in the panel is cut mid-row with no
scroll cue, although "Show all themes" exists. In one selected neighbourhood, one neighbour had
no label. *Recommendation:* collision-aware labels (hide lower priority), a fade at the list's
cut-off, and labels for all neighbours of the selection. *M, risk medium* (canvas rendering
performance).

**F13 — Encodings explained far away (Low).** The scores (0.45, 0.43…) are bare decimals. Mutual
links are drawn heavier, but the legend doesn't say so. The theme counts "92 +1" are explained
in a small caption below the list. *Recommendation:* the strength words of DESIGN.md §8, a legend
entry for mutual links when they are visible, and a header for the count column. *S, low.* In G2,
together with F2.

### Connections (ego graph)

**What works.** An explanatory introduction with the right caveat, a legend, cross-links to the
conversation, map and landscape, a bounded expansion ("1 of at most 6 expanded") and a full list
with Expand and "Make this the focus" (17, 18).

**F11 — Clutter after one expansion (Medium).** After one expansion, the theme hub at the top
sends a dotted line to every conversation, crossing the similarity lines. The drawing zooms out
until node text is about 9–10 px and scores about 7 px (18), below the 11 px minimum in DESIGN.md
§6. In dark mode the dotted theme lines almost vanish, and the zoom controls stay white. The list
on the right stays readable, so this is a workaround rather than a blocker. *Recommendation:*
draw theme membership as a coloured border or swatch on the node instead of lines (with F3).
Keep the zoom above the label minimum and pan instead. Theme the controls for dark mode.
*M, risk medium.* Optional before G3.

### Evidence panels (cross-view)

**F7 — Three layouts for one explanation (Medium).** The reader uses a "Why related" disclosure
under each link. The landscape uses "Why?" / "Hide why" inside a card with the score on the
right. Connections uses "Why connected", with the score as "Similar in meaning: 0.45" on its own
line. The content is the same: a score, a provenance and two passages. The user has to learn it
three times. *Recommendation:* one evidence component (DESIGN.md §4, §8), used by all three views
and by G2's "why this suggestion". *M, risk medium* (three views, e2e selectors). In G2, which
needs it anyway.

**F6 — Related counts disagree (Medium).** For the same conversation, the reader says "5 related
conversations", the landscape "Similar in meaning (11)" and connections "10 conversations". The
difference is real (own related list vs. lists in both directions vs. the focus plus its
neighbours), but it is never stated, so it looks like an error. *Recommendation:* name both parts
where counts appear ("5 in its related list · 6 more list it"). *S, low.*

### Navigation, terminology, accessibility, responsive

**What works.** Skip link first in every tab order. Landmarks and one H1 per page. Visible 2 px
focus rings on every stop. Named controls (the "unnamed" inputs flagged automatically are
checkboxes and radios inside their labels: false positives). Live regions for status. The theme
switch works. No horizontal page overflow at 390 px or at 200% zoom (at 640 px the landscape stacks its
panel under the canvas).

**F5 — Terminology (Medium).** The navigation says "Graph". The `/graph` page is titled "Graph",
its views are "Landscape" and "List", and its links say "Show in the graph" or "Show in the
landscape". The focus page is titled "Connections" and reached by "Explore connections"; the
docs call it "focus mode" or "ego graph". The link explanation is "Why related", "Why?" or "Why
connected". Inconsistent names make users wonder whether these are different things (Nielsen:
consistency and standards). *Recommendation:* settle the terms in PRODUCT.md *Terminology*
before G2 adds more views. Apply the copy changes in the small-fixes slice. *S–M, risk medium*
(e2e selectors use these names).

**F16 — Mobile navigation (Medium).** At 390 px the six destinations do not fit. The navigation
scrolls sideways with "Import" cut off and "Settings" out of view, with no fade or arrow (03, 09,
12). *Recommendation:* wrap to two rows, or add a visible scroll cue. Keep it a plain list of links
(no hamburger needed for six items). *S, low.*

**F15 — Drawing tab stops repeat the outline (Low).** On the map, keyboard users tab through 15
themes in the outline, then through the same 15 as nodes in the drawing. *Recommendation:* make
the drawing one roving-tabindex group (arrow keys inside), as DESIGN.md §9 proposes. *M, risk
medium.*

**F4 — Amber for relationships (Low).** The map's "shares conversations with the selected theme"
and connections' "similar in meaning" both use amber dashes. Amber is also the warning colour.
*Recommendation:* the visual grammar in DESIGN.md §7, with F3. *S, low.*

**F3 — Theme colour identity (Medium).** In the landscape, each of the eight largest themes has a
colour. On the map every theme node is the same blue, and in connections the nodes are neutral.
A user who learns "orange = Food and cooking" in the landscape cannot use that on the map. This
goes against *consistent semantic colours* and recognition over recall. *Recommendation:* a small
theme swatch or border in all views, with the name always beside it (DESIGN.md §5 Proposal 1).
*M, risk medium:* colour assignment must be the same in every view, at least within one index;
stability across re-indexing is G1g. In G2, because Rediscover's suggestions will show themes.

**F22 — External attribution link (Low, owner decision).** React Flow's "React Flow" attribution
in the drawing corner links to reactflow.dev. It makes no request until clicked, but it is the
only external link inside the app's own views. Hiding it is a `proOptions` setting that React
Flow asks commercial users to pair with a subscription. For a personal, open-source project it
is a judgement call. Optional.

## Recommended plan

**Before G2: small fixes (one slice, about 2–3 days, low risk):** F1, F2 copy, F6, F16, F17, F18
wrap, F20, F21, plus the F5 terminology decision and its copy changes. Optionally run the
`web-interface-review` skill on the touched files.

**Before G2: map orientation (own slice, about 1–2 days, medium risk):** F9.

**In G2 (shared grammar that Rediscover needs):** F7 one evidence component; F2 and F13 strength
words; F3 and F4 theme identity and line grammar; F8 marking derived names; F18 local time and
relative age.

**Optional, later:** F10, F11 (before G3's timeline adds more drawing), F12, F14, F15, F19, F22.

Not recommended: a visual redesign. The calm, neutral, text-first character fits the product
(PRODUCT.md); the gaps are consistency and honesty of encoding, not style.

## Owner decisions (2026-12-05)

These supersede the recommendations above where they differ.

- **Essential fixes before G2 (one slice):** F1, F2 (wording only), F5, F6 (investigate first;
  keep meaningful distinctions rather than making the numbers equal), F16, F21. F17, F18 and F20
  are described in detail before any implementation.
- **F2 and F13:** no arbitrary similarity thresholds, strength bands or confidence percentages. A
  separate relevance evaluation (roadmap R4) covers nonsense queries, weak matches, multilingual
  queries, similarity distributions and progressive disclosure, and may inform G2's candidate
  ranking.
- **F5:** terminology as in PRODUCT.md *Terminology*: Mind map, Graph (navigation) with the views
  Landscape and Connections, Theme, Topic, Related conversations, Why related?, Rediscover,
  Timeline.
- **F3:** one shared theme-colour assignment for all views of the same index, built in G2; no
  persistence across imports yet. Evidence presentation (F7) is also unified in G2.
- **F18:** timestamps stay stored in UTC and are displayed in local time, with relative age where
  useful (particularly in Rediscover) and the exact date and time available.
- **F9:** its own slice after the essential fixes.
- **Deferred:** F11 and the optional aesthetic refinements.

## Follow-up

**2026-12-06: the essential fixes before G2.** Checked on the same synthetic data: unit and
end-to-end tests, and a visual check of each change on a temporary database.

- **F1:** the Last import panel checks whether the import is really running (the import's
  write lock is held by a live process; the operating system releases it when a process ends).
  Running: **Import in progress**, with the conversations recorded so far, and the panel
  refreshes itself every 2 seconds while the page is visible. Stopped (the lock is free but the
  batch is still marked running): it says the import stopped, probably because the app was closed
  or restarted, and that the next import marks it interrupted. If the lock can't be checked, it
  says so. "Finished not finished" is gone.
- **F2 (wording only):** search by meaning's heading is **Closest in meaning: N
  conversations**, each result says **Found by meaning** (or **Matches your words**), and a
  note says the closest are always listed even when none is really about the search. The
  ranking, the cut-off between close results and **Other results**, and the result count are
  unchanged; no thresholds or percentages were added (owner decision 3). How to show a match's
  strength is roadmap R4.
- **F5:** the interface, the guide and the README use the agreed terms: **Mind map**;
  **Graph** in the navigation with the views **Landscape** and **Connections**; **Related
  conversations**; **Why related?**; **Similarity score**. Code identifiers are unchanged.
- **F6:** the three counts measure different things, so they were kept and labelled rather
  than made equal:
  - the conversation page lists the conversation's **own** closest conversations (at most five,
    similarity at least 0.35), and now says so;
  - the landscape counts links in **both directions** and adds a line such as "5 in this
    conversation's related list, 6 more list it among theirs";
  - Connections counts the conversations in its drawing: "6 conversations shown, this one
    included".
- **F16:** at 390 px the main navigation wraps onto two rows; all six destinations are visible
  and nothing scrolls sideways.
- **F21:** the outline's current item and the other items each carry exactly one hover
  background, so in dark mode the current item keeps dark text on a light background while
  hovered; its contrast in both modes, hovered or not, is now tested.

**2026-12-06: the small fixes (F17, F18, F20).**

- **F17:** search result passages and the passages under **Why related?** (conversation page,
  landscape, Connections) go through one display function that removes only unambiguous
  Markdown: code fences (also in the middle of a line, since passages often have their line
  breaks collapsed), `##`–`######` heading marks, `**bold**` and `*emphasis*` asterisks where
  they can't be arithmetic, globs or parameters, and links to web addresses. Code between
  fences, inline `code`, underscores (`snake_case`, `__init__`), single `#`, quotes, lists and
  tables stay as written. Search highlighting is kept: a highlighted word is never changed.
  Stored text, embeddings, ranking, evidence selection and message links are unchanged. On the
  synthetic set, the visual check first found fences left in collapsed passages; the rule was
  extended and tested on those shapes.
- **F18 (wrapping):** a date never breaks across lines (one rule for every `<time>` with a
  machine-readable value). The UTC format is unchanged; local time and relative age come with
  G2. Checked at 390 px on the conversation page, the conversation list, search and import.
- **F20:** an action's notice ("Indexing started.") is cleared when the run ends (errors stay);
  **Start indexing** is hidden when there is nothing to index and comes back on the open page as
  soon as an import adds conversations. When work is waiting but blocked (no model, another
  process indexing), the button stays visible, disabled, with the reason in the status line.
  Retry failed and the recovery after an interruption are unchanged. Not changed: the button
  is disabled while indexing runs, so a keyboard user who pressed it loses focus to the page at
  that moment, as before; the status line announces the progress. Recorded as backlog item A1.

- **F9:** the mind map keeps its shape. Themes no longer re-stack when one opens: each theme
  keeps its place, and the open theme's topics are listed in the outer column beside it.
  The view moves only to show the selected branch. It doesn't move if the branch is already
  visible, and it keeps the user's zoom where the branch fits. Otherwise it zooms out only as far
  as needed, never below the readable minimum (0.8), and pans as little as possible. The centre
  and the related themes are included when that needs no further zoom. A theme too large for the
  minimum is shown from its top with the theme in view. Its other topics are reached by panning
  or by Tab. An overview that a small window shows below the readable minimum is raised to it
  when a theme is selected, and no further. Closing a theme leaves the view where it is. Reduced
  motion makes every move instant. It uses the existing layout and React Flow's viewport calls,
  with no new dependency.
  - **Keyboard (found during the check, fixed in this slice):** a link focused by Tab below or to
    the right of the visible area was not brought into view. The browser scrolls the canvas to
    the focused link before the map's handler runs, so the link looked visible; React Flow then
    undoes that scroll. The map now decides from its layout and the current view, with the same
    smallest-move rule, and leaves the view alone when the focus comes from a click.
  - **Visual check** (453 synthetic conversations in 15 themes, temporary database, 1440 × 900):
    before the fix, opening a theme moved 6–7 of the 15 themes, the centre was never fully in
    view, and the zoom changed from 0.81 to 0.83–1.1. After it, no theme moved in any step
    (opening from the outline, closing and reopening from the canvas, switching from the canvas,
    the outline and the keyboard). The centre and the whole branch were in view each time, and
    the zoom stayed at 0.81. The view did not move when the branch was already visible (4 of 6
    steps). Reduced motion gave one change of view and no animation. In a 1440 × 600 window,
    the largest theme (13 rows) opened at zoom 0.8 from its top. Its last row was reached by Tab
    and by two short drags. At 390 px, the map view showed the selected theme at zoom 0.8 with
    no sideways scrolling. No external requests and no console errors.

## Backlog after the pre-G2 phase

The pre-G2 UX phase closed on 2026-12-06. No further UX work is planned in it; what remains is
kept here, each item with where it is expected to be taken up.

| # | Item | Where |
| --- | --- | --- |
| F2 | How to show the strength of a search-by-meaning match (no thresholds or percentages before it) | Roadmap R4 |
| F3 | One theme-colour assignment shared by every view of the same index | G2 |
| F4 | Amber dashes mean two things, and amber is also the warning colour | G2 (with F3) |
| F7 | One evidence presentation for "Why related?" | G2 |
| F8 | Topic names are example titles without saying so; truncated node labels; "Sections" unexplained | G2 |
| F13 | Bare scores, "mutual" lines and "+1" counts explained far away or not at all | G2 |
| F18 | Local date and time, with relative age where it helps (dates no longer wrap) | G2 |
| F10 | The canvas extends below the fold at 1440 × 900 | Optional |
| F11 | Connections: the theme hub's dotted lines clutter the drawing after an expansion; small node text | Optional (before G3) |
| F12 | Landscape: region labels overlap dots; the theme list clipped mid-row; an unlabelled neighbour | Optional |
| F14 | Topics listed three times on one screen | Optional |
| F15 | The map drawing repeats the outline's tab stops | Optional (roving tabindex, DESIGN.md §9) |
| F19 | The code-block language label is set in the serif | Optional |
| F22 | React Flow's attribution is an external link inside the drawing | Owner decision |
| A1 | Accessibility: **Start indexing** is disabled while a run starts, so a keyboard user who pressed it loses focus to the page (found while fixing F20; not a regression) | Accessibility backlog |
| B1 | **Defect, phones and 200% zoom:** after **Mind map** is chosen on a mind map page that opened in the list view, the drawing stays empty. React Flow keeps the nodes hidden because they were measured while the canvas was hidden. Opening the map view directly (`?view=map`) works. Found during the F9 check; present before F9 (checked on the previous commit). The phone e2e test missed it because it checked position, not visibility | ✅ Fixed (2026-12-06): React Flow is mounted only while its canvas has a size, and the selected theme is brought fully into view on a narrow canvas; a regression test checks that the drawing is actually visible. Checked on 453 synthetic conversations: all 29 nodes drawn after each of three switches, at 390 px and 640 × 400 |
| A2 | Map: the related-themes legend strip above the canvas appears with a selection, so the canvas starts about 25 px lower; the nodes keep their places in it (found while fixing F9) | Optional |

## Screenshots (synthetic data)

| # | File | Shows |
| --- | --- | --- |
| 01 | `01-home-empty-desktop.jpg` | First run, empty database |
| 02 | `02-home-indexed-desktop.jpg` | Home after import and indexing |
| 03 | `03-home-indexed-mobile.jpg` | Same at 390 px (navigation cut off, F16) |
| 04 | `04-import-indexed-desktop.jpg` | Import page after indexing (F20) |
| 05 | `05-search-meaning-results-desktop-light.jpg` | Search by meaning results (F2) |
| 06 | `06-search-no-results-desktop-light.jpg` | Exact search, no results |
| 07 | `07-reader-desktop-light.jpg` | Conversation reader |
| 08 | `08-reader-related-why-desktop-light.jpg` | "Why related" evidence (F7, F17) |
| 09 | `09-reader-mobile-light.jpg` | Reader at 390 px (F18 date wrap) |
| 10 | `10-map-desktop-light.jpg` | Map overview |
| 11 | `11-map-theme-desktop-light.jpg` | Map with a theme open (F8, F9, F14) |
| 12 | `12-map-mobile-light.jpg` | Map list at 390 px |
| 13 | `13-graph-desktop-light.jpg` | Landscape overview |
| 14 | `14-landscape-evidence-desktop-light.jpg` | Landscape selection with evidence (F7, F13) |
| 15 | `15-landscape-filtered-desktop-light.jpg` | One theme filtered (F12) |
| 16 | `16-landscape-selected-mobile-light.jpg` | Landscape selection at 390 px |
| 17 | `17-ego-desktop-light.jpg` | Connections view |
| 18 | `18-ego-expanded-desktop-light.jpg` | Connections after one expansion (F11) |

The image files are in the private repository only (`screenshots/`), for now. All content in
the screenshots is from the hand-written synthetic set. Conversation IDs are
`synthetic-…`.
