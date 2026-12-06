import Link from "next/link";
import { displayTitle, formatEpochSeconds, isoFromEpochSeconds } from "@/lib/conversations/display";
import { plainPassage } from "@/lib/conversations/plain-passage";
import { collapseOpen, GRAPH_LIMITS, type Graph, type GraphConversation, type MembershipEdge, type Passage, type SimilarEdge } from "@/lib/semantic/graph/assemble";
import { conversationAnchor, themeAnchor } from "@/lib/semantic/graph/drawing";
import { graphHref, type GraphParams } from "@/lib/semantic/graph/graph-params";
import { targetKey } from "@/lib/semantic/topics/message-links";
import { atlasHref } from "@/lib/semantic/topics/atlas-view";
import { FOCUS, LINK, MUTED } from "@/components/styles";

/**
 * The knowledge graph as a list (G1): the drawing's accessible equivalent, and what small
 * screens show first. Everything the drawing shows is here, with what it can't show: the
 * passages behind each link, and the actions. Server-rendered: native links and disclosure
 * widgets, so it works with a keyboard, a screen reader and without JavaScript.
 *
 * - The focus, then its similar conversations; an expanded conversation lists its new
 *   neighbours under it, and "Also similar to" for neighbours already shown elsewhere, so every
 *   link appears exactly once.
 * - Each link says what it is: a similarity score, with "Why related?" for its evidence; never
 *   a stated relationship, since it is computed; "Mainly about" and "Touches on" for theme
 *   membership.
 * - Titles and passages are imported text, rendered as text.
 */

type Props = { graph: Graph; partHref: ReadonlyMap<string, string>; params: GraphParams & { focus: string } };

function PassageView({ label, passage }: { label: string; passage: Passage }) {
  return (
    <figure className="mt-2">
      <figcaption className={MUTED}>
        {label} ·{" "}
        <Link href={passage.href} className={LINK}>
          message {passage.messageNumber.toLocaleString("en-US")}
        </Link>
      </figcaption>
      <blockquote className="mt-1 border-l-2 border-neutral-300 pl-3 text-sm break-words whitespace-pre-wrap dark:border-neutral-700">{plainPassage(passage.text)}</blockquote>
    </figure>
  );
}

function Why({ edge, from, titles }: { edge: SimilarEdge; from: string; titles: ReadonlyMap<string, string> }) {
  const passages = edge.passages ? [...edge.passages].sort((x, y) => (x.conversation === from ? -1 : y.conversation === from ? 1 : 0)) : null;
  return (
    <details className="mt-1">
      <summary className={`cursor-pointer rounded text-sm text-neutral-700 hover:text-neutral-950 dark:text-neutral-300 dark:hover:text-white ${FOCUS}`}>Why related?</summary>
      <p className={`mt-1 ${MUTED}`}>
        Similarity score {edge.similarity.toFixed(2)}, found automatically from the conversations&apos; overall content
        {edge.foundBy.length > 1 ? " (each is among the other's closest)" : ""}.
      </p>
      {passages ? (
        passages.map((p) => <PassageView key={p.conversation} label={titles.get(p.conversation) ?? "Untitled conversation"} passage={p.passage} />)
      ) : (
        <p className={`mt-1 ${MUTED}`}>No single passage explains this link; the conversations are similar overall.</p>
      )}
    </details>
  );
}

function Themes({ memberships, conversation, partHref, names }: { memberships: readonly MembershipEdge[]; conversation: string; partHref: ReadonlyMap<string, string>; names: ReadonlyMap<string, string> }) {
  const main = memberships.find((m) => m.primary);
  const also = memberships.filter((m) => !m.primary);
  const mapLink = (theme: string) => atlasHref({ theme, conversation });
  const part = (m: MembershipEdge) => {
    const href = m.parts.map((t) => partHref.get(targetKey(t))).find((h) => h !== undefined);
    return href ? (
      <>
        {" "}
        (
        <Link href={href} className={LINK} aria-label={`Go to the part on ${names.get(m.theme)}`}>
          go to the part
        </Link>
        )
      </>
    ) : null;
  };
  if (!main && also.length === 0) return null;
  return (
    <>
      {main && (
        <span className={`block ${MUTED}`} data-testid="graph-main-theme">
          Mainly about{" "}
          <Link href={mapLink(main.theme)} className={LINK}>
            {names.get(main.theme)}
          </Link>
          {part(main)}
        </span>
      )}
      {also.length > 0 && (
        <span className={`block ${MUTED}`} data-testid="graph-also-in">
          Touches on{" "}
          {also.map((m, i) => (
            <span key={m.theme}>
              {i > 0 && ", "}
              <Link href={mapLink(m.theme)} className={LINK}>
                {names.get(m.theme)}
              </Link>
              {part(m)}
            </span>
          ))}
        </span>
      )}
    </>
  );
}

