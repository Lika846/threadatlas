# Using ThreadAtlas

A guide to each part of the app: the first run, indexing, search, the map, reading, related
conversations and deleting your data. Setup is in the [README](../README.md#installation); the
full list of limitations is in [limitations.md](limitations.md).

## Getting started in the app

The home page guides a first run in four steps that check themselves off from the archive's real
state, with one main action at a time:

1. **Get your ChatGPT export:** in ChatGPT, Settings → Data controls, then **Export** under
   *Export data*, and confirm. Unzip the file from the email and use `conversations.json`. See
   [OpenAI's export instructions](https://help.openai.com/en/articles/7260999-exporting-your-chatgpt-history-and-data).
2. **Import it** on the Import page.
3. **Index for meaning.** If the local model isn't installed (or its files don't match), the
   home page and the Import page say so and show the one command, `npm run model:fetch`, with
   a copy button.
4. **Explore:** the map, the graph, search and all conversations.

It also serves returning users:
- **Partly indexed:** continue indexing; what is ready can already be explored.
- **A new import waiting:** indexing comes back as the next step.
- **Everything indexed:** **Open the mind map** is the main action, with **Open the landscape** beside it.

After an import, the Import page links straight to indexing. Its **Last import** section shows an
import that is still running as **Import in progress** and updates itself until it finishes; an
import that stopped because the app was closed or restarted says so, and the next import marks it
interrupted.

## The semantic model

Semantic retrieval uses `multilingual-e5-small` (MIT; see the README's *Licence and credits*) at a pinned revision, run locally
with ONNX Runtime in a worker thread (ADR 0002). The app never downloads it. Install it
explicitly:

```bash
npm run model:fetch                      # from huggingface.co, pinned revision
npm run model:fetch -- --from <dir>      # or copy from a local folder (offline)
```

- **Files:** the four model files (135.4 MB) go to `data/models/multilingual-e5-small/`
  (git-ignored). Set `THREADATLAS_MODEL_DIR=/absolute/path` to use another folder.
- **Verification:** each file is checked against the size and SHA-256 in
  `src/lib/semantic/model-manifest.ts` before it is moved into place, and again when the
  model is loaded. A mismatch is refused.
- **No network afterwards:** loading the model, chunking and embedding make no network
  requests.
- **Optional:** without the model ThreadAtlas works exactly as before; the Import page shows
  how to install it. It is used only when you index and search by meaning.
- **Where it runs:** in a separate Node process that ThreadAtlas starts for an indexing
  run and that exits when the run ends. The Next.js server itself never loads ONNX
  Runtime, so a crash of the model's native code cannot take the app down.

## Indexing for meaning

The index core is in `src/lib/semantic/index/` (design:
`docs/m5.1b-semantic-index-design.md`). It adds three tables (migration
`20261111120000_semantic_index`, additive only; run `npm run db:deploy` after pulling):

- `EmbeddingIndex`: one row (`id = 'main'`) with the model configuration, an epoch and
  counters; no imported data. Created at the first indexing run, kept by delete-all.
- `EmbeddingStatus`: one row per conversation (`pending`, `running`, `indexed` or
  `failed`), kept after success.
- `EmbeddingChunk`: one int8 vector (388 bytes) per chunk with its message id and
  character offsets. **No message text is stored**; a chunk's text is always read from
  the message.

What already happens in this version:

- **Import:** every conversation that an import adds or replaces is queued for indexing
  in the same transaction, and its old vectors are deleted (unchanged, older and flagged
  copies change nothing).
- **Delete all imported data** also deletes every vector and status row and checks that
  none remain.

Indexing from **Import → Semantic index** (below the import form, so it is the next step after an import):

- **Manual only.** Nothing is indexed until you press **Start indexing**: not at startup,
  not after an import, not after *Retry failed*. The model must be installed
  (`npm run model:fetch`); the page says so if it is not.
- **Start / Resume:** indexes every conversation that is not indexed yet, one at a time,
  in a separate inference process (about 0.8 GB of memory while it runs, all returned
  when it ends). The panel shows indexed, waiting, in-progress and failed counts and
  refreshes every 2 seconds while the page is open. Leaving or reloading the page does not
  stop the run. One run at a time per database: a second ThreadAtlas process is told that
  another one is indexing. When everything is indexed, the button is hidden and the status
  says so; it comes back by itself when an import adds conversations. When something blocks
  indexing (no model, another process indexing), the button stays visible but disabled and
  the status says why.
- **Pause:** stops after the current batch (well under a second). The conversation in
  progress goes back to the queue; nothing partial is stored.
- **Retry failed:** gives conversations that failed three times (or were too large) three
  new attempts at the next Start.
- **Stopping ThreadAtlas while indexing** (Ctrl-C, or the default SIGTERM of a service
  manager) is safe: the conversation in progress returns to the queue without using up an
  attempt, and the inference process finishes its batch and exits. If ThreadAtlas is
  killed instead (SIGKILL, a crash), the Import page shows *interrupted* and the next Start
  continues; that conversation's attempt is counted.
- **Failures:** a conversation that makes the inference process crash, or hang for two
  minutes, fails that run; after three runs it is marked failed and later runs skip it.
  The app and keyword search keep working throughout.
- Imports and *Delete all imported data* can run during indexing: a replaced or deleted
  conversation's vectors are never stored or kept.

Limitations:

- A conversation with more than 20,000 chunks (about 1.3 million tokens), or a single
  message over 1,000,000 characters, is never indexed semantically
  (`CONVERSATION_TOO_LARGE`); keyword search still finds it.
- Vectors replaced by a re-import are deleted without `secure_delete`; their bytes can
  remain in free database pages until the next *Delete all imported data* (the same as
  replaced message text).
- Only one indexing process per database (an indexer lock next to the database file,
  `<database>.index-lock`, empty, mode 0600).

## Searching

Search has two modes:

- **By meaning** (the default once conversations are indexed on the Import page): finds
  conversations about what you describe, in any language, even when they use other words.
  - **Ranking:** conversations that also contain every word you typed rank higher. This
    is reciprocal rank fusion with the exact-word results, used only when those words
    match (ADR 0002 decision 7).
  - **Generic passages count for less:** a passage's score is reduced by half its average
    similarity to about 150 everyday subjects, so text that resembles everything a little (template
    advice, an essay paragraph, a riddle) doesn't crowd out real matches. Measured on synthetic
    sets: nDCG@10 0.840 → 0.852, 0.828 → 0.866 and 0.556 → 0.596 (`docs/spikes/search-v3/`).
  - **Results:** the close matches first: conversations whose similarity is within 0.03 of
    the best match, and every conversation that contains all your words. The rest, up to 50
    in total, stays in the same ranking under **Other results**, which opens on the same page
    without searching again. Each result shows the passage that matched, links to its
    message, and says how it was found ("Found by meaning", "Matches your words" or both).
  - **Passages as plain text:** in search results and under **Why related?**, Markdown
    syntax that can't mean anything else (code-fence lines, `##` heading marks, `**bold**`
    and `*emphasis*` asterisks, `[links](https://…)`) is left out. Code, inline `code`,
    identifiers such as `snake_case` or `__init__`, and maths such as `2*3*4` stay as
    written, and anything ambiguous is left as it is. The stored messages are unchanged.
  - **Closest, not matching:** the heading says **Closest in meaning**, because a search by
    meaning always lists the conversations nearest to your words, even when none of them is
    really about them (a nonsense query still gets results). Check the passages. How to show
    the strength of a match is still being studied (roadmap R4); there are no confidence
    percentages.
  - **The cutoff:** on the synthetic research sets, close matches hold 80–91% of the relevant
    conversations among about 3–6 results. A broad query can leave many conversations within
    the margin.
  - **When it can't run** (the model is not installed, nothing is indexed yet, or the
    index was built with another model), the page uses exact words and says why. When
    some conversations are not indexed yet, it says how many: they appear only when the
    exact words match.
  - **The model:** the first search after a pause loads the model into a separate process
    (a few seconds; about 0.8 GB). It stays loaded while you search and exits after 5
    minutes without a search. Later searches take milliseconds.
  - **Privacy:** the query is embedded locally and is never logged.
