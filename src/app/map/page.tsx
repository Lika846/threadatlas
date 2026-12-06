import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState } from "@/components/empty-state";
import { getDb } from "@/lib/db/client";
import { buildAtlas, type Atlas } from "@/lib/semantic/topics/atlas";
import { atlasConversation, atlasHref, baseOf, honouredParams, mainThemeOf, parseAtlasParams, sectionDetails, selectionOf, themeCount, themesOf, topicName, withNaming, type AtlasParams, type SectionDetails, type Selection } from "@/lib/semantic/topics/atlas-view";
import { TreeUnavailableError } from "@/lib/semantic/topics/hierarchy-host";
import { messageHrefs, targetKey } from "@/lib/semantic/topics/message-links";
import { mapExperimentsEnabled, SECTION_CONFIG_LABELS } from "@/lib/semantic/topics/section-config";
import { AtlasOutline } from "./atlas-outline";
import { AtlasPanel, type PanelDetails, type PickedConversation } from "./atlas-panel";
import { ConfigSwitch } from "./config-switch";
import { FallbackNote } from "./fallback-note";
import { MethodSwitch } from "./method-switch";
import { NamingSwitch } from "./naming-switch";
import { TopicMapView, type AtlasMapData } from "./topic-map";
import { LINK, NOTE } from "@/components/styles";

export const metadata: Metadata = { title: "Mind map" };

// Reads the database on every request; never prerendered at build time.
export const dynamic = "force-dynamic";

/** Topics drawn beside a selected theme; the rest are in the outline and the panel. */
export const MAP_TOPICS = 12;

const TAB = "rounded-md px-3 py-1.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600";
const NOTE_BOX = `mt-4 max-w-prose ${NOTE.warning}`;

/** The map's data: themes, and the selected theme's first topics. Same URLs as the outline. */
function mapData(atlas: Atlas, params: AtlasParams, selection: Selection, details: SectionDetails | null): AtlasMapData {
  const related = new Set(details?.related.map((r) => r.theme.id) ?? []);
  const base = baseOf(params);
  const selectedTheme = selection.kind === "theme" || selection.kind === "topic" || selection.kind === "loose" ? selection.theme.id : null;
  return {
    total: atlas.themes.reduce((n, t) => n + t.typical.length, 0),
    homeHref: atlasHref(base),
    themes: atlas.themes.map((t) => {
      const selected = t.id === selectedTheme;
      const topics = selected ? t.topics.slice(0, MAP_TOPICS) : [];
      return {
        id: t.id,
        name: t.name,
        count: themeCount(t),
        href: atlasHref({ ...base, theme: t.id }),
        selected,
        related: related.has(t.id),
        topics: topics.map((p) => ({
          id: p.id,
          label: p.titles[0] ?? "Untitled conversations",
          fullName: topicName(p),
          count: p.conversations.length,
          href: atlasHref({ ...base, theme: t.id, topic: p.id }),
          selected: selection.kind === "topic" && selection.topic.id === p.id,
        })),
        moreTopics: selected ? Math.max(0, t.topics.length - MAP_TOPICS) : 0,
        moreHref: selected ? atlasHref({ ...base, theme: t.id }) : null,
      };
    }),
  };
}

function NotIndexedYet({ count }: { count: number }) {
  return (
    <p className={NOTE_BOX}>
      {count.toLocaleString("en-US")} {count === 1 ? "conversation isn't" : "conversations aren't"} indexed yet, so{" "}
      {count === 1 ? "it isn't" : "they aren't"} on the mind map.{" "}
      <Link href="/import" className={LINK}>
        Index {count === 1 ? "it" : "them"} on the Import page
      </Link>
      .
    </p>
  );
}

function NotIndexed() {
  return (
    <p className={NOTE_BOX}>
      Your conversations aren&apos;t indexed yet, so they can&apos;t be grouped.{" "}
      <Link href="/import" className={LINK}>
        Index them on the Import page
      </Link>
      , then come back.
    </p>
  );
}

function tabClass(current: boolean): string {
  return `${TAB} ${current ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900" : "text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"}`;
}

