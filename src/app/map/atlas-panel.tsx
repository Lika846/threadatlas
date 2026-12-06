import Link from "next/link";
import { displayTitle, formatEpochSeconds, isoFromEpochSeconds } from "@/lib/conversations/display";
import type { Atlas } from "@/lib/semantic/topics/atlas";
import { atlasHref, baseOf, PANEL_LIMIT, selectionConversations, topicName, type AtlasParams, type SectionDetails, type Selection, type ThemeRef } from "@/lib/semantic/topics/atlas-view";
import type { TopicConversation } from "@/lib/semantic/topics/topics";
import { graphHref } from "@/lib/semantic/graph/graph-params";
import { landscapeHref } from "@/lib/semantic/graph/landscape";
import { LINK, MUTED, NOTE } from "@/components/styles";

/**
 * The selected theme's or topic's conversations, next to the map (phase 2), with a way back up.
 * Server-rendered from the URL. A polite status line says what is shown, so a selection made in
 * the map or the outline is announced. Titles are imported text, rendered as text.
 *
 * On the section map (D4.1c, `details`), a conversation can belong to several themes:
 * - the theme's conversations are those **mainly about it** (its primary theme);
 * - **Also touching on this theme** lists conversations mainly about another theme with a part on
 *   this one, each with its main theme;
 * - every conversation listed links to its other themes (**Also in**), and to the start of its
 *   part on this theme when that isn't the beginning (**Go to the part on this theme**); its
 *   title always opens the whole conversation;
 * - **Related themes** share the most conversations with this one.
 * Weights and similarity scores are not shown; only conversation counts are.
 */

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** Section map: the conversation-level links and the link to each part, by `partHref` (conversation id). */
export type PanelDetails = SectionDetails & { partHref: ReadonlyMap<string, string> };

function heading(s: Selection): { title: string; parent: { label: string; href: (p: AtlasParams) => string } | null } {
  switch (s.kind) {
    case "theme":
      return { title: s.theme.name, parent: null };
    case "topic":
      return { title: topicName(s.topic), parent: { label: s.theme.name, href: (p) => atlasHref({ ...baseOf(p), theme: s.theme.id }) } };
    case "loose":
      return { title: `Also in ${s.theme.name}`, parent: { label: s.theme.name, href: (p) => atlasHref({ ...baseOf(p), theme: s.theme.id }) } };
    case "other":
      return { title: "Other", parent: null };
    case "ungrouped":
      return { title: "Not grouped yet", parent: null };
    default:
      return { title: "All themes", parent: null };
  }
}

function status(atlas: Pick<Atlas, "total" | "themes">, s: Selection, conversations: number, details: PanelDetails | null): string {
  const topics = atlas.themes.reduce((n, t) => n + t.topics.length, 0);
  if (s.kind === "none") return `${plural(atlas.total, "conversation", "conversations")} in ${plural(atlas.themes.length, "theme", "themes")}${topics > 0 ? ` and ${plural(topics, "topic", "topics")}` : ""}.`;
  if (s.kind === "theme" && details) {
    const also = details.secondary.length;
    if (conversations === 0) return `No conversation is mainly about this theme; ${plural(also, "conversation touches", "conversations touch")} on it.`;
    const main = `${plural(conversations, "conversation", "conversations")} mainly about this theme${s.theme.topics.length > 0 ? `, in ${plural(s.theme.topics.length, "topic", "topics")}` : ""}`;
    return also > 0 ? `${main}, and ${also.toLocaleString("en-US")} more ${also === 1 ? "touches" : "touch"} on it.` : `${main}.`;
  }
  if (s.kind === "theme" && s.theme.topics.length > 0) return `${plural(conversations, "conversation", "conversations")} in ${plural(s.theme.topics.length, "topic", "topics")}.`;
  return `${plural(conversations, "conversation", "conversations")}.`;
}

