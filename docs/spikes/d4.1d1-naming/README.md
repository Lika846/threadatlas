# D4.1d.1 improved theme naming: implementation and independent evaluation (2026-11-26)

**Question.** Does the candidate naming rule from the D4.1d audit
([d4.1d-naming](../d4.1d-naming/README.md)) name themes better than the original rule, on data
it was not developed on, without changing any group?

**Status:** implemented as an experimental naming setting
(`src/lib/semantic/topics/theme-labels.ts`), offered beside the original names when the server
runs with `THREADATLAS_MAP_EXPERIMENTS=1`. **Since D4.1e (2026-11-28) it names themes in
production** on both maps, after the owner's D5 evaluation found its names more representative
(ADR 0003 decision 8); the original names remain for evaluation only. The rule and its
thresholds are unchanged.

## The rule (frozen before the independent run)

`theme-labels.ts`, `LABEL_RULE_VERSION` 1. Frozen as file blob `6d894a7` (2026-11-26 13:28 UTC);
the independent fixture was written afterwards and run once.

1. **Consistent representations.** A theme is its mean used chunk minus the archive's mean used
   chunk (passage vectors as stored, not language-corrected). Each vocabulary name is its query
   vector minus its level's mean (broad or specific).
2. **Mixed, from the members' content only.**
   - The theme's members (conversations, or sections on the section map) are split into their
     two most different parts: two-means of the members' own mean chunks, deterministic start.
   - The theme is **mixed** ("Mixed: Food and cooking · Programming and software") only when
     all of these hold:
     - each part holds at least 2 members and 20% of them;
     - each part fits a *different* broad name clearly (step 3's test);
     - the parts' similarity is below 0.3.
   - A coherent theme splits into parts with one name, and a subject the vocabulary lacks splits
     into parts no name fits clearly. Low confidence alone is never taken as heterogeneity.
3. **Subject.** Otherwise the theme takes its nearest broad name, with duplicates allowed, when
   it fits clearly: centred cosine ≥ 0.2 and margin ≥ 0.05 over the next name. These are the
   audit's values.
4. **Qualifier, when supported.** The nearest specific name is added ("Pets and animals: Cats")
   only when:
   - its centred cosine is ≥ 0.25; and
   - it is the members' own nearest specific name for at least half of them.

   This keeps a qualifier from naming a subset of the theme, and a qualifier is never forced.
5. **Unmatched.** Neither mixed nor a clear subject: the theme is named from its content, as the
   original rule's fallback is (title words, then the most typical title), and it is not
   called mixed.
6. **Distinguishable.** Themes that would show the same label get their title words (or a title)
   appended, e.g. "Health and wellbeing · Reading my blood test results".

### How the thresholds were set (development fixture only)

Development used the D4.1d audit fixture (`../d4.1d-naming/fixtures.json`) and six merges of its
clusters as genuinely mixed probes. Results are in `results/dev.json`.

- **The qualifier needs member agreement.** Similarity alone gave subset qualifiers: fitness →
  "Strength training and gym", web development → "Git and version control", family →
  "Divorce and separation", each fitting one member. Requiring half the members to agree kept
  "Machine learning and AI" and "Bread and baking" and dropped those three.
- **Mixed must not depend on low confidence.** Merges dominated by one part (bread + web
  development, health + fitness, fitness + family) still had a confident average name.
- **Mixed must not count members' own names.** Single conversations' own nearest names are
  noisy: web development conversations scattered over five broad names. The two-part split is
  robust:
  - same-subject splits had one name, or no clear name (part similarity 0.18–0.56; alternate
    halves of coherent clusters 0.35–0.71);
  - the merges whose parts had two clear, different names measured −0.21 to 0.07.

| Development fixture | Original: correct / misleading | Improved: correct / misleading / fallback |
| --- | --- | --- |
| 8 clusters, fixed memberships | 6 / 2 | 7 / 0 / 1 |
| 6 merged (mixed) probes | 1 / 5 | 4 / 0 / 2 |
| Conversation map, 13 themes | 5 / 8 | 10 / 1 / 2 |
| Sections A, 13 themes | 5 / 8 | 10 / 1 / 2 |
| Sections B and C, 9 themes | 5 / 4 | 7 / 1 / 1 |

## Independent evaluation

**Fixture** (`fixtures.json`): 57 hand-written conversations (288 messages; English, Norwegian,
Russian), written after the rule was frozen, with the accepted labels in the file before the
first run. The probe clusters:

| Probe | Clusters | Accepted |
| --- | --- | --- |
| Distinct clusters deserving the same broad name | `veg-garden` + `houseplants`; `dogs` + `cats` | Gardening and plants (qualifiers Vegetable garden, Houseplants); Pets and animals (Dogs, Cats) |
| Multilingual | `taxes` (English, Norwegian), `cycling` (English, Norwegian, Russian); one Norwegian dog and one Russian cat conversation | their subjects, with qualifiers Taxes, Cycling and bikes |
| Specialised coherent subjects missing from the vocabulary | `watch-repair`, `beekeeping` | no vocabulary name; a content name |
| A broad name fits, no specific one does | `pests` (home pest control), `appliances` (buying appliances) | Home and housing; Shopping and products or Home and housing; no qualifier |
| Genuinely heterogeneous | `mixed-two` (three cooking, three car conversations), `mixed-many` (five unrelated) | "Mixed" naming their subjects; a content name is a fallback; any subject name is misleading |
| Long mixed-subject conversations that split | dogs → taxes, houseplants → cycling, watch repair → appliances (12 messages per part) | each part's subject |

Each conversation also records its own subject, so map themes are judged by what their members
are about.

**Method** (`src/lib/semantic/topics/naming-eval.model.test.ts`): a temporary database, the real
model and indexer, then:
- the fixed clusters named by both rules;
- the conversation map and section configurations A, B and C built with experiments on, each
  theme judged against its majority subject;
- a theme whose second subject holds at least 2 units and 20% counts as heterogeneous: there,
  a mixed label naming its subjects, or a subject fitting its largest cluster, is fair.

Verdicts:
- *correct*;
- *misleading*: a vocabulary subject, or a mixed pair, that doesn't fit;
- *fallback*: a content name where a subject was expected, which is not wrong and not specific.

Qualifiers are *appropriate* (listed), *forced* (where none fits) or *omitted*.

### Results

| Independent set | Labels | Original: correct / misleading / fallback | Improved: correct / misleading / fallback | Improved: not a subject (mixed or content) |
| --- | ---: | --- | --- | ---: |
| Fixed clusters | 12 | 5 / 7 / 0 | **8 / 2 / 2** | 4 (1 mixed) |
| Conversation map | 13 | 5 / 7 / 1 | **8 / 4 / 1** | 3 |
| Sections A | 13 | 5 / 7 / 1 | **8 / 3 / 2** | 4 |
| Sections B | 9 | 5 / 4 / 0 | **7 / 1 / 1** | 3 |
| Sections C | 9 | 5 / 4 / 0 | **7 / 1 / 1** | 3 |

On the conversation map and in A the original rule's thirteenth label is a fallback: a
two-conversation car theme lost "Cars and transport" to the uniqueness constraint and was named
by a title ("Car battery keeps dying", "Engine warning light on"). The improved rule named it
"Cars and transport: Cars and driving". An earlier version of this table listed only the
original's correct and misleading counts, which total 12 there (`results/independent.json` →
`mapSummary`, `fallbackVerdicts`).