/**
 * The map (phase 2): the outline of themes and topics, the map, and the selected theme's or
 * topic's conversations, side by side on wide screens. Small screens (and 200% zoom) show the
 * list first: the outline, or the selection's conversations once something is selected, with
 * the map one tap away (`?view=map`). Everything is in the URL (`atlas-view.ts`).
 * `?method=kmeans` shows the k-means baseline. Nothing is stored and no model runs.
 *
 * **Production (D4.1e).** The map groups conversations by their topical sections (the default,
 * configuration C: adaptive themes with chunk-vote secondaries), where a conversation can be
 * found through several themes: the panel marks its main theme and the themes it touches on, and
 * links to the start of each part (`message-links.ts`). The grouping switch offers whole
 * conversations instead (`?method=conversations`); the choice is kept in every map link. Both
 * maps show the improved theme names. If the section map can't be shown, the page says why on
 * every visit (`FallbackNote`) and the switch keeps "Sections" as the choice.
 *
 * With map experiments enabled on the server (`THREADATLAS_MAP_EXPERIMENTS=1`), two independent
 * evaluation settings are offered:
 * - the section map's configurations A, B and C (`ConfigSwitch`, `?config=`, D4.1d);
 * - on both maps, the theme naming (`NamingSwitch`, `?naming=original`, D4.1d.1), which only
 *   picks which prepared names are shown.
 *
 * Otherwise both parameters are ignored and neither switch is shown.
 *
 * **Knowledge graph (G1).** `?conversation=<id>` (from the conversation page and the graph)
 * selects a conversation: its main theme is selected unless `theme` says otherwise, and the
 * panel shows it with a link to its connections (`/graph`).
 */
export default async function MapPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const parsed = parseAtlasParams(await searchParams);
  const experiments = mapExperimentsEnabled();
  const params: AtlasParams = honouredParams(parsed, experiments);
  // The header renders at once; the atlas streams in when ready (the first time after indexing,
  // it is prepared in a worker thread, which can take seconds: `atlas-host.ts`).
  return (
    <div data-layout="wide">
      <h1 className="text-3xl font-semibold tracking-tight">Mind map</h1>
      <p className="mt-2 max-w-prose text-neutral-600 dark:text-neutral-400">
        Your conversations grouped by meaning into themes and topics, in any language. A rough guide for exploring, not categories.
      </p>
      <MethodSwitch params={params} />
      {experiments && params.method === "sections" && <ConfigSwitch params={params} />}
      {experiments && params.method !== "kmeans" && <NamingSwitch params={params} />}
      {/* Keyed by method (and the section map's configuration): switching mounts a new boundary, so
          "Preparing the map…" shows at once instead of the old map staying until the new one is
          computed (D4.1c). */}
      <Suspense
        key={params.method === "sections" ? `sections:${params.config}` : params.method}
        fallback={
          <p role="status" className="mt-6 text-neutral-600 dark:text-neutral-400" data-testid="atlas-preparing">
            Preparing the mind map…
          </p>
        }
      >
        <AtlasBody params={params} experiments={experiments} />
      </Suspense>
    </div>
  );
}

/** The section map's panel details, with links to the start of each part (`message-links.ts`). */
async function panelDetails(atlas: Atlas, params: AtlasParams, selection: Selection): Promise<PanelDetails | null> {
  const details = sectionDetails(atlas, selection, params);
  if (!details) return null;
  const targets = [...details.partStart.values()];
  const hrefs = targets.length > 0 ? await messageHrefs(getDb(), targets).catch(() => new Map<string, string>()) : new Map<string, string>();
  const partHref = new Map<string, string>();
  for (const [id, t] of details.partStart) {
    const href = hrefs.get(targetKey(t));
    if (href) partHref.set(id, href);
  }
  return { ...details, partHref };
}