function ThemeLinks({ themes, params, keep = null }: { themes: readonly ThemeRef[]; params: AtlasParams; keep?: string | null }) {
  // `keep`: a selected conversation that stays selected in the theme it links to.
  return themes.map((t, i) => (
    <span key={t.id}>
      {i > 0 && ", "}
      <Link href={atlasHref({ ...baseOf(params), theme: t.id, conversation: keep })} scroll={false} className={LINK}>
        {t.name}
      </Link>
    </span>
  ));
}

/** The conversation selected by `?conversation=` (G1), with its themes. */
export type PickedConversation = { conversation: TopicConversation; main: ThemeRef | null; also: readonly ThemeRef[] };

/**
 * The selected conversation (G1): set by "Show on the mind map" on the conversation page and in the
 * knowledge graph. It leads to the knowledge graph from the map, so no list row needs a control
 * of its own.
 */
function SelectedConversation({ picked, params }: { picked: PickedConversation; params: AtlasParams }) {
  const { conversation: c, main, also } = picked;
  const title = displayTitle(c.title);
  return (
    <section aria-labelledby="selected-conversation-title" className={`mb-4 ${NOTE.info}`} data-testid="selected-conversation">
      <h2 id="selected-conversation-title" className="text-sm font-semibold">
        Selected conversation
      </h2>
      <p className="mt-1 break-words">
        <Link href={`/conversations/${encodeURIComponent(c.id)}`} className={LINK}>
          {title}
        </Link>
      </p>
      {main && (
        <p className={MUTED}>
          Mainly about <ThemeLinks themes={[main]} params={params} keep={c.id} />
          {also.length > 0 && (
            <>
              ; also in <ThemeLinks themes={also} params={params} keep={c.id} />
            </>
          )}
        </p>
      )}
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <Link href={graphHref({ focus: c.id })} className={LINK} aria-label={`Explore connections: ${title}`}>
          Explore connections
        </Link>
        <Link href={landscapeHref({ conversation: c.id })} className={LINK} aria-label={`Show in the landscape: ${title}`}>
          Show in the landscape
        </Link>
        <Link href={atlasHref({ ...params, conversation: null })} scroll={false} className={LINK} aria-label="Clear the selected conversation">
          Clear
        </Link>
      </p>
    </section>
  );
}

function ConversationItem({ c, params, details, picked = false }: { c: TopicConversation; params: AtlasParams; details: PanelDetails | null; picked?: boolean }) {
  const updated = formatEpochSeconds(c.updatedAtSec);
  const main = details?.mainTheme.get(c.id);
  const also = details?.alsoIn.get(c.id);
  const part = details?.partHref.get(c.id);
  const title = displayTitle(c.title);
  return (
    <li className={picked ? "-mx-2 rounded-md bg-blue-50 px-2 py-1 break-words dark:bg-blue-950" : "break-words"} aria-current={picked ? "true" : undefined} data-picked={picked ? "" : undefined}>
      <Link href={`/conversations/${encodeURIComponent(c.id)}`} className={LINK}>
        {title}
      </Link>
      {updated && (
        <span className={`block ${MUTED}`}>
          <time dateTime={isoFromEpochSeconds(c.updatedAtSec)}>{updated}</time>
        </span>
      )}
      {main && (
        <span className={`block ${MUTED}`} data-testid="main-theme">
          Mainly about <ThemeLinks themes={[main]} params={params} />
        </span>
      )}
      {also && (
        <span className={`block ${MUTED}`} data-testid="also-in">
          Also in <ThemeLinks themes={also} params={params} />
        </span>
      )}
      {part && (
        <span className="block text-sm">
          <Link href={part} className={LINK} aria-label={`Go to the part on this theme: ${title}`}>
            Go to the part on this theme
          </Link>
        </span>
      )}
    </li>
  );
}

