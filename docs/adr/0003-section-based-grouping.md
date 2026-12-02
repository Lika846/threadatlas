# ADR 0003: Section-based semantic grouping

- **Status:** **Accepted 2026-11-24** (owner decisions at the end of the discovery research
  phase, D0–D3d). Implementation is D4.1 (`docs/d4.1-implementation-plan.md`), approved
  2026-11-25 with adjustments recorded there. **Amended 2026-11-28 (D4.1e):** after the D5
  usability evaluation, the section map in configuration C with the improved theme names is
  the production default (decision 8). This ends the D0–D5 research phase.
- **Deciders:** project owner; drafted with Claude Code
- **Related:** ADR 0001 (stack and privacy), ADR 0002 (local semantic retrieval),
  `docs/ThreadAtlas_Discovery_Roadmap.md`, `docs/spikes/d0-diagnostics/` … `d3d-hierarchy/`

## Context

The map groups conversations by one averaged vector per conversation: an average-linkage tree,
cut into themes and topics. Two findings from the research phase:

- **Long conversations are not one subject.** A conversation's own stretches become less
  similar to each other as it grows (D1). Its averaged vector describes none of its subjects
  well, and it can belong to only one theme.
- **Real-archive checks.** Every grouping and threshold had been tuned on synthetic archives.
  The owner's read-only, numbers-only diagnostics then tested them on a real archive (D0–D3d).

Each experiment had a dev and a held-out synthetic set, criteria frozen before the held-out run,
and, where it mattered, an owner-run real-archive check (aggregates only).

| Spike | Question | Outcome |
| --- | --- | --- |
| D0 | Do synthetic settings carry over to a real archive? | Largely; the real archive's themes concentrate (two themes held about half of the conversations) |
| D1 | Do more themes or a fit rule help? Does one vector suit a long conversation? | More themes help little; a stricter cut leaves many conversations outside themes. On the real archive cohesion falls with length, so the single vector is the problem |
| **D2** | Split conversations into topical sections (similarity dips at turn boundaries), group the sections | **Adopted as the baseline:** recovers both subjects of mixed conversations, keeps focused ones whole |
| D3a | Weight user against assistant text in a section | Not adopted (small, unstable gains) |
| D3b | Down-weight code and other non-prose content | Not adopted (internal gains, no semantic gain on synthetic or real data) |
| D3c | Extra associations within a section | No method passed; **chunk votes** remain experimental (recovery up, but too many wrong secondaries) |
| D3d | Why subjects go missing; other cuts of the same tree | Mostly the global cut, not the representation; the **adaptive cut** met 11 of 12 criteria (failed fragmentation); topic-first failed two |

## Decision

