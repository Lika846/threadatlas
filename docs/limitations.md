# Limitations and known issues

Everything known to be missing, approximate or surprising in this release. The most important
ones are summarised in the [README](../README.md#limitations).

## All limitations

- The npm scripts use POSIX inline env syntax (`VAR=1 cmd`). On Windows, use
  WSL or run `npx next telemetry disable` once.
- The CSP allows `'unsafe-inline'` scripts because App Router hydration needs it
  without a nonce setup. Imported content must still never be rendered as raw
  HTML.
- E2E tests run in Chromium only; no Firefox/WebKit coverage yet.
- Conversations without a `conversation_id` or `id` get an identifier derived
  from their content (`derived:v1:…`). If such a conversation is edited or
  continued, it gets a new derived ID, so re-importing it creates a **duplicate**
  rather than updating the earlier copy. No fuzzy matching is attempted in this
  version.
- Conversations nested deeper than 512 JSON object/array levels are skipped
  with `CONVERSATION_TOO_DEEP` (real exports nest about 10 levels). See
  `docs/import-format.md`.
- External IDs longer than 512 characters are never shortened. A conversation whose
  own ID, a mapping key or a `parent` reference is that long is skipped as a whole, so
  no conversation is stored with part of its message tree missing. Oversized child
  entries, message IDs and `current_node` are ignored with a warning. See
  `docs/import-format.md`.
- No automated accessibility audit yet: the tests check landmarks, headings, the skip link,
  keyboard order, focus, reduced motion, 200% zoom and measured colour contrast. Not tested
  with a real screen reader, Safari, Firefox or touch devices.
- Conversations are shown along the branch that was
  open in ChatGPT, or a best guess when the export doesn't say. Other branches are marked
  but can't be opened yet. Long conversations are shown 1,000 messages per page.
- Dates and times are stored and shown in UTC (`2026-05-23 22:17 UTC`), not in your time
  zone. Local time, with the age of a conversation where it helps, is planned with
  Rediscover (G2).
- Importing needs JavaScript (the file is sent as the request body). Imports must come
  from the ThreadAtlas page itself: requests from other sites or other local ports are
  refused.
- Importing a file near the 50 MiB limit raises the server's memory use by about
  0.5–0.6 GiB (about 0.7 GiB in total); the server keeps that memory afterwards, and
  several large imports in a row can bring it to about 0.9 GiB. Restarting the app frees it.
- If you close the tab during an import, the import still finishes; open the Import page
  again to see the result under *Last import*.
- **One import or delete at a time per database**, across processes: a second import,
  delete-all or storage cleanup waits up to about 1 second for the lock, then gets "busy"
  until the first finishes. (The wait covers the semantic indexer's short commits.) The lock is a file next to the
  database (`data/threadatlas.db.lock`) and is reliable only on a **local** disk, not on
  a network drive. Don't delete it while the app runs.
- Imports are not instant: about 23 s for a 30 MiB export of 2,000 conversations on the
  development Mac (an unchanged re-import about 1.3 s). The database driver is
  synchronous, so the server pauses for up to about 0.1 s between conversations and up
  to about 0.6 s on a single very large conversation (20,000 messages).
- An import that stops early (crash, closed app, full disk) keeps every conversation it
  finished and is reported as "Accounted for X of Y; Z not accounted for". Importing the
  same file again completes it safely.
- A stored conversation without a valid `update_time` can't be updated by a changed copy:
  the new copy is flagged instead. An older export never overwrites newer stored data.
- When a re-import replaces a conversation, the old version's text can stay in unused
  database pages until the space is reused or the file is compacted (delete-all compacts
  it). Secure deletion during imports is not enabled.
- If a database transaction could not be closed cleanly (rare; a failed rollback),
  ThreadAtlas stops writing: the operation that hit it reports its own error, and from
  then on every import, delete-all and storage cleanup reports "Restart ThreadAtlas to
  continue" and changes nothing. Restart the app (stop `npm run start` or `npm run dev` and
  start it again). If an import was running, the next import marks it as interrupted,
  and importing the same file again completes it. Until the restart, the database can stay
  locked for other programs.
- Delete-all and storage cleanup need JavaScript and must come from the ThreadAtlas
  Settings page itself. If another program keeps the database open in a read transaction,
  they can wait up to 5 seconds and then report "busy"; try again.
- Deleting imported data is best effort against copies outside the database file (see
  [guide.md](guide.md#deleting-your-data)).
- Markdown is rendered for assistant messages only, and only the common subset (see
  [guide.md](guide.md#markdown-support)). ChatGPT's export menu can change; the first-run steps
  link to OpenAI's own instructions.
- **Search index.** The database also holds a full-text index of every imported message
  and title, hidden messages and other branches included. It stores words, not
  sentences, and it adds roughly half the size of the message text (measured on
  synthetic data). It makes imports about a quarter slower, and re-imports that replace
  conversations about a third slower. After such an import the index is compacted
  while the import still holds the lock, which pauses the server for about 0.3 s per
  50,000 messages. Until then, the replaced text's words stay in the index. Afterwards,
  pieces can stay in unused database space until it is reused or compacted. Delete-all
  empties the index and checks it.
- Keyword matching is by whole word, ignoring case and accents. Chinese or Japanese text
  written without spaces, "ss" for "ß", Greek without accents, emoji and other word forms
  ("run" vs "running", or Russian "сеть" vs "сети") are not matched; `*` after the shared
  start of a word helps. Punctuation is ignored, so `C++` also finds
  "C#".
- Search covers titles and the messages a conversation shows by default; words only in
  hidden messages or other branches are not found. A short prefix that matches most
  words (such as `th*`) can pause the server for about half a second on 50,000
  messages (measured on synthetic data).
- A search result links to a message by its position. If the conversation is re-imported
  with a different path after you searched, the link can point to another message;
  searching again fixes it. A deleted conversation shows "Conversation not found".
- After pulling this version, run `npm run db:deploy` to add the search index to your
  database (it also indexes the conversations you already imported). Until then,
  delete-all refuses with "not migrated" and deletes nothing.
- **Semantic model.** The ONNX Runtime package is pinned to 1.23.2, the last
  release with macOS Intel binaries, and adds about 250 MB to `node_modules`, mostly
  other platforms' binaries. Starting the model takes about 1.5–2.5 s, most of it the
  SHA-256 check of the 135 MB model files. The model is used only for indexing.
- **Semantic index.** After pulling this version, run `npm run db:deploy` to
  add the three index tables. Until then, an import stops with "not migrated" before
  storing any conversation (it now queues conversations for indexing; the attempt is
  recorded as a failed import), and delete-all refuses with "not migrated" and deletes
  nothing. The index's limitations are in [guide.md](guide.md#indexing-for-meaning).
- **Search by meaning.**
  - **The small model's weak spot:** queries in one language whose answer sits in
    another, buried in a long conversation, are its clearest weakness (Experiment 2).
    Exact words still find them.
  - **Speed:** results are computed in memory over every stored vector, which takes
    tens of milliseconds at 50,000 chunks (ADR 0002 sets a revisit threshold of about
    100,000 chunks).
  - **Very short messages** ("ok", "thanks!", anything under about 5–6 words) count only
    when a conversation has nothing longer: otherwise they match almost any short query
    and crowd out real answers. A conversation whose only meaningful message is that
    short ranks after longer matches.
  - **Relevance figures** come from small synthetic research sets, not from your data.
- **Semantic indexing.** The inference process is started from the source tree
  (`src/lib/semantic/inference-child.ts`), so `npm run start` must run from the project
  folder (as for the database). A normal stop gives the interrupted conversation's attempt
  back through Next.js's default shutdown handling; a kill or crash counts it.
- "No conversation data leaves the machine" is a design property, not a proof. The app does
  use the network locally: the browser talks to the server over HTTP on `127.0.0.1`, and the
  server to its inference process over IPC. It makes no outbound requests while running; the
  setup steps do (the npm registry, and the model download from Hugging Face when you run
  `npm run model:fetch`; see [privacy.md](privacy.md)). A Content-Security-Policy keeps the
  browser on the app's own origin, and telemetry is off. The test suites check this by
  observation (a browser request guard and connection sampling), which can't prove zero
  network traffic.
- **Map groups** come from a small model's vectors, and their settings were chosen on synthetic
  conversations written by one person (`docs/spikes/mindmap/`). They still need checking on a
  real archive.
  - **Broad themes:** with at most 15 themes, some are broader than you'd draw them (career,
    study and family together, on one test set).
  - **English names:** theme names come from a fixed English list, even for a theme of Norwegian
    conversations.
  - **Theme names can mislead** (D4.1e: the improved rule, [d4.1d1-naming](spikes/d4.1d1-naming/README.md),
    names themes on both maps). It roughly halves misleading names on synthetic sets compared
    with the earlier rule, and the owner found its names more representative on a real archive,
    but it still fails:
    - **heterogeneous or residual themes:** a theme of unrelated conversations, which the
      grouping can produce, may still get a subject name or a title that fits only part of it;
    - **title-based fallback:** when no vocabulary name fits clearly, the theme is named by
      title words or one typical title, which may describe only a small part of the theme, or
      be a single uninformative word;
    - **specialised subjects** are missing from the fixed vocabulary of about 30 broad and 120
      specific names, and can score just above the confidence floor of an unrelated name;
    - some subjects are placed nearer the wrong broad name by the model itself (pest control →
      pets);
    - in themes of two or three conversations its share rules are coarse.

    Its thresholds are set on synthetic data. Judge a theme by its topics and conversations, not
    only its name. The earlier rule (each name used once, no confidence check; the naming audit
    [d4.1d-naming](spikes/d4.1d-naming/README.md)) is shown only for evaluation.
  - **Language detection** knows English, Norwegian and Russian only. Ukrainian and other
    Cyrillic text counts as Russian. German or Spanish can be read as English when they share
    short words ("in", "is").
  - **Small languages:** when every conversation in a small language is on one subject,
    factoring out that language's average also removes the subject. A language found in only one
    conversation is not factored out.
  - **Memory:** computing the grouping needs about 36 MB at 3,000 conversations; only the result
    is kept.
  - **Attribution:** the map shows the React Flow attribution link (the library's licence asks
    for it; the link goes to the library's site only if clicked).
- **Grouping by sections** (the map's default since D4.1e, ADR 0003): conversations are cut
  into topical sections, which are grouped with adaptive themes, and chunk votes add further
  "also touching on" associations.
  - **Associations:** some secondary associations, from sections or from chunk votes, are
    relevant but minor (a passing mention), and some are wrong. On synthetic sets chunk votes
    raised recovery but also added wrong secondaries (D3c).
  - **Heterogeneous themes remain:** a theme can hold apparently unrelated conversations, and a
    large one can hold many small, individually meaningful topics from unrelated subjects. This
    looks like a residual cluster, but the cause has not been established. There is no
    "Other topics" handling yet (backlog: confidence-aware handling of weakly assigned
    conversations, `docs/d4.1-implementation-plan.md`).
  - **Rediscovery not shown to improve:** the owner's exploratory session found section-based
    discovery more interesting to explore, but did not show better discovery of forgotten
    conversations or unexpected connections than the conversation map. The individual effects
    of the adaptive themes and of chunk votes were not established separately.
  - **Size and memory:** above 8,000 sections (a provisional bound on the tree's memory, about
    256 MB, not a measured performance limit) the map groups whole conversations instead and
    says so. On a synthetic archive of 2,953 conversations and 7,103 sections, the first map
    after an index change took about 36 s to prepare in the background (about 8 s more than
    the earlier default), and the benchmark process peaked at 1.7–1.9 GB. Any index change
    recomputes the whole map.
  - **Section keys** are deterministic but change when segmentation changes; they are never
    stored or put in links.
- **Connections (knowledge graph, G1)** are built from related conversations and the map's
  themes, so they share their limits (below and above). Also:
  - **Connections limits:** at most six expanded conversations and about 40 nodes; the whole
    archive is the Graph page's landscape (below).
  - **Themes need the map:** the graph never prepares the map itself, so just after indexing
    or a restart it shows links without themes until the map has been prepared.
  - **First visits take time** (no longer blocking the app, G1c.1): the boilerplate check
    behind each link's passages scans the whole index the first time a conversation is used
    in an index state (remembered afterwards), and the first request after indexing or a
    restart loads the index. On the large synthetic archive (2,953 long conversations): a first
    visit a median 0.6–1.2 s (up to 3.4 s), one Expand a median 0.5 s (up to 3.1 s), the first
    request after a restart about 9–11 s; repeats about 10 ms. This runs in the related
    conversations' worker thread, so other pages stay responsive (longest server-thread block
    20–72 ms); pages show "Finding…" after 2 s and update themselves.
  - **Memory and queueing:** that worker keeps the index state's results (about 0.6–1.0 GB on
    that archive) until 10 minutes without a request, and handles requests one at a time; more
    than 32 waiting requests are refused ("couldn't be loaded"). While the map is being prepared,
    its worker holds its own copy as well; the combined memory of the two workers running at
    once has not been measured. The cold load and the one-at-a-time queue remain: many tabs
    opening first visits at once wait behind each other.
  - **Search by meaning is not moved:** its vector loading and preparation still run on the
    server thread, so the first search after indexing or a restart can still block other
    pages briefly (outside G1c.1's scope).
  - **"Finding…" not covered by e2e:** the waiting-then-updating path was checked by hand on a
    production build and by unit tests; the e2e archive is small enough to answer within 2 s,
    so no automated end-to-end test exercises it.
  - **Not evaluated in a controlled way:** whether it helps rediscover conversations better
    than the related list or search hasn't been measured; the owner's G1d session judged it
    usable but not the whole-archive view they wanted, which led to the landscape (G1e–G1f).
  - **No stated relationships:** every link is computed similarity or theme membership; a link
    you would make yourself can't be added.
- **Global graph (G1e) and the Graph page's landscape (G1f)** place every indexed conversation
  on one 2-d layout (UMAP of the related conversations' similarity) with the related
  conversations as its edges (`docs/spikes/g1-graph/g1e/`, `docs/spikes/g1-graph/g1f/`,
  synthetic archives):
  - **Positions are approximate:** about half of a conversation's nearest dots are not among its
    related conversations, cross-topic links are often drawn long, and a conversation on several
    subjects sits at its average, near one of them. Only edges are measured relationships.
  - **Not stable across imports:** every index change prepares a new layout; the same state
    gives the same picture, after a restart too. Theme colours aren't promised across changes.
  - **Cost:** preparing it takes about 10 s at 3,000 conversations and 42 s at 10,000 in a
    background worker (exact all-pairs similarity, quadratic); above 15,000 conversations no
    graph is prepared, above 12,000 the layout falls back to PCA (both provisional). Assembling
    the 10,000-conversation overview blocks the server for about 95 ms.
  - **Memory:** with the map being prepared at the same time, the process peaked at 2.0 GB
    (2,953 long conversations, real model) and 2.4 GB (10,000, synthetic). The graph worker's
    2,048 MB limit covers only its JavaScript heap (not typed-array buffers, native memory or
    the process as a whole); it stops a runaway layout but is not a memory budget.
  - **Depends on undocumented umap-js behaviour** for its start layout (pinned version,
    regression test, automatic fallback to UMAP's own start).
  - **Needs WebGL** for the drawing; without it (or if the drawing can't start) the page shows
    the list, which has the same conversations, selection and links but no picture.
  - **Colours:** only the eight largest themes have their own colour (more can't be told apart
    reliably); the others share one grey, so smaller themes are found through the region labels,
    the filter or the list. Theme colours and positions aren't kept across index changes yet.
  - **Region labels** mark where a theme is densest, one label per theme; a theme spread over
    several areas is labelled at one of them, and labels that would overlap are left out.
  - **Lines on demand only:** links are drawn for the conversation pointed at or selected, never
    all at once, so the overall link structure isn't visible as a picture.
  - **Title search only** on the page (the Search page searches the text); the search text and
    the theme filter aren't in the address (theme ids change with every index state).
  - **Browser measurements** were taken on one development machine's GPU (an Intel laptop GPU;
    see the G1f results), not with a software renderer, on phones or on real archives, and on
    synthetic archives whose subjects separate more cleanly than real conversations.
  - Measured only on synthetic archives, one with real-model vectors (2,953 conversations).
  - **Rediscovery not shown:** the owner's initial real-world session with the landscape was
    positive, but it was one person's subjective, exploratory judgement (the designer's), not a
    controlled comparison with the map, related lists or search.
- **Related conversations** use an experimental threshold (0.35) chosen on synthetic
  conversations embedded with the real model (`docs/spikes/graph/`): about 8% of links were
  wrong there, and about one in
  nine conversations with related ones got none. It is not yet checked on a real or a much
  larger archive, where the similarity scale may differ. Long conversations that drift between
  subjects are averaged into one vector and may match nothing.
- **Repeated text** (templates, boilerplate, a standard pasted prompt) is recognised by its
  text, ignoring case and spacing: it counts once in the averages, and text found in 10 or
  more conversations doesn't count toward their meaning (unless it is all a conversation has,
  so identical conversations still match). The cutoff of 10 is a heuristic, not tuned on real
  data. Reworded boilerplate isn't recognised this way;
  as an explaining passage it is still skipped when it is close enough (similarity 0.9) to
  copies in 3 or more unrelated conversations.
