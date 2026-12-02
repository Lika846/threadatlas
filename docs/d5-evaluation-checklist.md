# D5 evaluation checklist (one person, about 2 hours)

**Done (2026-11-28).** Findings: `docs/d4.1-implementation-plan.md`, *D5 findings*; production
choice: ADR 0003 decision 8 (D4.1e). Kept for reproducibility. Since D4.1e, C and the improved
names are the defaults, so the URLs below have changed; both are listed.

A practical companion to *D5: what is evaluated* in `docs/d4.1-implementation-plan.md`. Each
comparison changes **one** setting and keeps everything else fixed, so a difference can be
attributed to it:

| Comparison | Setting changed | Kept fixed |
| --- | --- | --- |
| Naming | Original ↔ Improved | grouping (same themes, ids and order) |
| Adaptive hierarchy | A ↔ B | naming (Original), associations rule |
| Chunk voting | B ↔ C | themes, topics, names, main themes (identical by construction) |
| Section map overall | conversation map ↔ the best of A/B/C | naming (Original) |

Record notes, titles and screenshots **only in your private folder outside the repository**.
Only counts and generalised findings go into the repository.

## 0. Start (5 min)

1. Build once: `npm run build`.
2. Start with experiments, against your own database (set `DATABASE_URL` as you normally do for
   your private archive):

   ```
   THREADATLAS_MAP_EXPERIMENTS=1 npm run start
   ```

   (`npm run dev` works too, but is slower.)
3. Check that indexing is complete on the Import page.
4. Open `http://127.0.0.1:3000/map?method=sections`.
   - The first preparation computes A, B and C with both namings in the background. On the
     large synthetic archive (7,103 sections) this took about 40 s; after that, every switch
     is immediate.
   - Above 8,000 sections the section map says so and shows the conversation map instead.
5. You should see three rows of switches: **Group by**, **Configuration (evaluation)** (section
   map only) and **Theme names (evaluation)**. If the last two are missing, the variable didn't
   reach the server.

**URLs** as used in D5 (add `&naming=improved`, or `?naming=improved` on `/map`, for the
improved names), and since D4.1e (add `naming=original` for the original names):

| View | URL in D5 | URL since D4.1e |
| --- | --- | --- |
| Conversation map | `/map` | `/map?method=conversations` |
| Section map A (baseline) | `/map?method=sections` | `/map?config=baseline` |
| Section map B (adaptive hierarchy) | `/map?method=sections&config=adaptive` | `/map?config=adaptive` |
| Section map C (adaptive + chunk votes) | `/map?method=sections&config=adaptive-votes` | `/map` |

## 1. Before looking (10 min)

- [ ] List 8–10 **subjects you expect** to find (dimension 2).
- [ ] Write 5–6 **rediscovery tasks**: "find the conversation where I…" (dimension 5). Include
      at least two that live inside a long conversation about something else.

## 2. Grouping pass, under Original names (40 min)

Judge members, not names. For each view, go through the themes once.

**A, then B** (adaptive hierarchy), at `/map?method=sections`, then click **B**:
- [ ] Per theme: *one subject* / *mixed* / *a subject split over several themes*. Tally for A
      and for B.
- [ ] Expected subjects: as a *theme*, *only a topic* or *missing*, in A and in B.
- [ ] Note any subject B separates out that A buried, and any theme B fragments.

**B, then C** (chunk votes), for 5 themes:
- [ ] Select the theme in B, then click **C**. The selection is kept, and the themes and main
      lists are the same.
- [ ] Compare the **"Also touching on this theme"** lists. The conversations that appear only
      in C come from chunk votes.
- [ ] For up to 10 such conversations in total, does the conversation really touch on this
      theme? Does **"Go to the part on this theme"** open a relevant place? Tally *right* /
      *wrong* / *unsure*.

**Conversation map** (`/map`), quickly:
- [ ] The same per-theme tally as for A, for comparison.

## 3. Naming pass (30 min)

Use the grouping you judged best in step 2, and the conversation map if time allows. For each
theme, select it, read its topics and conversations, then switch **Original ↔ Improved**. The
selection is kept.

- [ ] Per theme, each naming: *fits* / *partly fits* / *misleading*.
- [ ] For **"Mixed: X · Y"**: is the theme really mixed, and are X and Y its subjects?
- [ ] For a **content name** (words or a title): did a fitting vocabulary name exist (a
      vocabulary gap), or is the theme mixed?
- [ ] For **"Broad: Specific"**: does the specific part describe the whole theme, or only some
      of it?
- [ ] Count, per naming: misleading names, and themes you could not identify from the name
      alone.

## 4. Discovery tasks (25 min)

- [ ] Run each task once, in the conversation map and in your best section configuration,
      alternating which comes first.
- [ ] Use Original names for half the tasks and Improved for the other half.
- [ ] Per task: *found* / *not found*, rough time, number of themes opened, dead ends.
- [ ] Note whether a name led you astray, or whether "Also touching on" or "Go to the part"
      helped.

## 5. Summarise (10 min)

Four separate decisions, each with its counts:
- [ ] **Hierarchy:** should B replace A?
- [ ] **Chunk votes:** should C replace B? Weigh the vote-only associations' right / wrong
      tally.
- [ ] **Naming:** should the improved naming replace the original? Weigh misleading counts,
      mixed labels and content names.
- [ ] **Section map:** is it better than the conversation map for your discovery tasks (D4.1e)?

Each "yes" would be its own small slice after D5. Nothing changes by default until then.