- **Exact words** (keyword search, below), unchanged.

**Exact words** looks through conversation titles and the messages each conversation shows.
Every word must match; use `"quotes"` for an exact phrase and `*` after the last word
for words that start with it (at least two letters first). Matching ignores case and
accents. Each result shows where the words were found, with the matches highlighted, and
which message matched best ("Best match: message 1,351"). Opening it scrolls to that
message and outlines it, also after Back and Forward. Search needs JavaScript.

**What happens to what you type.** ThreadAtlas does not intentionally persist, log or put
your search terms in URLs:

- They are sent to the local server in the body of a POST request, never in the address,
  so they are not in your browser history or bookmarks. The search box asks the browser
  not to remember entries (`autocomplete="off"`).
- The page keeps the last query and page number in memory only, so Back from a
  conversation can run the search again. A reload forgets them. Nothing is written to
  cookies, localStorage, sessionStorage or IndexedDB.
- The server does not log queries or results. `next dev` would normally print every
  Server Action call with its arguments; this is turned off in `next.config.ts` and
  checked by a test that reads the dev server's output.
- Responses are sent with `Cache-Control: no-store`.

This is not a guarantee that search terms can't be seen anywhere: they are visible, like
any request, in the browser's developer tools and in the request body sent to the local
server.

## Mind map