export function GraphList({ graph, partHref, params }: Props) {
  const byId = new Map(graph.conversations.map((c) => [c.id, c]));
  const titles = new Map(graph.conversations.map((c) => [c.id, displayTitle(c.title)]));
  const names = new Map(graph.themes.map((t) => [t.id, t.name]));
  const memberships = new Map<string, MembershipEdge[]>();
  for (const m of graph.memberships) memberships.set(m.conversation, [...(memberships.get(m.conversation) ?? []), m]);
  const children = new Map<string, GraphConversation[]>();
  for (const c of graph.conversations) if (c.parent) children.set(c.parent, [...(children.get(c.parent) ?? []), c]);
  // Each similar link once: with the conversation it led to (a tree link), or under the conversation that found it.
  const treeEdge = new Map<string, SimilarEdge>();
  const alsoSimilar = new Map<string, SimilarEdge[]>();
  for (const e of graph.similar) {
    if (byId.get(e.b)?.parent === e.a) treeEdge.set(e.b, e);
    else alsoSimilar.set(e.a, [...(alsoSimilar.get(e.a) ?? []), e]);
  }
  const withOpen = (open: readonly string[]) => graphHref({ focus: params.focus, open, themes: params.themes, view: params.view });
  const canExpand = graph.open.length < GRAPH_LIMITS.open;

  const entry = (c: GraphConversation) => {
    const title = titles.get(c.id)!;
    const edge = treeEdge.get(c.id);
    const updated = formatEpochSeconds(c.updatedAtSec);
    const kids = children.get(c.id) ?? [];
    const others = alsoSimilar.get(c.id) ?? [];
    const focus = c.id === graph.focus;
    return (
      <li key={c.id} id={conversationAnchor(c.id)} className="scroll-mt-4 rounded-md break-words target:bg-blue-50 target:ring-2 target:ring-blue-600 dark:target:bg-blue-950 dark:target:ring-blue-400" data-testid="graph-entry">
        <Link href={`/conversations/${encodeURIComponent(c.id)}`} className={LINK}>
          {title}
        </Link>
        {updated && (
          <span className={MUTED}>
            {" · "}
            <time dateTime={isoFromEpochSeconds(c.updatedAtSec)}>{updated}</time>
          </span>
        )}
        {edge && (
          <span className={`block tabular-nums ${MUTED}`} data-testid="graph-similarity">
            Similarity score: {edge.similarity.toFixed(2)}
            {edge.acrossThemes && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-950 dark:bg-amber-900 dark:text-amber-50">mainly about a different theme</span>}
          </span>
        )}
        <Themes memberships={memberships.get(c.id) ?? []} conversation={c.id} partHref={partHref} names={names} />
        {edge && <Why edge={edge} from={edge.a} titles={titles} />}
        {!focus && (
          <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {c.expanded ? (
              <Link href={withOpen(collapseOpen(graph, c.id))} scroll={false} className={LINK} aria-label={`Collapse: ${title}`}>
                Collapse
              </Link>
            ) : canExpand ? (
              <Link href={withOpen([...graph.open, c.id])} scroll={false} className={LINK} aria-label={`Expand: ${title}`}>
                Expand
              </Link>
            ) : null}
            <Link href={graphHref({ focus: c.id, themes: params.themes, view: params.view })} className={LINK} aria-label={`Make this the focus: ${title}`}>
              Make this the focus
            </Link>
          </p>
        )}
        {c.expanded && !focus && kids.length === 0 && others.length === 0 && <p className={MUTED}>No other close conversations.</p>}
        {kids.length > 0 && (
          <ol className={`mt-2 space-y-3 ${focus ? "" : "border-l-2 border-neutral-200 pl-4 dark:border-neutral-800"}`} aria-label={focus ? "Similar conversations" : `Similar to ${title}`}>
            {kids.map(entry)}
          </ol>
        )}
        {others.length > 0 && (
          <div className="mt-2">
            <p className={MUTED}>Also similar to, shown elsewhere here:</p>
            <ul className="mt-1 space-y-1">
              {others.map((e) => (
                <li key={e.id} className="text-sm">
                  <a href={`#${conversationAnchor(e.b)}`} className={LINK}>
                    {titles.get(e.b)}
                  </a>{" "}
                  <span className={`tabular-nums ${MUTED}`}>({e.similarity.toFixed(2)})</span>
                  <Why edge={e} from={e.a} titles={titles} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </li>
    );
  };

  const focus = byId.get(graph.focus)!;
  const focusKids = children.get(focus.id) ?? [];
  return (
    <section aria-labelledby="graph-list-title" data-testid="graph-list">
      <h2 id="graph-list-title" className="text-lg font-semibold">
        Connections
      </h2>
      <ol className="mt-2 space-y-3">
        {entry(focus)}
      </ol>
      {focusKids.length === 0 && <p className={`mt-2 ${MUTED}`}>No close conversations: nothing in the archive is similar enough to this one.</p>}
      {params.themes && graph.themes.length > 0 && (
        <>
          <h3 className="mt-6 text-sm font-semibold">Themes here</h3>
          <ul className="mt-1 space-y-2" aria-label="Themes here">
            {graph.themes.map((t) => {
              const ms = graph.memberships.filter((m) => m.theme === t.id);
              return (
                <li key={t.id} id={themeAnchor(t.id)} className="scroll-mt-4 rounded-md text-sm break-words target:bg-blue-50 target:ring-2 target:ring-blue-600 dark:target:bg-blue-950 dark:target:ring-blue-400">
                  <Link href={atlasHref({ theme: t.id, conversation: graph.focus })} className={LINK}>
                    {t.name}
                  </Link>{" "}
                  <span className={MUTED}>on the mind map</span>
                  <span className={`block ${MUTED}`}>
                    {ms.map((m, i) => (
                      <span key={m.id}>
                        {i > 0 && "; "}
                        <a href={`#${conversationAnchor(m.conversation)}`} className={LINK}>
                          {titles.get(m.conversation)}
                        </a>{" "}
                        ({m.primary ? "mainly about it" : "touches on it"})
                      </span>
                    ))}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