1. **D2 semantic segmentation becomes the production foundation.** A conversation is cut into
   sections at turn boundaries where the similarity of the chunks before and after dips (D2's
   defaults). The map's tree is built over section vectors. A conversation is associated with
   the themes its sections fall in: the heaviest is primary, and others are kept when a section
   fits them (D2's rule).
2. **Retained unchanged:**
   - the chunker;
   - the embedding model (`multilingual-e5-small`, int8);
   - language correction and chunk selection;
   - whole-conversation vectors, which related conversations and search keep using.
3. **Retained clustering:** average linkage with the production topic and theme cut rules (15
   themes at most).
4. **Experimental alternative, off by default** (production since D4.1e, decision 8): the
   adaptive cut (`hierarchy-variants.ts`, minShare 0.025, keep). It is the same tree and
   budget; only splits whose both sides hold at least 2.5% of sections count against the budget.
5. **Optional experimental association, off by default** (production since D4.1e, decision 8):
   D3c's chunk votes (σ = 0.2). They add secondary themes only, and only to existing themes.
6. **Deferred:**
   - role weighting (D3a);
   - content weighting (D3b);
   - the topic-first hierarchy (D3d);
   - HDBSCAN and Leiden;
   - LLM extraction and new embedding models (as before).
7. **One shared relationship model** for the mind map and later knowledge-graph discovery:
   - nodes: conversations and their sections, with stable identities;
   - groups: themes and topics;
   - weighted, explainable associations;
   - similarity links.

   Every view reads this model rather than building its own.
8. **Production configuration (D4.1e, 2026-11-28).** The map's default is:
   - grouping by sections (decision 1);
   - the adaptive cut (decision 4) and chunk-vote secondary associations (decision 5): section
     configuration C (`section-config.ts`);
   - the improved theme names (`theme-labels.ts`, D4.1d.1) on both groupings.

   Whole-conversation grouping stays available to the user. Configurations A and B and the
   original names stay available for evaluation only, behind `THREADATLAS_MAP_EXPERIMENTS=1`.
   No algorithm or frozen parameter changed.

   **Why.** In the owner's D5 session on a real archive, a single-user exploratory usability
   evaluation, this was the preferred configuration:
   - the improved names were more representative of the conversations' subjects than the
     original ones;
   - grouping by sections with adaptive themes and chunk votes gave the most interesting
     exploration;
   - the additional secondary associations were interesting enough to keep.

   Synthetic evaluations support each part separately (D2; D3d; D3c with reservations; the
   independent naming set, D4.1d.1).

   **What it does not establish:**
   - that C is objectively more accurate than A, B or the conversation map;
   - the separate contributions of the adaptive cut and of chunk votes;
   - better rediscovery: no clear improvement in finding forgotten conversations or unexpected
     connections was seen compared with the original map.

   **Known residual problems:**
   - some themes hold apparently unrelated conversations. One large theme held many small,
     individually meaningful topics from unrelated domains, under a title-based name that
     described only one of them. This is consistent with a residual cluster combined with
     misleading fallback naming, but the cause has not been established;
   - some secondary associations are minor or wrong.

   Confidence-aware handling of such themes is backlog, not part of this decision
   (`docs/d4.1-implementation-plan.md`, *Backlog*).

## Consequences

- **Gains:**
  - mixed conversations appear under each of their subjects;
  - focused ones stay whole;
  - associations can be explained by the section and its messages.
- **The map becomes many-to-many.** Today each conversation sits in exactly one theme. Views must
  show a primary theme and secondary ones.
- **Sections depend on the whole corpus, not only on their conversation.** Their chunk vectors
  are language-corrected with corpus-wide means, and chunk selection drops text repeated across
  conversations. Two consequences:
  - any change to the index invalidates every section, not only the changed conversation's, so
    caches are invalidated at archive level;
  - section keys are deterministic but can change when segmentation changes. They are not
    permanent references until a later decision makes them durable
    (`docs/d4.1-implementation-plan.md`).
- **Memory:** the tree is O(S²) in sections rather than conversations. A provisional size
  safeguard falls back to conversation-level grouping; it is not a validated performance limit.
- **Default:** the conversation-level map stayed the default until the interface-level
  evaluation (D5). Since D4.1e the section map in configuration C is the default (decision 8),
  and whole conversations are the user's alternative and the fallback above the size
  safeguard.
- **Configurations** are configuration only, with no schema commitment: production prepares C
  alone, and A, B and the original names are computed only with map experiments. Any of them
  can be removed without migration.
- **Not established:** semantic superiority on real data. The real-archive checks give
  structure and stability, not correctness, and D5 was one person's exploratory usability
  judgement, not an accuracy benchmark.

## Alternatives considered

- **Keep conversation-level grouping:** simplest, but mixed long conversations stay misplaced
  (D1, D2).
- **Role or content weighting, topic-first, density or graph clustering:** evaluated (D3a, D3b,
  D3d) or ruled out by the evidence. D3d found no misses caused by the clustering itself, and
  leaving sections unassigned dropped real content.
- **New models or LLM extraction:** outside ADR 0001/0002 and not needed for these findings.
