import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/lib/db/client";
import { displayTitle } from "@/lib/conversations/display";
import { GRAPH_LIMITS, type Graph } from "@/lib/semantic/graph/assemble";
import { drawingData } from "@/lib/semantic/graph/drawing";
import { graphHref, parseGraphParams, parseLandscapeParams, type GraphParams } from "@/lib/semantic/graph/graph-params";
import { landscapeHref } from "@/lib/semantic/graph/landscape";
import { exploreGraph, type GraphResult } from "@/lib/semantic/graph/neighbourhood";
import { RelatedUnavailableError } from "@/lib/semantic/related/related";
import { PAGE_WAIT_MS, waitAtMost } from "@/lib/wait";
import { PendingRefresh } from "@/components/pending-refresh";
import { atlasHref } from "@/lib/semantic/topics/atlas-view";
import { GraphDrawing } from "./graph-drawing";
import { GraphList } from "./graph-list";
import { LandscapePage } from "./landscape";
import { LINK, MUTED, NOTE } from "@/components/styles";

export async function generateMetadata({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  return { title: parseGraphParams(await searchParams).focus === null ? "Landscape" : "Connections" };
}

// Reads the database on every request; never prerendered at build time.
export const dynamic = "force-dynamic";

const TAB = "rounded-md px-3 py-1.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600";
const tabClass = (current: boolean) =>
  `${TAB} ${current ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900" : "text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"}`;
const BOX = `mt-4 max-w-prose ${NOTE.warning}`;

/**
 * The knowledge graph (G1): non-hierarchical exploration from one conversation, complementing
 * the map. The focus conversation, the conversations similar to it in meaning, and the themes
 * they belong to; expanding a conversation adds its own similar conversations. Everything is in
 * the URL (`graph-params.ts`), so Back and reload restore it, and is built on the server from
 * existing computations (`neighbourhood.ts`): nothing is stored and no model runs.
 *
 * Small screens (and 200% zoom) show the list first, the drawing one tap away (`?view=graph`);
 * large screens show both. Entered from the conversation page, the map's selected conversation
 * and the landscape; it links back to all three.
 *
 * `/graph` without `focus` is the global semantic landscape (G1f, `landscape.tsx`), of which this
 * ego graph is the focus mode.
 */
export default async function GraphPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const params = parseGraphParams(raw);
  // No focus: the global landscape (G1f), loaded by the browser from `GET /api/graph`.
  if (params.focus === null) return <LandscapePage initial={parseLandscapeParams(raw)} />;
  // Related lists are computed off the server's main thread (G1c.1); the first time in an index
  // state that can take seconds, so the page waits briefly, then says they're being found while
  // the work continues (its results are kept, so a refresh finds them).
  const work: Promise<GraphResult | "unavailable" | null> = exploreGraph(getDb(), { focus: params.focus, open: params.open }).catch((e: unknown) =>
    e instanceof RelatedUnavailableError ? "unavailable" : null,
  );
  const waited = await waitAtMost(work, PAGE_WAIT_MS);
  const result = waited.done ? waited.value : "pending";
  if (result !== "pending" && result !== "unavailable" && result?.status === "not-found") notFound();
  const here = graphHref({ focus: params.focus, open: params.open, themes: params.themes, view: params.view });
  return (
    <div data-layout="wide">
      <h1 className="text-3xl font-semibold tracking-tight">Connections</h1>
      {result === "pending" ? (
        <>
          <p className="mt-2">
            <Link href={`/conversations/${encodeURIComponent(params.focus)}`} className={LINK}>
              Back to the conversation
            </Link>
          </p>
          <div className="mt-6 max-w-prose">
            <PendingRefresh message="Finding connections… The first time after indexing or a restart, this can take several seconds; the rest of the app stays usable." href={here} />
          </div>
        </>
      ) : result === "unavailable" ? (
        <p role="alert" className="mt-6">
          The connections couldn&apos;t be prepared this time. Try again in a moment.{" "}
          <Link href={here} className={LINK}>
            Try again
          </Link>
        </p>
      ) : result === null ? (
        <p role="alert" className="mt-6">
          The connections are not available: the database could not be read.
        </p>
      ) : result.status === "ok" ? (
        <Body graph={result.graph} partHref={result.partHref} params={{ ...params, focus: params.focus }} />
      ) : (
        <NotIndexed focus={params.focus} title={result.title} noIndex={result.status === "no-index"} />
      )}
    </div>
  );
}

function NotIndexed({ focus, title, noIndex }: { focus: string; title: string | null; noIndex: boolean }) {
  return (
    <>
      <p className="mt-2">
        <Link href={`/conversations/${encodeURIComponent(focus)}`} className={LINK}>
          Back to {displayTitle(title)}
        </Link>
      </p>
      <p className={BOX}>
        {noIndex ? "Connections are found by meaning once your conversations are indexed." : "This conversation isn't in the semantic index (it may not be indexed yet, or has no text to compare), so its connections can't be found."}{" "}
        <Link href="/import" className={LINK}>
          Index {noIndex ? "them" : "it"} on the Import page
        </Link>
        .
      </p>
    </>
  );
}