async function AtlasBody({ params: requested, experiments }: { params: AtlasParams; experiments: boolean }) {
  let params = requested;
  let atlas: Atlas | null;
  let failure: "database" | "tree" = "database";
  try {
    // The naming (D4.1d.1) only picks which prepared names are shown: nothing is computed again.
    atlas = withNaming(await buildAtlas(getDb(), { method: params.method, config: params.config }), params.naming);
  } catch (e) {
    atlas = null;
    if (e instanceof TreeUnavailableError) failure = "tree";
  }
  if (atlas === null)
    return (
      <>
        <p role="alert" className="mt-6">
          {failure === "tree" ? "The mind map couldn't be prepared this time; it will be tried again in a few minutes." : "The mind map is not available: the database could not be read."}
        </p>
      </>
    );
  if (atlas.total === 0)
    return (
      <>
        <EmptyState title="Nothing to map yet">
          <p>
            The mind map shows your conversations after you{" "}
            <Link href="/import" className={LINK}>
              import a ChatGPT export
            </Link>
            .
          </p>
        </EmptyState>
      </>
    );
  if (!atlas.indexed || atlas.themes.length === 0)
    return (
      <>
        <NotIndexed />
      </>
    );

  // A selected conversation (G1) without a theme selects its main theme.
  const conversation = params.conversation ? atlasConversation(atlas, params.conversation) : null;
  if (conversation && params.theme === null) params = { ...params, theme: mainThemeOf(atlas, conversation.id) };
  const picked: PickedConversation | null = conversation ? { conversation, ...themesOf(atlas, conversation.id) } : null;
  const selection = selectionOf(atlas, params);
  const details = await panelDetails(atlas, params, selection);
  const selected = selection.kind !== "none";
  const showMap = params.view === "map";
  // Small screens: one of outline, panel or map; large screens: all three.
  const outlineClass = showMap || selected ? "hidden lg:block" : "block";
  const panelClass = showMap || !selected ? "hidden lg:block" : "block";
  const mapClass = showMap ? "block" : "hidden lg:block";
  return (
    <>
      {atlas.fallback && <FallbackNote fallback={atlas.fallback} />}
      {atlas.ungrouped.length > 0 && <NotIndexedYet count={atlas.ungrouped.length} />}
      <nav aria-label="Mind map view" className="mt-4 flex flex-wrap gap-1 lg:hidden">
        <Link href={atlasHref({ ...params, view: "list", all: false })} scroll={false} aria-current={!showMap ? "page" : undefined} className={tabClass(!showMap)}>
          List
        </Link>
        {/* The map starts low on small screens and at 200% zoom: `#map` scrolls it into view. */}
        <Link href={`${atlasHref({ ...params, view: "map", all: false })}#map`} aria-current={showMap ? "page" : undefined} className={tabClass(showMap)}>
          Mind map
        </Link>
      </nav>
      <div className="mt-4 gap-6 lg:grid lg:grid-cols-[16rem_minmax(0,1fr)_20rem]">
        <div className={`${outlineClass} lg:max-h-[calc(100vh-14rem)] lg:overflow-y-auto lg:pr-1`}>
          <AtlasOutline atlas={atlas} params={params} selection={selection} />
          <p className="mt-4 px-2 text-sm text-neutral-600 dark:text-neutral-400">
            {atlas.method === "kmeans" ? (
              <>
                Showing the k-means baseline (one level, without the language correction).{" "}
                <Link href={atlasHref({ method: "topics", config: params.config, naming: params.naming, view: params.view })} className={LINK}>
                  Back to whole conversations
                </Link>
                .
              </>
            ) : atlas.method === "sections" ? (
              <>
                Grouped by sections
                {experiments && (
                  <>
                    {" "}
                    (configuration {SECTION_CONFIG_LABELS[atlas.sections?.config ?? params.config].letter}: {SECTION_CONFIG_LABELS[atlas.sections?.config ?? params.config].label.toLowerCase()})
                  </>
                )}
                : a conversation that covers several subjects is listed under its main theme and also under each theme it touches on.
              </>
            ) : atlas.fallback ? null : (
              <>
                Grouped by whole conversations: each conversation is listed under one theme.{" "}
                <Link href={atlasHref({ method: "kmeans", config: params.config, naming: params.naming, view: params.view })} className={LINK}>
                  Compare with the k-means baseline
                </Link>{" "}
                (the earlier one-level grouping).
              </>
            )}
          </p>
        </div>
        <div id="map" className={`${mapClass} scroll-mt-2`}>
          <noscript>
            <p className={NOTE_BOX}>The mind map needs JavaScript; the list next to it has the same themes and topics.</p>
          </noscript>
          <TopicMapView data={mapData(atlas, params, selection, details)} className="h-[70vh] min-h-[24rem] lg:h-[calc(100vh-14rem)]" />
        </div>
        <div className={`${panelClass} mt-6 lg:mt-0 lg:max-h-[calc(100vh-14rem)] lg:overflow-y-auto`}>
          <AtlasPanel atlas={atlas} params={params} selection={selection} details={details} picked={picked} />
        </div>
      </div>
    </>
  );
}
