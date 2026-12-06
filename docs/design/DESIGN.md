# ThreadAtlas — design guidelines

> **Status:** accepted in principle by the owner on 2026-12-05. §2 records the interface **as
> built**. The other sections are guidelines. Lines marked **Decision** record the owner's
> decisions of 2026-12-05; lines marked **Proposal** are not decided and need approval before
> any code changes. Companion: [PRODUCT.md](PRODUCT.md). Where each rule comes from:
> [§16](#16-sources-and-provenance) and [References](#references).
> **Updated 2026-12-06:** the pre-G2 UX phase is closed. Rules it implemented are marked
> *(as built)*; what remains is in the audit's
> [backlog](../ui-review/2026-12-05/README.md#backlog-after-the-pre-g2-phase).

Contents: 1 Character · 2 Foundations as built · 3 Layout and hierarchy · 4 Components ·
5 Semantic colour · 6 Visualisation and cognitive principles · 7 Visual grammar of the
exploration views · 8 Evidence and uncertainty · 9 Interaction and orientation · 10 Using
Impeccable's guidance · 11 Accessibility · 12 Responsive · 13 Motion · 14 Content style ·
15 Open proposals · 16 Sources and provenance · References

## 1. Character

**Intellectual, calm, precise, exploratory.** ThreadAtlas should feel like a well-made reference
tool, such as a good atlas, a library catalogue or a scientific figure. It should not feel like a
marketing site or a metrics dashboard.

- **Calm:** neutral surfaces, generous but not wasteful space, few simultaneous accents. Nothing
  pulses, glows or bounces.
- **Precise:** exact counts, aligned numbers, consistent terms, one meaning per visual encoding.
- **Exploratory:** every name, dot and line leads somewhere. The next step is always visible
  (outline → topic → conversation → message), and the way back is always available.
- **Restraint is the identity.** The product's character comes from typography, consistent
  semantic colour and the quality of its visualisations, not from decoration or brand flourishes.

## 2. Foundations as built (2026-12-05)

Recorded from `src/app/layout.tsx`, `src/app/globals.css`, `src/components/styles.ts`,
`src/lib/semantic/graph/landscape.ts`, `src/app/map/topic-map.tsx` and
`src/app/graph/graph-drawing.tsx`.

| Foundation | As built |
| --- | --- |
| **Type families** | System sans (Tailwind default) for the interface; system **serif** for assistant replies (`message-view.tsx`, a reading decision of 2026-11-19); system mono for code. No web fonts |
| **Type sizes** | Page titles `text-3xl` semibold, tight tracking; section headings `text-xl`/`text-lg`; body `text-base`; most secondary UI `text-sm`; captions `text-xs`; assistant replies `1.0625rem`, relaxed leading |
| **Neutral palette** | Tailwind neutral. Text neutral-900 / neutral-100 (dark); muted neutral-600 / neutral-400; borders neutral-200–300 / neutral-700–800 |
| **Action colour** | Blue: links and primary buttons blue-700 / blue-400; focus ring blue-600 / blue-400 (2 px, offset 2, `focus-visible` only) |
| **Status colours** | Notes (`NOTE`): info neutral, success green, warning amber, error red; destructive button red-700 |
| **Theme palette (landscape)** | 8 categorical hues in a fixed order, checked for colour-vision deficiency on adjacent pairs, separate light/dark steps (`THEME_PALETTE`); themes beyond the 8 largest are "other themes" grey `#8a8a8a`. Assigned by theme size rank |
| **Relationship lines** | Mind map: tree edges grey; "shares conversations with the selected theme" **amber `#d97706`, dashed 6 4**. Connections: related conversations **amber `#d97706`, dashed 6 4** (width 1.5, or 3 across themes); "mainly about the theme" grey dotted 2 4; "touches on the theme" grey dotted 1 5. Landscape: links grey solid, darker for the selected conversation |
| **Shape** | `rounded-md` for buttons, inputs, notes; `rounded-lg`/`rounded-full` for map pills and badges |
| **Layout widths** | Reading pages `max-w-4xl`; wide pages (mind map, landscape) up to `96rem` via `data-layout="wide"` |
| **Themes** | Light, dark and system, set before paint by the theme script; native controls follow `color-scheme` |
| **Measured contrast** | Colour pairs tested in `src/components/styles.test.ts` |
| **Dates** | Stored in UTC; displayed today as `YYYY-MM-DD HH:MM UTC` (see §14 for the decided change) |

## 3. Layout and hierarchy

- **Page header pattern:** H1, then one sentence saying what the page is for (and what it is
  not, where that prevents a misreading), then the page's controls. The mind map and the
  connections view follow this; the landscape puts its controls on the H1's line.
  **Proposal:** give every exploration page the same header pattern.
- **Exploration layout:** *outline | canvas | panel* on wide screens (mind map), *canvas | panel*
  (landscape), *canvas | list* (connections). Keep the panel on the right in every view. It
  holds the current selection first, then context, then help.
- **Reading layout:** messages in a reading column (about 65–75 characters); related
  conversations beside it on wide screens and after it on small ones. The conversation always
  comes first.
- **First screen:** each exploration view should show its whole canvas and controls within
  1440×900 without scrolling the page (audit F10).
- **One primary action per section** (`BUTTON_PRIMARY`); everything else secondary or a link.

## 4. Components (inventory and rules)

| Component | Rule |
| --- | --- |
| Primary / secondary / danger button (`styles.ts`) | One primary per section; danger only for delete-all |
| Inline link (`LINK`) | Underlined. **Proposal:** long lists of links in panels may drop the underline when the row is clearly a list item, with a visible hover and focus state |
| Segmented switch (Group by, view switches) | Current state filled dark; at most 3 options; label the group |
| Note (`NOTE`) | Info, success, warning, error only; amber only for warnings (see §5) |
| Disclosure (**"Why related?"**) | Native `<details>`/`summary`, or a button with `aria-expanded`; the same label everywhere (Decision); one layout everywhere (§8, in G2) |
| Evidence block | Two passages, each captioned with its conversation and a link to the message; plain text (audit F17, details pending) |
| Count | Tabular numbers; a count always says what it counts the first time it appears |
| Legend | Next to the drawing it explains, only the encodings visible in the current state |
| Text equivalent of a drawing | Same items, same order, same selection; reachable in one step from the drawing |

## 5. Semantic colour

Colour is reserved for meaning. Each hue family has **one job**:

| Role | Colour | Used for | Never used for |
| --- | --- | --- | --- |
| Interaction and selection | Blue | Links, primary action, focus ring, the selected node or item | Categories |
| Theme identity | The 8-hue theme palette + "other" grey | Which theme a conversation, topic or node belongs to | Status, emphasis, interaction |
| Warning | Amber | Warning notes | Relationship lines (today it marks two different relationships, see below) |
| Error / destructive | Red | Errors, delete-all | Theme identity (*the palette's 8th hue is red: Proposal 3*) |
| Success / done | Green | Success notes, completed first-run steps | Theme identity (*the palette's 6th hue is green*) |
| Context | Neutral greys | Text hierarchy, borders, unselected or filtered-out marks, structural lines | — |

1. **Decision (G2): one colour per theme in every view of the same index.** The mind map,
   landscape, connections and Rediscover take a theme's colour from **one shared assignment
   mechanism**, so a theme looks the same everywhere for a given index. Colour appears as a small
   swatch or border, never as a large fill, and the theme's name is always beside it, so colour
   is never the only carrier. **Not yet:** persistent colours or layouts across imports (G1g,
   deferred). After a re-index, colours may change; that is acceptable for now.
2. **Proposal (with 1): stop using amber for relationships.** The mind map's "shares
   conversations with the selected theme" and the connections view's related-conversation lines
   both use amber `#d97706`, dashed `6 4`. That is one encoding with two meanings, and it is also
   the warning colour. Use the grammar in §7 instead.
3. **Proposal: check the theme palette against status colours.** The palette's red (`#ec4647`)
   and green (`#008a17`) can read as error and success. Consider swapping them for hues outside
   the status families, re-running the colour-vision-deficiency check.

## 6. Visualisation and cognitive principles

Impeccable's playbooks cover general interface quality, not knowledge visualisation. These
established principles apply to the mind map, the landscape, the connections view and anything
G2 or G3 adds. Each comes with its source (full references at the end) and what it means here.

| Principle (source) | Rule for ThreadAtlas |
| --- | --- |
| **Visual information-seeking mantra:** overview first, zoom and filter, then details on demand (Shneiderman, 1996) | Every exploration view opens on an overview of the whole archive or of the focus; filtering never re-lays-out; details appear in the panel, not in the canvas |
| **Expressiveness and effectiveness** (Mackinlay, 1986; Munzner, 2014) | Encode only what the data supports. Use position for what positions mean (landscape: approximate similarity; mind map: hierarchy only). Use hue for categories (themes), luminance or width for magnitude (score), never hue for magnitude |
| **Ranking of visual channels** (Bertin, 1967/1983; Cleveland & McGill, 1984) | Position and length are read most accurately, then angle, area, luminance and hue. Where a score matters, show it as a value, not only as line thickness |
| **Pre-attentive processing and attention** (Treisman & Gelade, 1980; Healey & Enns, 2012) | Exactly one thing pops out at a time: the selection. Everything else recedes (grey, lower contrast). Never two competing accents |
| **Gestalt grouping:** proximity, similarity, connection, enclosure (Wertheimer, 1923; Ware, 2012) | Mind map: hierarchy by connection lines and indentation. Landscape: proximity reads as similarity, so say that it is approximate (already done). Avoid enclosures (hulls) unless they are computed and honest |
| **Preserving the mental map** (Misue et al., 1995; Archambault & Purchase, 2013) | Selection, filtering, expansion and theme switching keep existing items where they are, or move them gently and say so. Archambault and Purchase found the benefit depends on the task, so treat this as a strong default, not a law |
| **Focus + context** (Furnas, 1986; Card, Mackinlay & Shneiderman, 1999) | The selected item and its neighbours are emphasised; the rest stays visible but faint, never removed without notice |
| **Coordinated and multiple views** (Roberts, 2007) | One selection, shared across outline, canvas, panel and list; "Show on the mind map / in the landscape / Connections" carry the selection into the other view |
| **Information scent** (Pirolli & Card, 1999) | Every node, link and suggestion says what lies behind it: title, theme, size, and *why* (provenance, passage). No unlabelled items in a selected neighbourhood |
| **Legibility of labels** (Ware, 2012) | Labels ≥ 11 px at the default view; fit-to-view must not shrink labels below that, so show fewer labels and point to the list instead. Labels never sit on top of marks they don't belong to |
| **Data–ink and chartjunk** (Tufte, 1983) | No decorative backgrounds, 3D, gradients or shadows on data marks. Grid dots on canvases only if they help orientation |
| **Limits of working memory** (Miller, 1956; Cowan, 2001) | Show a handful of groups at once before chunking (the mind map's 12 visible topics plus "N more" is at the upper end); at most about 8 categorical hues in one legend |
| **Cost of choices and targets** (Hick, 1952; Hyman, 1953; Fitts, 1954; WCAG 2.2 SC 2.5.8) | Few, clearly different options per decision; targets at least 24×24 CSS px (larger on touch) |
| **Recognition rather than recall** (Nielsen, 1994) | Names, colours and breadcrumbs keep context visible; the user never has to remember which theme a colour meant |
| **Cognitive load** (Sweller, 1988) | Remove extraneous load: one term per concept (PRODUCT.md *Terminology*), one evidence layout, no duplicate lists in one view |
| **Communicating uncertainty** (Hullman, 2020) | Authors tend to omit uncertainty although they value it. ThreadAtlas states it where the derived thing appears (§8), in words rather than invented precision |

## 7. Visual grammar of the exploration views

One vocabulary across the mind map, landscape, connections and future views. This is the
**target**; differences from today are in *italics*. The theme-colour rows are decided for G2
(§5); the line rows are proposals.

| Entity or relation | Encoding (target) | Today |
| --- | --- | --- |
| Conversation | Dot (landscape) or labelled box (mind map, connections); size only if it encodes something stated in the legend | *Landscape dot; mind map list item; connections white box* |
| Theme | Name + theme-colour swatch; in drawings a labelled node with a theme-colour border | *Colour only in the landscape* |
| Topic | Name; marked as **example titles** when the name is derived from them (§8) | *Title-derived names unmarked* |
| Selection | Blue ring or fill + raised contrast; everything else faded | Mostly as target |
| Hierarchy (theme → topic) | Thin grey solid lines | As target |
| Related conversations (measured) | Neutral dark line, **solid**; the score in the panel and on hover | *Landscape grey solid; connections amber dashed* |
| Mutual relation ("each lists the other") | Same line, slightly heavier, and stated in the legend when visible | *Heavier in the landscape, not in its legend* |
| Theme membership (main / touches on) | Grey dotted, two densities, or the theme-colour border on the node | As target (connections only) |
| Theme overlap (mind map: shares conversations) | Theme-colour dashed line or a count "shares N conversations", never amber | *Amber dashed* |
| Typed, evidence-backed relation (R3, future) | Solid line + quote marker | Not built |

## 8. Evidence and uncertainty

Patterns for "evidence before interpretation" and "explicit communication of uncertainty":

- **Every derived claim has a visible basis.** A relationship shows its provenance and, on
  request, a passage from each side with a link to the message. A theme membership shows the
  share of text ("100% of its text"). A Rediscover suggestion (G2) shows the signal that produced
  it.
- **One evidence component everywhere (G2).** Label **"Why related?"** (Decision). The same layout
  everywhere: score and provenance first, then the two passages in the same order (*this
  conversation*, then *the related one*), each captioned with its title and message number and
  linked to the message. The reader, the landscape, the connections view and Rediscover use the
  same component.
- **Scores say what they are, not what they promise.** A similarity score is a measured
  closeness of meaning: higher is closer, and it is useful for ordering within one list. It is
  not a probability, a confidence or a percentage, and the interface never presents it as one.
  **Decision:** no arbitrary similarity thresholds or confidence percentages. Any future way of
  describing strength must come from the relevance evaluation (roadmap R4), not from guessed
  cut-offs.
- **Search by meaning describes its results honestly.** It ranks by closeness and can always
  return the closest conversations, even for a nonsense query. **Decision:** the result wording
  says "closest in meaning", never "matching", and explains that the closest may still be
  unrelated. R4 studies nonsense queries, weak matches, multilingual queries, similarity
  distributions and progressive disclosure before anything else changes.
- **Derived names say they are derived.** Topic names built from example titles read as examples
  (proposal: "e.g. …"). Mixed or residual themes keep their existing "Mixed:" and "Other" wording.
- **Approximate positions stay labelled as approximate** (the landscape's existing note).
- **Counts say what they count.** Where views count related conversations differently (for
  example the conversation's own related list versus the relationships found in both directions),
  each count is labelled with its meaning, and the distinction is kept rather than hidden
  (audit F6).
- **Never causal.** The wording "a reason to look, not a stated relationship" stays.

## 9. Interaction and orientation

- **One selection model:** select → panel shows it → URL records it → Back restores it. Clear
  with Escape or the panel's close button.
- **Cross-view links keep context:** "Show on the mind map", "Show in the landscape" and
  "Connections" open the other view with the same conversation selected and in view.
- **Zoom:** +, −, fit, keyboard (arrows pan, +/− zoom) and pointer; fit leaves margins so nothing
  sits under the controls.
- **Mind map orientation** *(as built, audit F9)*: opening, closing or switching a theme moves no
  theme; its topics appear in the outer column beside it. The view moves only to show the
  selected branch: not at all when it is already visible, keeping the user's zoom where the
  branch fits, zooming out only as far as needed and never below the readable minimum (0.8).
  Also showing the centre and the related themes when that needs no further zoom. A branch too
  large for the minimum is shown from its top, with the theme in view, and the rest is reached by
  panning or by Tab (a node focused from the keyboard is brought into view by the same rule). An
  overview below the minimum (a large map in a small window) is raised to the minimum when a
  theme is selected. Closing a theme leaves the view where it is.
- **Expansion (connections):** expanding keeps existing nodes in place, centres the expanded
  node's neighbourhood, and never zooms out so far that labels fall below the minimum size. Past
  that point it points to the list. (Deferred, audit F11.)
- **Keyboard:** the text equivalent is the keyboard path through a drawing. A drawing should not
  repeat the outline's tab stops. **Proposal:** make drawing nodes a single roving-tabindex group
  (audit F15).

## 10. Using Impeccable's guidance

Impeccable (Paul Bakaus, version `skill-v4.13.2`, Apache-2.0) is used as **reference text
only**; see [impeccable/README.md](impeccable/README.md) for provenance, licence and the rules of
use. How its guidance is read here:

| Impeccable guidance (file in `skill-v4.13.2/reference/`) | ThreadAtlas reading |
| --- | --- |
| Surface modes (`operate.md`, `mode-operate.md`, `mode-read.md`) | **Adapted.** Mind map, landscape, connections, search, import and settings are *Operate*; the reader and search snippets are *Read* |
| "One family is often right" (`operate.md`) | **Adapted.** System sans for the interface; the serif for assistant replies stays as a deliberate reading choice (owner decision 2026-11-19) |
| Fixed rem type scale with a small ratio (`operate.md`) | **Adopted** for new work; the current Tailwind steps already approximate it |
| Quality-floor checks: contrast, focus, spacing, overflow (`craft-floor.md`) | **Adopted.** Our contrast tests and focus rings already cover the mechanical part |
| The craft floor's list of refused patterns | **Read critically**, as defaults, not dogma. Most don't arise in a tool like ours |
| "Commit to a visual world" (`craft-floor.md`) | **Not adopted** for refinement work. ThreadAtlas's identity is restraint plus consistent semantic colour |
| Strategic colour (`colorize.md`) | **Adapted:** only within §5's roles; no decorative colour |
| Edge states, first run, copy (`harden.md`, `onboard.md`, `clarify.md`) | **Adopted:** empty, loading, partial-index, failure and first-run states; error copy |
| Audit dimensions and severity format (`audit.md`) | **Adapted** for reviews (see `docs/ui-review/2026-12-05/`); its command and storage steps are not used |
| Heuristic critique and personas (`critique-rubric.md`) | **Adapted:** Nielsen's heuristics (Nielsen, 1994); personas from PRODUCT.md |
| Restraint in motion, reduced motion (`animate.md`) | **Adopted** |
| Anything that runs the engine, hooks, Live Mode, fonts or image generation | **Never used.** See the substitute table in impeccable/README.md |

## 11. Accessibility

- Visible focus on every interactive element (in place); skip link; landmarks; one H1 per page.
- Every drawing has a text equivalent with the same items, order and selection (in place).
- Colour is never the only carrier (theme name beside every swatch; line style plus colour).
- Text at least 11 px on canvases at the default view; body 16 px; contrast measured, in every
  state a user can see (including hover and the selected item, audit F21).
- Live regions for asynchronous status: import, indexing, search results, landscape announcements
  (in place).
- Reduced motion: no animated camera moves; transitions become instant.
- A control that disappears or becomes disabled while it has focus hands focus to something
  meaningful (backlog A1: **Start indexing**, disabled while a run starts, still drops focus to
  the page).
- **Proposal:** name WCAG 2.2 AA as the explicit target (PRODUCT.md).

## 12. Responsive

- **Phone (≤ 640 px):** lists first (mind map list, landscape panel under the canvas, connections
  list), drawings on request. Reading pages put content before related material.
- **200% zoom (640 CSS px):** same as phone; no horizontal page scroll (verified 2026-12-05).
- **Navigation:** on phones, all destinations are visible without sideways scrolling: the menu
  wraps onto a second row *(as built, audit F16)*.

## 13. Motion

Motion explains change (a camera move to the selection, an expansion), lasts at most about
200–300 ms, uses standard easing, and is off under `prefers-reduced-motion`. No idle motion,
no pulsing or bouncing.

## 14. Content style

- British English; sentence case for headings and buttons.
- **Dates (Decision):** stored in UTC, displayed in the user's local date and time. Relative age
  ("2 years ago") where it helps, particularly in Rediscover, with the exact date and time always
  available (for example in the element's `title` and a `<time datetime>`). Never break a date
  across lines *(as built, audit F18; dates are still shown in UTC)*. Local time and relative
  age come with G2.
- **Passages** *(as built, audit F17)*: excerpts (search results, "Why related?") are plain text:
  unambiguous Markdown syntax is left out, code, identifiers and maths stay as written.
- Counts with thousands separators; similarity scores with two decimals and a statement of what
  they are (§8); never percentages.
- Say what happened, why, and what to do next. No blame, no jargon (*embedding*, *cosine*,
  *UMAP* only in "About" text).

## 15. Open proposals

WCAG 2.2 AA as the named target (PRODUCT.md); the page header pattern (§3); link underlines in
panel lists (§4); amber out of relationship lines (§5.2, §7); the palette's red and green hues
(§5.3); marking derived topic names (§8, audit F8); roving tabindex in drawings (§9).

## 16. Sources and provenance

| Section | Origin |
| --- | --- |
| 1 Character, 3 Layout, 4 Components, 5 Semantic colour, 7 Visual grammar, 9 Interaction, 12 Responsive, 14 Content style | **Original to ThreadAtlas.** They build on the owner's principles and decisions and on the existing code; they apply, but do not copy, the literature in §6 |
| 2 Foundations | **Record of the existing code** |
| 6 Visualisation and cognitive principles | **Established literature**, cited per row; the rules in the right-hand column are ThreadAtlas's own application |
| 8 Evidence and uncertainty | **Original**, informed by Hullman (2020) and the owner's decisions |
| 10 Using Impeccable's guidance, and the quality-floor items in 11 and 13 | **Adopted or adapted from Impeccable** `skill-v4.13.2` as marked in §10; paraphrased and condensed, no text copied beyond the short quoted phrases |
| 11 Accessibility | Original rules, aligned with WCAG 2.2 (W3C, 2023) |

ThreadAtlas is not affiliated with or endorsed by Impeccable, its author or any author cited
below, and does not run any Impeccable software.

## References

**Design guidance**

- Bakaus, P. (2025–2026). *Impeccable* (version `skill-v4.13.2`, commit
  `179c3919db60d1b097268e241c96cd198698a929`) [Design guidance for AI coding agents]. Apache
  License 2.0. <https://impeccable.style>, <https://github.com/pbakaus/impeccable>
- W3C (2023). *Web Content Accessibility Guidelines (WCAG) 2.2*. W3C Recommendation, 5 October
  2023. <https://www.w3.org/TR/WCAG22/>
- Nielsen, J. (1994). Enhancing the explanatory power of usability heuristics. In *Proceedings
  of the SIGCHI Conference on Human Factors in Computing Systems (CHI '94)*, 152–158. ACM.
  <https://doi.org/10.1145/191666.191729>

**Information visualisation**

- Archambault, D., & Purchase, H. C. (2013). The "map" in the mental map: Experimental results
  in dynamic graph drawing. *International Journal of Human-Computer Studies*, 71(11), 1044–1055.
  <https://doi.org/10.1016/j.ijhcs.2013.08.004>
- Bertin, J. (1967). *Sémiologie graphique*. Mouton / Gauthier-Villars. English translation:
  *Semiology of Graphics* (W. J. Berg, Trans.), University of Wisconsin Press, 1983.
- Card, S. K., Mackinlay, J. D., & Shneiderman, B. (Eds.). (1999). *Readings in Information
  Visualization: Using Vision to Think*. Morgan Kaufmann.
- Cleveland, W. S., & McGill, R. (1984). Graphical perception: Theory, experimentation, and
  application to the development of graphical methods. *Journal of the American Statistical
  Association*, 79(387), 531–554. <https://doi.org/10.1080/01621459.1984.10478080>
- Furnas, G. W. (1986). Generalized fisheye views. In *Proceedings of the SIGCHI Conference on
  Human Factors in Computing Systems (CHI '86)*, 16–23. ACM.
- Healey, C. G., & Enns, J. T. (2012). Attention and visual memory in visualization and computer
  graphics. *IEEE Transactions on Visualization and Computer Graphics*, 18(7), 1170–1188.
  <https://doi.org/10.1109/TVCG.2011.127>
- Hullman, J. (2020). Why authors don't visualize uncertainty. *IEEE Transactions on
  Visualization and Computer Graphics*, 26(1), 130–139. <https://doi.org/10.1109/TVCG.2019.2934287>
- Mackinlay, J. (1986). Automating the design of graphical presentations of relational
  information. *ACM Transactions on Graphics*, 5(2), 110–141. <https://doi.org/10.1145/22949.22950>
- Misue, K., Eades, P., Lai, W., & Sugiyama, K. (1995). Layout adjustment and the mental map.
  *Journal of Visual Languages & Computing*, 6(2), 183–210. <https://doi.org/10.1006/jvlc.1995.1010>
- Munzner, T. (2014). *Visualization Analysis and Design*. A K Peters / CRC Press.
- Pirolli, P., & Card, S. (1999). Information foraging. *Psychological Review*, 106(4), 643–675.
  <https://doi.org/10.1037/0033-295X.106.4.643>
- Roberts, J. C. (2007). State of the art: Coordinated & multiple views in exploratory
  visualization. In *Fifth International Conference on Coordinated and Multiple Views in
  Exploratory Visualization (CMV 2007)*, 61–71. IEEE. <https://doi.org/10.1109/CMV.2007.20>
- Shneiderman, B. (1996). The eyes have it: A task by data type taxonomy for information
  visualizations. In *Proceedings of the 1996 IEEE Symposium on Visual Languages*, 336–343.
  <https://doi.org/10.1109/VL.1996.545307>
- Tufte, E. R. (1983). *The Visual Display of Quantitative Information*. Graphics Press.
- Ware, C. (2012). *Information Visualization: Perception for Design* (3rd ed.). Morgan Kaufmann.

**Perception and cognitive ergonomics**

- Cowan, N. (2001). The magical number 4 in short-term memory: A reconsideration of mental
  storage capacity. *Behavioral and Brain Sciences*, 24(1), 87–114.
  <https://doi.org/10.1017/S0140525X01003922>
- Fitts, P. M. (1954). The information capacity of the human motor system in controlling the
  amplitude of movement. *Journal of Experimental Psychology*, 47(6), 381–391.
  <https://doi.org/10.1037/h0055392>
- Hick, W. E. (1952). On the rate of gain of information. *Quarterly Journal of Experimental
  Psychology*, 4(1), 11–26. <https://doi.org/10.1080/17470215208416600>
- Hyman, R. (1953). Stimulus information as a determinant of reaction time. *Journal of
  Experimental Psychology*, 45(3), 188–196. <https://doi.org/10.1037/h0056940>
- Miller, G. A. (1956). The magical number seven, plus or minus two: Some limits on our capacity
  for processing information. *Psychological Review*, 63(2), 81–97.
  <https://doi.org/10.1037/h0043158>
- Sweller, J. (1988). Cognitive load during problem solving: Effects on learning. *Cognitive
  Science*, 12(2), 257–285. <https://doi.org/10.1207/s15516709cog1202_4>
- Treisman, A. M., & Gelade, G. (1980). A feature-integration theory of attention. *Cognitive
  Psychology*, 12(1), 97–136. <https://doi.org/10.1016/0010-0285(80)90005-5>
- Wertheimer, M. (1923). Untersuchungen zur Lehre von der Gestalt II. *Psychologische
  Forschung*, 4, 301–350.
