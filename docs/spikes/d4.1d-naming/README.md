# D4.1d naming audit: theme and topic names, separated from grouping (2026-11-26)

**Question.** A reasonably coherent group can become hard to discover because its parent label
is misleading. How are theme and topic names chosen today, where can they go wrong, and is that
a naming failure or a representation, clustering or hierarchy failure?

**Status:** audit and a small synthetic evaluation. Nothing in production changed: the naming
algorithm, its vocabulary and its parameters are as before.

## Preliminary usability findings (generalised)

From the owner's exploratory usability session on their own archive (eight tasks, all
completed). Only generalised observations are recorded here: no titles, excerpts, screenshots or
archive statistics.

- The evaluator preferred the section-based map to the whole-conversation map.
- On the whole-conversation map, three themes carried misleading names:
  1. a predominantly healthcare-related group with reasonably coherent, domain-specific topics
     was named "Gardening and plants";
  2. a mixed group (writing assistance, professional communication, academic and personal
     subjects) was named "Family and relationships";
  3. a predominantly computing and machine-learning group was named "Science and nature".
- So name quality must be judged separately from grouping quality: a coherent group behind a
  wrong parent name is practically undiscoverable.
- Multilingual naming deserves a look, although no multilingual naming failure was observed.

## How names are chosen today (code audit)

**Themes** (`src/lib/semantic/topics/concept-names.ts`, `concepts.ts`; the same for every map):

1. **A fixed taxonomy.** 28 broad English names (`concepts.ts`, `BROAD`), embedded once as
   search *queries* by the local model (`npm run concepts:embed`). The 124 specific names are
   embedded too but are **not used anywhere**: topics are not named from the vocabulary.
2. **The theme's vector** is the *sum of its raw chunk vectors*: every used chunk of every
   member conversation (conversation map), or of every section in the theme (section map), as
   stored in the index. It is **not language-corrected and not centred**, unlike the vectors
   the groups were built from (corrected per language, then centred across the archive).
   Chunks count one by one, so long conversations weigh most.
3. **Similarity** is the cosine between that raw sum and each broad name's query vector. The
   two sides are represented differently: passages against queries (e5 prefixes), an
   uncentred theme against uncentred names. Both carry large shared components (the model's
   common direction, the language of the passages), so the cosines of all names to a theme are
   compressed into a narrow band and the ranking among them is decided by small differences.
4. **Selection.** Each theme keeps its five nearest names (`CANDIDATES`). All (theme, name)
   pairs are sorted by cosine and taken greedily, **each name at most once**. A theme whose
   nearest names were taken by themes with higher similarities gets its next free one among
   its five, however poor.
5. **No confidence threshold.** A theme gets a vocabulary name whenever one of its five nearest
   is free, however weak the fit. The vocabulary's own comment says a group is named from it
   "only when it fits clearly"; the code has no such check. Only a theme whose five candidates
   are all taken falls back to its title words (`naming.ts`), then its most typical title.
   Spike v3 noted that "a similarity floor wasn't needed on these sets".
6. **Representativeness.** The name reflects the chunk-weighted average of the whole theme. In
   a mixed theme that average lies between its subjects, nearer the archive's common direction,
   so it tends to match generic names; and a few long conversations can decide it. Nothing
   checks how many of the theme's conversations would choose the same name.

**Topics** (`atlas.ts`, `section-atlas.ts`): named by their two most typical conversation
titles. They are content-grounded, but chosen independently of the theme's name: nothing checks
that a theme's name and its topics agree.

**Multilingual content.** Groups are built from language-corrected vectors, so a subject in
English, Norwegian and Russian can form one group. The names are English, chosen with raw
vectors that keep their language component. The word-based fallback (`naming.ts`) counts words
per language. Theme names are therefore in English for every language.

**Whole-conversation and section maps.** The naming code is the same. Only the theme's chunk set
differs: whole member conversations versus the theme's sections. In the section map a theme
holds only the parts of conversations about it, so its average is less diluted. Configuration
B changes the themes (and so their names); C only adds secondary associations, so its names
equal B's.

## Synthetic naming evaluation

**Fixtures** (`fixtures.json`): 41 hand-written conversations in eight fixed clusters, five
conversations each (six for the multilingual one), written for this audit. Each cluster's
accepted names were fixed before any run:

| Cluster | Probe | Accepted broad names |
| --- | --- | --- |
| `health` | coherent, domain-specific (clinical care) | Health and wellbeing |
| `ml` | coherent computing (machine learning) | Programming and software; Computers, phones and gadgets |
| `writing` | heterogeneous: writing help for a cover letter, an email to a professor, a history essay, an apology, a science summary | Writing and creativity |
| `bread` | one subject (sourdough) in English, Norwegian and Russian, two conversations each | Food and cooking |
| `radio` | no vocabulary name fits (amateur radio) | none |
| `fitness`, `webdev`, `family` | competitors, so names are contested as on a real archive | their own subject |