- **Misleading labels** fall from 7 to 2–4 of 12–13 (fixed, conversation map, A) and from 4 to 1
  of 9 (B, C).
- **Fallback frequency** with the improved rule is 3–4 labels per map; 1–2 of them are content
  names where a vocabulary subject was expected.
- **Qualifiers.**
  - Fixed clusters: 4 appropriate (Houseplants, Cats, Taxes, Cycling and bikes), 2 omitted
    (veg-garden, dogs: under half the members agreed), none forced on a correct subject.
  - Maps: 3 appropriate and 1 acceptable but unlisted (Houseplants on a houseplants + vegetable
    garden theme).
  - Two qualifiers sat on misleading labels: "Animals and nature" on pests, and "Weather and
    climate" on a two-conversation theme, where half the members met the share requirement
    trivially.
- **Same broad name, distinct clusters.**
  - Fixed: the original rule gave `houseplants` "Science and nature" and `dogs` "Fitness and
    sport", because each lost its name to its sibling. The improved rule names both right, and
    `houseplants` and `cats` get their qualifiers.
  - On the maps, the grouping itself put the sibling pairs into one theme (Gardening; Pets),
    named correctly by both rules.
- **Multilingual:** `taxes` and `cycling` are named correctly with their qualifiers by the
  improved rule, in every map. The original also names them correctly.
- **Missing subjects:**
  - `beekeeping` gets a content name ("Swarm prevention in spring", "Treating varroa mites"), and
    the original rule "Health and wellbeing";
  - `watch-repair` gets "Watch" on the maps (original: "Music", "Writing and creativity",
    "Fitness and sport"), but with fixed memberships it scored just over the floor for "Arts and
    crafts" (0.205, margin 0.054): misleading.