export function AtlasPanel({
  atlas,
  params,
  selection,
  details = null,
  picked = null,
}: {
  atlas: Pick<Atlas, "method" | "total" | "themes" | "other" | "ungrouped">;
  params: AtlasParams;
  selection: Selection;
  details?: PanelDetails | null;
  picked?: PickedConversation | null;
}) {
  const { title, parent } = heading(selection);
  const conversations = selectionConversations(atlas, selection);
  const shown = params.all ? conversations : conversations.slice(0, PANEL_LIMIT);
  const secondary = details?.secondary ?? [];
  const secondaryShown = params.all ? secondary : secondary.slice(0, PANEL_LIMIT);
  const home = atlasHref(baseOf(params));
  const sectionTheme = details !== null && selection.kind === "theme";
  return (
    <section aria-labelledby="atlas-panel-title" data-testid="atlas-panel">
      {picked && <SelectedConversation picked={picked} params={params} />}
      <nav aria-label="Map breadcrumb" className={MUTED}>
        <ol className="flex flex-wrap gap-x-1">
          <li>
            {selection.kind === "none" ? (
              <span>All themes</span>
            ) : (
              <Link href={home} scroll={false} className={LINK}>
                All themes
              </Link>
            )}
          </li>
          {parent && (
            <li>
              <span aria-hidden="true">› </span>
              <Link href={parent.href(params)} scroll={false} className={LINK}>
                {parent.label}
              </Link>
            </li>
          )}
        </ol>
      </nav>
      <h2 id="atlas-panel-title" className="mt-2 text-lg font-semibold break-words">
        {title}
      </h2>
      <p role="status" aria-live="polite" className={MUTED}>
        {status(atlas, selection, conversations.length, details)}
      </p>

      {selection.kind === "none" ? (
        <p className={`mt-3 ${MUTED}`}>Select a theme on the mind map or in the list to see its topics and conversations.</p>
      ) : (
        <>
          {selection.kind === "theme" && selection.theme.topics.length > 0 && (
            <>
              <h3 className="mt-4 text-sm font-semibold">Topics</h3>
              <ul className="mt-1 space-y-1">
                {selection.theme.topics.map((p) => (
                  <li key={p.id} className="text-sm break-words">
                    <Link href={atlasHref({ ...baseOf(params), theme: selection.theme.id, topic: p.id })} scroll={false} className={LINK}>
                      {topicName(p)}
                    </Link>{" "}
                    <span className={MUTED}>({p.conversations.length.toLocaleString("en-US")})</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {selection.kind === "theme" && (selection.theme.topics.length > 0 || sectionTheme) && shown.length > 0 && (
            <h3 className="mt-4 text-sm font-semibold">{sectionTheme ? "Mainly about this theme" : "Most typical conversations"}</h3>
          )}
          {shown.length > 0 && (
            <ol className="mt-2 space-y-2" aria-label="Conversations">
              {shown.map((c) => (
                <ConversationItem key={c.id} c={c} params={params} details={details} picked={picked?.conversation.id === c.id} />
              ))}
            </ol>
          )}
          {secondaryShown.length > 0 && (
            <>
              <h3 id="atlas-also-title" className="mt-4 text-sm font-semibold">
                Also touching on this theme
              </h3>
              <p className={MUTED}>Mainly about another theme, with a part on this one.</p>
              <ol className="mt-2 space-y-2" aria-labelledby="atlas-also-title" data-testid="atlas-secondary">
                {secondaryShown.map((c) => (
                  <ConversationItem key={c.id} c={c} params={params} details={details} picked={picked?.conversation.id === c.id} />
                ))}
              </ol>
            </>
          )}
          {(conversations.length > shown.length || secondary.length > secondaryShown.length) && (
            <p className="mt-3 text-sm">
              <Link href={atlasHref({ ...params, all: true })} scroll={false} className={LINK}>
                Show all {(conversations.length + secondary.length).toLocaleString("en-US")}
              </Link>
            </p>
          )}
          {sectionTheme && details.related.length > 0 && (
            <>
              <h3 className="mt-4 text-sm font-semibold">Related themes</h3>
              <p className={MUTED}>Themes that share conversations with this one.</p>
              <ul className="mt-1 space-y-1" aria-label="Related themes">
                {details.related.map((r) => (
                  <li key={r.theme.id} className="text-sm break-words">
                    <ThemeLinks themes={[r.theme]} params={params} /> <span className={MUTED}>({plural(r.shared, "shared conversation", "shared conversations")})</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