**Method** (`src/lib/semantic/topics/naming-audit.model.test.ts`, opt-in): import into a
temporary database, index with the real local model, then:

1. **Fixed memberships:** name the eight clusters as they are, so grouping plays no part, with
   the production rule and four diagnostic variants (none of them in production):
   - `nearest`: no one-name-per-theme rule;
   - `centred`: both sides centred consistently, then the production rule;
   - `corrected`: language-corrected conversation vectors, each conversation weighted once;
   - `candidate`: the nearest broad name in centred space, duplicates allowed, with the nearest
     topic-level name as a qualifier; below a confidence floor (centred similarity 0.2, margin
     0.05 over the next name; exploratory, read off this run) the production fallback instead.
2. **Map configurations:** build the conversation map and the section map in configurations A,
   B and C on the same index. For each theme, record its name, its clusters, and the candidate
   rule's name for the same members.

### Results: fixed memberships

| Cluster | Production name (rank among its own nearest) | Nearest | Centred | Corrected | Candidate | Members choosing the production name |
| --- | --- | --- | --- | --- | --- | ---: |
| health | ✓ Health and wellbeing (1) | ✓ | ✓ | ✓ | ✓ Health and wellbeing: Illness and symptoms | 80% |
| ml | ✗ **Languages (2)**, displaced: `webdev` took "Programming and software" at 0.868 vs 0.860 | ✓ Programming and software | ✓ | ✓ | ✓ Programming and software: Machine learning and AI | 0% |
| writing | ✓ Writing and creativity (1) | ✓ | ✓ | ✓ | low confidence → a title (✗) | 60% |
| bread | ✓ Food and cooking (1) | ✓ | ✓ | ✓ | ✓ Food and cooking: Bread and baking | 83% |
| radio | ✗ Music (1): no name fits, one is forced | ✗ Music | ✗ Computers, phones and gadgets | ✗ same | low confidence → a title (✓) | 20% |
| fitness | ✓ Fitness and sport (1) | ✓ | ✓ | ✓ | ✓ | 100% |
| webdev | ✓ Programming and software (1) | ✓ | ✗ Paperwork, law and bureaucracy (displaced by `ml`) | ✗ Business and marketing | ✓ Programming and software: Git and version control | 60% |
| family | ✓ Family and relationships (1) | ✓ | ✓ | ✓ | ✓ | 80% |
| **Fits** | **6 of 8** | 7 | 6 | 6 | 7 | |

- **Raw similarities are compressed.** Between a cluster's best and worst of the 28 broad
  names: 0.036 to 0.079. Best against second: 0.860 vs 0.851 (`ml`), 0.878 vs 0.875
  (`writing`), and an exact tie for `radio` (Music, Science and nature, both 0.852). No useful
  floor exists on this scale.
- **Centred similarities separate.** The best name scores 0.27 to 0.57 for the coherent
  clusters, with margins of 0.10 to 0.39 over the next. The two problem clusters score low:
  `radio` 0.173 (margin 0.023) and the heterogeneous `writing` 0.165 (margin 0.012).
- **Multilingual.** With memberships fixed, each language of `bread` on its own ranks "Food and
  cooking" first, both raw (0.870 / 0.838 / 0.852 for English / Norwegian / Russian) and
  centred, so naming is not language-sensitive here. Language-*corrected* vectors fail for the
  Norwegian and Russian halves ("Programming and software", "Languages"). In this set each of
  those languages has only bread conversations, so subtracting the language's mean also removes
  the subject: the known small-language limitation (`docs/limitations.md`). Names should not
  be computed from language-corrected vectors.
- **Parent–child.** The nearest topic-level name agrees with a correct theme name (Illness and
  symptoms, Machine learning and AI, Bread and baking, Git and version control). Deriving a
  parent from it by similarity is unreliable, though: in raw space "Homework help" is nearest to
  both `writing` and `radio`, and its own nearest broad name is "Home and housing". A
  consistency check would need an explicit topic-to-theme mapping in the vocabulary.

### Results: map configurations (same index)

The fixture's conversations are short, one section each, so the conversation map and section
configuration A are identical here. ✓/✗: does the name fit the theme's majority cluster?

| Map | Themes | Production names that fit | Candidate names that fit |
| --- | ---: | ---: | ---: |
| Whole conversations | 13 | 5 | 10 |
| Sections A (baseline) | 13 | 5 | 10 |
| Sections B (adaptive) | 9 | 5 | 7 |
| Sections C (adaptive + votes) | 9 | 5 | 7 |

Misleading production names on the maps:
- **Whole conversations / A:**
  - four `health` conversations → "Money and personal finance";
  - two `family` + one `health` → "Health and wellbeing";
  - `radio` split 3 + 2 → "Science and nature", "Computers, phones and gadgets";
  - three `webdev` → "Paperwork, law and bureaucracy";
  - two `writing` → "Languages";
  - `bread` split into its three language pairs → "Food and cooking", "Gardening and plants",
    "Music".