- **Heterogeneous:**
  - `mixed-two` with fixed memberships → "Mixed: Cars and transport · Food and cooking". The
    original gave "Food and cooking".
  - `mixed-many` → a content name (a title): its split had a one-member part, so it isn't
    called mixed. That is a fallback, not misleading; the original gave "Languages".
  - On the maps the grouping separated these conversations into their own subjects' themes, so
    no map theme needed a mixed label here.
- **Long conversations:** all three split into two sections in every configuration, and each
  part landed in its subject's theme. Improved names fit 5 of 6 parts in every configuration;
  the appliances part was named "Choosing" from its title words (a fallback). Original names
  fit 4 of 6: the watch-repair part was "Music" or "Fitness and sport", and the appliances part
  "Computers, phones and gadgets".
- **Invariance** (`results/independent.json` → `invariance`): with experiments on and off, and
  under both namings, every theme id, member list, topic, loose list, secondary list, section
  and association is identical, on the conversation map and in A, B and C. Integration tests
  check the same on every run (`section-configs.int.test.ts`).

### Failures (reported, not tuned against)

1. **`pests` → "Pets and animals: Animals and nature"** in every view. Mice, ants and wasps are
   nearer "Pets and animals" than "Home and housing" for this model. This is a representation
   limit, and the qualifier made it more specific, not less misleading.
2. **`watch-repair` → "Arts and crafts"** with fixed memberships, just above the floor.
3. **`dogs` (2 conversations) → "Fitness and sport"** on the conversation map and A. The theme
   held the lead-pulling and fast-eating conversations; walking and exercise dominate their
   chunks.
4. **A two-conversation theme (one beekeeping, one vegetable garden) → "Gardening and plants:
   Weather and climate".**
   - The broad name fits half the theme, and the harness's majority tie-break judged it against
     beekeeping.
   - The qualifier rests on one member: the half-of-members rule is trivial for two members.
5. **Weak content names.**
   - "Choosing" (title words of three appliance titles) is not informative.
   - A single title for a heterogeneous theme describes only part of it.
   - The fallback is the existing word namer, unchanged.

## Performance

The opt-in benchmark on the large synthetic archive (2,953 conversations, 7,103 sections; two
rounds; `results/bench-large.json`) is summarised in `docs/d4.1-implementation-plan.md`, *D4.1d.1
measurements*:
- labels add about 5–7 s to A, B and C together (29–31 s against 24 s);
- a section-map request with experiments on (A, B and C, both namings) takes 37–44 s, against
  27–31 s for A alone;
- switching configuration or naming afterwards costs about 7–9 ms per request;
- the main thread stayed responsive.

On that archive (v2 plus chained composites) the improved rule named 8 of 15 A themes as
subjects and 7 from their content. B and C had 10 subjects and 2 content names, with no mixed
labels. Seven themes kept their original name in each configuration.

The D4.1e production default (C with these labels) was measured on the same index
(`results/bench-large-d4.1e.json`; *D4.1e measurements* in the plan): about 36 s per cold
section-map preparation, against 27–33 s for the earlier default (A, original names). In both
results files, `associationsAndNaming` is derived by subtracting separately timed stages; its
negative values (−863 ms, −1,479 ms) are measurement noise, not durations.

## Limitations

- Synthetic, small, one author: the person who wrote the rule also wrote both fixtures and their
  accepted labels. The independent set was written after freezing but not by an independent
  judge.
- The thresholds were set on the development fixture: about 41 conversations plus six merges.
  The share and similarity thresholds for mixed themes rest on a handful of probes, and real
  themes have tens to hundreds of members.
- Map themes on synthetic sets are small (2–11 units), where the member-share rules are coarse:
  half of two is one member.
- The content fallback is the existing title-word namer, unchanged; its weak names show up here.
- One model and one vocabulary; no vocabulary expansion was tried, by design.

## Reproduce

```
THREADATLAS_NAMING_EVAL=dev,independent THREADATLAS_NAMING_REPORT=<scratch dir> \
  fnm exec --using=24 -- npm run test:model -- naming-eval
```

The local model must be installed (`npm run model:fetch`). It takes about 30 s, uses temporary
databases, and writes `naming-eval-dev.json` and `naming-eval-independent.json` (committed as
`results/dev.json` and `results/independent.json`).

Since D4.1e the `experiments-on-off` checks compare production (labels included) with map
experiments: the conversation map with itself, and the section map in C instead of A, so
`sections:experiments-on-off` is written after the C check.
Rerun on 2026-11-28, both files differ from the committed ones only in that key's position;
every label, verdict and check is identical.