function Notes({ graph, params }: { graph: Graph; params: GraphParams & { focus: string } }) {
  const titles = new Map(graph.conversations.map((c) => [c.id, displayTitle(c.title)]));
  const themeNote =
    graph.themeStatus === "preparing"
      ? "Themes are still being prepared for the mind map; related conversations are shown without them. Reload in a moment to add them."
      : graph.themeStatus === "absent"
        ? "Themes appear once the mind map has been prepared: open the mind map, then come back."
        : graph.themeStatus === "unavailable"
          ? "Themes aren't shown: the index changed since the map was prepared, or the map has no themes."
          : graph.themeStatus === "fallback"
            ? "Themes come from grouping whole conversations, because grouping by sections isn't available: each conversation shows its one theme."
            : null;
  return (
    <>
      {themeNote && (
        <p className={`mt-4 max-w-prose ${NOTE.info}`} data-testid="graph-theme-note">
          {themeNote}{" "}
          {graph.themeStatus === "absent" && (
            <Link href={atlasHref({ conversation: graph.focus })} className={LINK}>
              Open the mind map
            </Link>
          )}
        </p>
      )}
      {graph.refused.map((r) => (
        <p key={r.id} className={BOX} data-testid="graph-refused">
          {titles.get(r.id) ?? "A conversation"} wasn&apos;t expanded:{" "}
          {r.reason === "open" ? `at most ${GRAPH_LIMITS.open} conversations can be expanded at once.` : `the drawing would have more than ${GRAPH_LIMITS.nodes} nodes.`}{" "}
          {titles.has(r.id) && (
            <Link href={graphHref({ focus: r.id, themes: params.themes, view: params.view })} className={LINK}>
              Make it the focus
            </Link>
          )}{" "}
          to explore from there.
        </p>
      ))}
      {graph.dropped > 0 && (
        <p className={BOX} data-testid="graph-dropped">
          {graph.dropped === 1 ? "One expanded conversation is" : `${graph.dropped} expanded conversations are`} no longer connected here (the index may have changed) and{" "}
          {graph.dropped === 1 ? "was" : "were"} left out.
        </p>
      )}
    </>
  );
}

function Body({ graph, partHref, params }: { graph: Graph; partHref: ReadonlyMap<string, string>; params: GraphParams & { focus: string } }) {
  const focus = graph.conversations[0]!;
  const title = displayTitle(focus.title);
  const here = (p: Partial<Omit<GraphParams, "focus">>) => graphHref({ open: graph.open, themes: params.themes, view: params.view, ...p, focus: params.focus });
  const themesAvailable = graph.themes.length > 0;
  const showThemes = params.themes && themesAvailable;
  const drawing = drawingData(graph, { showThemes, listHref: here({ view: "list" }) });
  const showGraph = params.view === "graph";
  return (
    <>
      <p className="mt-2 max-w-prose text-neutral-600 dark:text-neutral-400">
        Conversations similar in meaning to <span className="font-medium text-neutral-900 dark:text-neutral-100">{title}</span>
        {themesAvailable ? ", and the themes they belong to" : ""}. Similarity is found automatically: a reason to look, not a stated relationship. Expand a conversation to see what it connects to.
      </p>
      <nav aria-label="Back" className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <Link href={`/conversations/${encodeURIComponent(focus.id)}`} className={LINK}>
          Back to the conversation
        </Link>
        <Link href={atlasHref({ conversation: focus.id })} className={LINK}>
          Show on the mind map
        </Link>
        <Link href={landscapeHref({ conversation: focus.id })} className={LINK} data-testid="graph-landscape-link">
          Show in the landscape
        </Link>
      </nav>
      <Notes graph={graph} params={params} />
      <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        {themesAvailable && (
          <Link href={here({ themes: !params.themes })} scroll={false} className={LINK} data-testid="graph-themes-toggle">
            {params.themes ? "Hide themes" : "Show themes"}
          </Link>
        )}
        {graph.open.length > 0 && (
          <Link href={here({ open: [] })} scroll={false} className={LINK}>
            Collapse all
          </Link>
        )}
        <span className={MUTED}>
          {graph.conversations.length} {graph.conversations.length === 1 ? "conversation" : "conversations"} shown, this one included
          {graph.open.length > 0 ? `, ${graph.open.length} of at most ${GRAPH_LIMITS.open} expanded` : ""}
        </span>
      </p>
      <nav aria-label="Graph view" className="mt-4 flex flex-wrap gap-1 lg:hidden">
        <Link href={here({ view: "list" })} scroll={false} aria-current={!showGraph ? "page" : undefined} className={tabClass(!showGraph)}>
          List
        </Link>
        <Link href={`${here({ view: "graph" })}#graph`} aria-current={showGraph ? "page" : undefined} className={tabClass(showGraph)}>
          Graph
        </Link>
      </nav>
      <div className="mt-4 gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div id="graph" className={`${showGraph ? "block" : "hidden lg:block"} scroll-mt-2`}>
          <noscript>
            <p className={BOX}>The drawing needs JavaScript; the list has the same connections.</p>
          </noscript>
          <GraphDrawing data={drawing} themes={showThemes} className="h-[70vh] min-h-[24rem] lg:h-[calc(100vh-16rem)]" />
        </div>
        <div className={`${showGraph ? "hidden lg:block" : "block"} lg:max-h-[calc(100vh-16rem)] lg:overflow-y-auto lg:pr-1`}>
          <GraphList graph={graph} partHref={partHref} params={params} />
        </div>
      </div>
    </>
  );
}