**Mind map** (in the main navigation) groups your conversations by similar meaning into **themes**
and, within them, **topics**, using the vectors the semantic index already stored. Nothing is
sent anywhere, nothing is stored, and no model runs.

- **Three panels** (wide screens):
  - **Themes:** a list of every theme. The selected theme opens to its topics, and **Also in this
    theme** lists its conversations that belong to no topic. **Other** and **Not grouped yet**
    are at the end.
  - **The map:** your conversations in the centre, the themes around them, and the selected
    theme's topics beside it (up to 12, then a link to the rest).
  - **The selection's conversations:** the first 50, then **Show all**.
- **Selecting:** click a theme or topic in the list or on the map. Both always show the same
  thing, and the selection is in the address (`/map?theme=…&topic=…`), so Back, reload and
  bookmarks keep it. Drag to pan, scroll or pinch to zoom; the controls zoom or fit the whole map.
  Opening, closing or changing a theme moves no theme on the map. The view moves only when
  the selected theme and its topics are not already in view, as little as possible, and never
  zooms out so far that labels become unreadable. A theme with more topics than fit is shown from
  the top; drag, or Tab through its topics, to reach the rest.
- **Keyboard and screen readers:**
  - Every theme and topic is a link: Tab moves through them in reading order, and Enter selects.
  - The map has no other focus stops, and a focused item out of view is brought into view.
  - The side panel announces what it shows.
  - With reduced motion, the view changes without animation.
- **Phones and 200% zoom:** the list comes first. Selecting shows that theme's or topic's
  conversations, and **Mind map** shows the drawing. Everything works without JavaScript except the drawing.
- **Group by: Sections or Whole conversations.** At the top of the map:
  - **Sections** (the default, `/map`; ADR 0003): each conversation is cut into topical
    sections where its subject changes, and the sections are grouped. A long conversation that
    moves between subjects can then be found through several themes:
    - a theme lists the conversations **mainly about** it, then those that **also touch on** it,
      each with a link to its main theme;
    - **Also in** links lead to a conversation's other themes;
    - **Go to the part on this theme** opens the conversation at the start of that part (the
      whole conversation is on the page; its title opens it from the top);
    - a theme that conversations only touch on is listed too;
    - **Related themes** (and, on the map, dashed lines from the selected theme) show the few
      themes that share the most conversations with it.
  - **Whole conversations** (`/map?method=conversations`): each conversation is one unit and is
    listed under one theme.

  The choice is kept in every link on the map, so it stays while you select themes and topics,
  and Back and reload restore it; the **Mind map** link at the top of every page opens the default.
- **How groups are made:**
  - **Language factored out:** each message's language is detected (English, Norwegian and
    Russian are recognised; other text counts as "other"). Each language's average vector is
    subtracted from that language's passages, so conversations on one subject in different
    languages can meet. Without it, groups split by language first.
  - **Sections:** a conversation is cut at turn boundaries where the similarity of the passages
    before and after dips; a focused conversation stays whole.
  - **One tree, cut twice:** the most similar sections (or conversations) are joined first
    (average-linkage hierarchical clustering).
    - **Topics:** the joining stops at the smallest distance between 0.65 and 0.85 that leaves at
      most 15% of them on their own.
    - **Themes:** a coarser cut of the same tree, at most 15 themes, so every topic is inside one
      theme. When grouping sections, only splits that leave at least 2.5% of the sections on
      each side count towards the 15 (the adaptive cut), so small pieces don't use up themes.
    - **Other:** conversations close to no other.
    - Titles are not used for grouping.
  - **Main theme and touching on (sections):** a conversation's main theme holds most of its
    passages. It also touches on a theme when one of its sections falls there, or when enough of
    its passages are individually close to that theme (chunk votes).
  - **Names** (both groupings):
    - A theme takes the nearest of about 30 broad subject names ("Food and cooking") when it fits
      clearly, matched by the local model; two themes can share a broad name. A more specific
      name is added ("Pets and animals: Cats") only when most of the theme agrees with it.
    - A theme whose two parts clearly fit different subjects is named **Mixed: X · Y**.
    - When no name fits clearly, the theme is named by its title words or a typical title.
      Such a name can describe only part of the theme.
    - A topic shows the titles of its two most typical conversations.
  - **Chosen on synthetic sets** (`docs/spikes/mindmap/v3/`, `docs/spikes/d2-sections/`,
    `docs/spikes/d3d-hierarchy/`, `docs/spikes/d3c-associations/`,
    `docs/spikes/d4.1d1-naming/`), then compared in one person's exploratory use of a real
    archive (`docs/evaluation.md`).