- **B and C:**
  - `ml` (5) + one `webdev` → "Languages";
  - `radio` (5) → "Music";
  - `health` (4) → "Money and personal finance".

  B groups `radio`, `writing` and most of `bread` together where A splits them, but the naming
  errors remain. C's names equal B's, by construction.

## Diagnosis: naming, representation, clustering

| Usability finding | Reproduced synthetically | Mechanism | Kind |
| --- | --- | --- | --- |
| Coherent healthcare group with an unrelated name | Yes: four `health` conversations → "Money and personal finance" | One `health` conversation was grouped with two `family` ones. That mixed theme was closer to "Health and wellbeing" and took it, so the coherent theme got its second candidate. With memberships fixed, `health` is named correctly. | **Naming** (one name per theme, no floor), set off by a small grouping detail |
| Computing group named "Science and nature" | Yes: `ml` → "Languages" | Two computing themes both want "Programming and software"; the less similar one is displaced to its next name. The nearest name is right. | **Naming** (one name per theme) |
| Mixed writing / professional / academic / personal group with a personal-life name | Partly: named "Writing and creativity" when fixed; "Languages" when split on the map | The group has no single subject: 60% coverage, the lowest centred margin. Any one name fits a part. | **Grouping or representation** (a heterogeneous theme), hidden by a **forced name** |
| Multilingual | No naming failure with fixed memberships | `bread` split by language on the map (a small-language confound in this set), and then one name per theme gave two of the three pieces wrong names | Grouping in this set; naming only through the one-name rule |
| No fitting vocabulary name | Yes: `radio` → "Music", "Science and nature", "Computers…" | No floor; raw similarities can't tell a fit from a miss | **Naming** (no confidence) |

- Two of the three real patterns, and the no-fit case, are naming failures. They would occur
  with perfect groups.
- The rule's two design choices cause them:
  - **each name once:** a theme loses its right name to a closer theme and silently takes its
    next one;
  - **no confidence:** a theme always gets a name, and the raw similarities couldn't support a
    floor anyway.
- The heterogeneous case is a grouping problem that a confident-sounding name hides.
- Vocabulary coverage played no part: every misnamed group except `radio` had a fitting name in
  the vocabulary.

## Recommendation: the smallest effective improvement

Change only the theme-name selection (`concept-names.ts`). Keep the groups, the vocabulary,
the model and the topic names.

1. **Drop "each name once":** every theme takes its nearest broad name, so a theme never
   inherits a name another theme didn't want.
2. **Disambiguate with a content-grounded qualifier:** the nearest topic-level vocabulary name
   (already embedded, unused today), e.g. "Programming and software: Machine learning and AI".
   Two themes with one broad name then read differently, and a shared broad name makes a split
   visible.
3. **Represent both sides consistently:** centre the theme vector (the mean chunk minus the
   archive's mean chunk, computed in the same pass) and the names (minus the vocabulary's
   mean). Raw passage-versus-query cosines are too compressed to rank or to judge confidence.
4. **Confidence-aware fallback:** below a floor of similarity and margin, give no vocabulary
   name. Instead use the content-grounded fallback that exists today (title words, then
   titles), marked as a mixed or unnamed group rather than presented as a subject. The floor is
   exploratory and would be checked in D5.

On the synthetic set the candidate names 7 of 8 fixed clusters correctly (production 6), and on
the maps 10 of 13 themes (production 5) and 7 of 9 in B and C (production 5).
- Its remaining misses are heterogeneous groups (`writing`; `family` with one `health`). The
  fallback correctly refuses a confident name there, but a single title still describes only
  part of the group.
- So the fallback for a mixed group should say it is mixed (for example, its two nearest names
  or two typical titles), not pretend to a subject.

Not recommended now:
- naming from language-corrected vectors (fails for a language dominated by one subject);
- expanding the vocabulary first (not the cause here);
- a parent-child check by similarity (unreliable without an explicit mapping);
- any LLM or extra model (excluded).

## Limitations

- Synthetic, small, one author: the same person wrote the conversations, the accepted names and
  the code. 41 conversations in eight clusters cannot reproduce a real archive's competition of
  15 themes for 28 names.
- The candidate's floor was read off this run's fixed clusters and then applied to the map
  themes of the same run: not an independent test. It needs checking in D5.
- The conversations are short (one section each), so the difference between naming from whole
  conversations and from the theme's sections is not exercised here. On a real archive the
  section map names from the parts about the theme, which should dilute less.
- The `bread` language split on the map is a property of this small set (each of two languages
  has one subject), not evidence about real multilingual archives.

## Reproduce

```
THREADATLAS_NAMING_AUDIT=1 THREADATLAS_NAMING_REPORT=<scratch dir> \
  fnm exec --using=24 -- npm run test:model -- naming-audit
```

The local model must be installed (`npm run model:fetch`). The run takes about 10 s and writes
`naming.json` (committed as `results/naming.json`). It uses a temporary database, removed
afterwards.