- **Speed:** the grouping is prepared in a worker thread, in the background when indexing
  finishes (the section map; the whole-conversation map too once you have used it), and kept
  in memory until the semantic index, a title or the grouping settings change, so the rest of
  the app stays responsive. Measured on the development Mac with 2,953 long synthetic
  conversations (7,103 sections):
  - **Grouping by sections:** about 36 s to prepare; other requests answered within a few
    milliseconds meanwhile.
  - **Grouping whole conversations:** about 12 s.
  - **Every later visit:** a few milliseconds to tens of milliseconds.
  - While the grouping is being prepared, the map page shows **Preparing the map…**.
- **k-means baseline:** on the whole-conversation map, **Compare with the k-means baseline**
  (`/map?method=kmeans`) shows the earlier one-level grouping (about √n groups, at most 12,
  without the language correction), for comparison.
- **When sections can't be grouped:** above 8,000 sections, or if their grouping can't be
  computed, the map groups whole conversations instead and says why on every page until it can
  (a failed attempt is retried after a few minutes or once the index changes). **Sections**
  stays selected, so the map returns to it on its own.
- **The groups are a rough guide, not categories.** They can mix subjects and can change after
  you import or index more conversations. Conversations that aren't indexed yet are listed under
  **Not grouped yet**; index them on the Import page.

## Reading a conversation

- **Your messages** are shown exactly as you typed them, in a tinted block.
- **Assistant messages** are shown as formatted reading text: headings, lists, tables, code
  blocks, emphasis and links, rendered from their Markdown by a small renderer in ThreadAtlas (see *Markdown support* below).
  - Raw HTML in a message stays visible as text and is never interpreted.
  - Links work only for `http`, `https` and `mailto` addresses and open in a new tab
    without sending a referrer. Anything else, including relative links, is shown as text.
  - Images are never loaded; they appear as **[Image: …]**, so opening a conversation never
    makes the browser fetch anything.
  - Very long messages (over 100,000 characters) are shown as plain text.
- **Code and tool output** keep their exact text.
- **Related conversations:** on wide screens they sit in a column beside the conversation. On
  phones, and for screen readers and the keyboard, the conversation comes first, with a link to
  them near the top.

### Markdown support

The renderer (`src/lib/markdown/parse.ts`) covers what chat assistants usually write. Anything it
doesn't support is shown as the text that was written, never as HTML.

| Supported | Not supported (shown as text) |
| --- | --- |
| Headings (`#` to `######`), shown below the message's own heading | Setext headings (underlined with `===`) |
| Paragraphs; a single line break is kept, as in chat | Indented code blocks (4 spaces) |
| Fenced code blocks (``` or ~~~) with a language label, also inside list items | Raw HTML, including `<br>` and `<details>` |
| Bullet and numbered lists, nested by indentation, with a start number | HTML entities (`&amp;` is shown as typed) |
| Block quotes, horizontal rules | Reference-style links and footnotes |
| Pipe tables with alignment; inline formatting and code in cells; `\|` for a pipe | Task-list checkboxes, maths (`$…$`) |
| Bold, italic, both nested, strikethrough, inline code, backslash escapes | Images: shown as **[Image: alt text]**, never loaded |
| Links, `<autolinks>` and bare `http(s)://` URLs, to `http`, `https` and `mailto` only | Other link targets (`javascript:`, `data:`, relative links…): their text only |

- **Safety:** the parser produces a tree that is rendered as React elements; nothing is ever
  inserted as HTML. A link's text never contains another link. Links open in a new tab with
  `noopener noreferrer` and no referrer.
- **Bounded work:** parsing takes linear time in the message's length (the worst inputs found in
  review are timed by the tests), and messages over 100,000 characters are shown as plain text.
- **Tests:** `src/lib/markdown/parse.test.ts` (syntax, about 20 hostile URL forms, timing) and
  `src/components/markdown.test.tsx` (hostile messages and 2,000 random ones rendered to HTML).

## Related conversations

Each conversation page has a **Related conversations** section: up to five conversations
close to it in meaning, most similar first, with links. It is experimental and computed from
the semantic index; nothing is stored, sent anywhere or run through a model.

- **What the count counts:** these are the conversation's **own** closest conversations (at
  most five). Other conversations may list it among theirs: the landscape's panel counts both
  directions ("5 in this conversation's related list, 6 more list it among theirs"), and
  Connections counts the conversations in its drawing, the focus included.
- **How:** the same language-corrected conversation vectors as the map (so
  conversations on one subject in different languages can be related), compared by cosine
  similarity. Only conversations at or above 0.35 are listed, so a conversation close to no
  other shows **No close conversations**; there are no forced matches.
- **Why related?** For most links, a disclosure shows one passage from each conversation that
  explains the link, as plain text, each linked to its message. A passage is chosen for being
  close to both conversations. Boilerplate (a passage repeated in 3 or more unrelated
  conversations, such as "I hope this helps! Let me know if…") is never shown. When no passage
  is informative, the link is listed without one.
- **States:** before indexing, and for a conversation that isn't indexed yet (or has no text),
  the section says so and links to the Import page. It works without JavaScript.
- **Speed:** the vectors are prepared once per index state (the same pass as the experimental
  topics, including reading the message text for language detection) and kept in memory; each
  page then takes a few milliseconds.

## Graph: Landscape

**Graph**, in the main navigation, opens the **Landscape**, which places every indexed conversation by meaning: nearby
dots are usually about similar things, colours are the mind map's themes, and lines appear for the
conversation you point at or select. It is prepared in the background from the semantic index;
nothing is sent anywhere or run through a model.

- **Reading it:** only the **lines** are measured relationships: each is a related-conversations
  link (cosine similarity of at least 0.35, among a conversation's five closest). **Position is
  approximate**: a 2-d picture of a many-dimensional space, so about half of a dot's nearest
  dots are not among its related conversations, gaps between groups are not distances, and a
  conversation on several subjects sits between them. Similarity is a reason to look, never a
  stated, causal or dependent relationship.
- **Moving around:** drag to pan, scroll or pinch to zoom, or use **+**, **−** and the fit
  button. With the landscape focused: arrow keys pan, **+**/**−** zoom, **0** fits everything
  and **Escape** clears the selection. Titles appear as you zoom in; theme names float over the
  areas where a theme's conversations are densest at the overview (a label, not a border:
  themes overlap and spread). Nothing you do moves a dot.
- **Finding a conversation:** type part of a title in **Find a conversation by title**; choosing
  one selects it and frames it with the conversations linked to it. (Searching the text is the
  Search page's job.) **Show in the landscape** on a conversation page and in the mind map's selected
  conversation opens the landscape with that conversation selected.
- **A selected conversation:** the panel shows its **Related conversations**, most similar
  first, with a line saying how many are in its own related list and how many more list it among
  theirs; each with the score and where it comes from (in this conversation's related list, in
  the other's, or in both). **Why related?** finds one passage from each side that explains it (computed only then), each
  linked to its message. It also shows the theme the conversation is mainly about and the
  themes it touches on, each with a link to its part, and the links **Open conversation**,
  **Explore connections** (Connections, below) and **Show on the mind map**. A conversation
  without links says so: its position alone is not a relationship.
- **Themes:** the eight largest themes have their own colour; the others share one grey, and
  conversations without a theme are a lighter grey. Names never rely on colour alone: the
  region labels, the panel and the list carry them. Tick themes in the panel to show only their
  conversations (those that touch on a ticked theme are drawn a little smaller); **Colour by
  theme** switches the colours off. Positions don't change.
- **The list:** **List** shows the same conversations as text, with their theme and number of
  links, 50 at a time, filtered by the title search and the ticked themes. It is the accessible
  equivalent of the drawing, and what the page shows when the browser has no WebGL.
- **Waiting and limits:** the first visit after indexing or a restart prepares the landscape in
  the background (about 15 seconds at 3,000 conversations and a minute at 10,000 on the
  development machine) and the page says what it is doing; afterwards it opens in under a
  second until the index changes. If the index changes while the page is open, it says so and offers to
  reload. Above 15,000 conversations there is no landscape yet. Themes appear once the mind map has
  been prepared (the page says so meanwhile, and adds them when they are ready). The layout
  isn't kept across imports yet: each index change gives a new (deterministic) picture.
- **The address** keeps the selected conversation and the list view (`/graph?conversation=…`),
  never a title.

## Graph: Connections

**Explore connections**, under a conversation's related conversations and in the landscape's panel, opens
its **Connections**: the conversation, its related conversations, and the themes they belong to,
as a list and, on wide screens, a drawing beside it. The count above it is the conversations
shown, this one included. The mind map stays the place for an overview;
connections follow links from one conversation across themes, languages and topics.

- **Expand** a conversation to add the conversations similar to *it*, which may not be similar
  to the one you started from. **Collapse** removes what an expansion added; **Make this the
  focus** starts again from that conversation. At most six conversations can be expanded at
  once, and the graph stays under about 40 nodes; beyond that, make a conversation the focus to
  explore from there.
- **Why related?** Each link shows its similarity score and, for most links, one passage from
  each conversation that explains it, linked to its message (as in Related conversations). The
  similarity is computed, not stated: it is a reason to look, never a claim that two
  conversations are about the same thing.
- **Themes:** each conversation shows the theme it is mainly about; the focus and expanded
  conversations also show the themes they touch on, with a link to the part on each. A link
  between conversations mainly about different themes is marked (and drawn thicker). **Hide
  themes** removes them from the drawing and the list. Each theme links to the mind map with the
  conversation selected.
- **The drawing:** dashed lines are similarity, with the score; dotted lines are theme
  membership (thicker for the main theme). Solid lines are kept for stated relationships, which
  ThreadAtlas doesn't have yet. Every node is a link to its entry in the list, where the
  passages and actions are; positions don't move when you expand another conversation.
- **Mind map and conversation:** **Show on the mind map** (on the conversation page and in the
  graph views) opens the mind map with the conversation selected: its main theme is shown, the
  conversation is marked in the list, and **Explore connections** leads back. Mind map rows have no
  extra controls; **Clear** removes the selection.
- **Back to the landscape:** **Show in the landscape** opens the Graph page with the focus
  conversation selected, where it was.
- **Everything is in the address:** Back, reload and bookmarks restore the graph, including what
  is expanded. Only conversation ids appear in it, never titles.
- **Phones and 200% zoom:** the list comes first, with the drawing one tap away. The list works
  with a keyboard, a screen reader and without JavaScript.
- **Themes not shown yet:** themes come from the mind map, and Connections never prepares the
  mind map itself. Just after indexing or a restart, it shows related conversations at once and
  says themes are still being prepared (or that opening the mind map prepares them).
- **Speed:** the first time a conversation's connections are worked out in an index state,
  checking its passages for boilerplate takes time: on a large synthetic archive of long
  conversations (about 3,000), usually under a second and up to a few seconds per conversation
  expanded, and about 10 seconds for the first request after indexing or a restart. This runs
  in the background, so the rest of the app stays responsive: after 2 seconds the page shows
  **Finding connections…** and updates itself when they're ready (without JavaScript, use
  **Check again**). Afterwards everything is remembered until the index changes, and the same
  graph takes milliseconds. Related conversations on the conversation page work the same way.
  Nothing is stored.

## Deleting your data

Settings → **Delete all imported data** removes every imported conversation, message and
import record from the local database (`data/threadatlas.db`). Type `DELETE` to confirm;
it cannot be undone. Your original export file is not touched.

The deletion happens in one transaction: either everything is deleted or nothing is. The
search index is emptied in the same transaction.
Then the database file is compacted (SQLite `VACUUM`, with `secure_delete` on during the
deletion), so that deleted text does not stay in it. The page says separately whether
the records were deleted and whether that cleanup finished and passed its checks. If
cleanup was interrupted (for example, the app was closed), use **Finish storage
cleanup**: it never deletes records and is safe to repeat.

This cleanup is **best effort**. It cannot erase copies the operating system or disk may
keep: unlinked journal or temporary-file blocks, APFS snapshots, SSD blocks, and backups
such as Time Machine. For stronger protection, use FileVault, and delete the database file
itself (`data/threadatlas.db` and its `-journal` file, with the app stopped) if you need
the data gone from the disk. Details: [import-format.md](import-format.md), *Deleting imported data*.
