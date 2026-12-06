"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useTheme } from "@/components/theme-switch";
import { BUTTON_SECONDARY, FOCUS, LINK, MUTED, NOTE } from "@/components/styles";
import type { OverviewResult, PreparationStage } from "@/lib/semantic/graph/global-graph";
import type { LandscapeParams } from "@/lib/semantic/graph/graph-params";
import { buildLandscape, degreeOf, landscapeHref, regionLabels, type Landscape } from "@/lib/semantic/graph/landscape";
import { LandscapeCanvas, type CameraRequest } from "./landscape-canvas";
import { LandscapeList } from "./landscape-list";
import { LandscapePanel } from "./landscape-panel";
import { LandscapeSearch } from "./landscape-search";

/**
 * The global semantic landscape (G1f): every indexed conversation at its prepared position
 * (`GET /api/graph`, prepared in the background by G1e), coloured by theme, with the measured
 * links shown for the conversation you point at or select.
 *
 * Loading: the server waits up to 2 s for a preparation, then says it is preparing (with its
 * stage); this asks again until the landscape is ready. Once ready, themes still being prepared
 * for the map are fetched again every few seconds and added without moving anything (same state,
 * same positions). If an answer shows the index has changed, the page offers to reload rather
 * than swapping the picture under the reader.
 *
 * State in the URL: only the selected conversation's id and the list view
 * (`/graph?conversation=<id>&view=list`), replaced in place (no history entry per click).
 */

type Phase =
  | { kind: "loading"; stage: PreparationStage | null; since: number }
  | { kind: "ready"; model: Landscape }
  | { kind: "no-index" | "empty" | "failed" | "error" }
  | { kind: "too-large"; conversations: number; limit: number };

const RETRY_MS = 500;
const THEME_POLL_MS = 6_000;

const subscribeMotion = (onChange: () => void) => {
  const m = window.matchMedia("(prefers-reduced-motion: reduce)");
  m.addEventListener("change", onChange);
  return () => m.removeEventListener("change", onChange);
};
function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeMotion, () => window.matchMedia("(prefers-reduced-motion: reduce)").matches, () => true);
}

async function fetchOverview(signal: AbortSignal): Promise<OverviewResult | { status: "error" }> {
  try {
    const r = await fetch("/api/graph", { signal, headers: { accept: "application/json" }, cache: "no-store" });
    if (!r.ok) return { status: "error" };
    return (await r.json()) as OverviewResult;
  } catch (e) {
    if (signal.aborted) throw e;
    return { status: "error" };
  }
}

export function LandscapePage({ initial }: { initial: LandscapeParams }) {
  const [phase, setPhase] = useState<Phase>(() => ({ kind: "loading", stage: null, since: Date.now() }));
  const [attempt, setAttempt] = useState(0);

  // Load, asking again while the server is preparing.
  useEffect(() => {
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const since = Date.now();
    performance.mark("landscape:fetch-start");
    const once = async () => {
      const r = await fetchOverview(ctrl.signal);
      if (ctrl.signal.aborted) return;
      if (r.status === "preparing") {
        setPhase({ kind: "loading", stage: "stage" in r ? (r.stage ?? null) : null, since });
        timer = setTimeout(() => void once().catch(() => undefined), RETRY_MS);
        return;
      }
      if (r.status === "ready") {
        performance.mark("landscape:fetched");
        const model = buildLandscape(r);
        performance.mark("landscape:model");
        performance.measure("landscape:fetch", "landscape:fetch-start", "landscape:fetched");
        performance.measure("landscape:build-model", "landscape:fetched", "landscape:model");
        setPhase({ kind: "ready", model });
      } else if (r.status === "too-large") setPhase({ kind: "too-large", conversations: r.conversations, limit: r.limit });
      else if (r.status === "no-index" || r.status === "empty") setPhase({ kind: r.status });
      else if (r.status === "failed") setPhase({ kind: "failed" });
      else if (r.status === "absent") {
        timer = setTimeout(() => void once().catch(() => undefined), RETRY_MS);
      } else setPhase({ kind: "error" });
    };
    void once().catch(() => undefined);
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [attempt]);

  const reload = useCallback(() => {
    setPhase({ kind: "loading", stage: null, since: Date.now() });
    setAttempt((a) => a + 1);
  }, []);

  return (
    <div data-layout="wide" data-testid="landscape-page">
      {phase.kind === "ready" ? (
        <Ready key={phase.model.overview.state} model={phase.model} initial={initial} onModel={(model) => setPhase({ kind: "ready", model })} reload={reload} />
      ) : (
        <>
          <h1 className="text-3xl font-semibold tracking-tight">Landscape</h1>
          <NotReady phase={phase} reload={reload} />
        </>
      )}
    </div>
  );
}

const STAGE: Record<PreparationStage, string> = {
  vectors: "Loading the semantic index",
  neighbours: "Finding each conversation's nearest neighbours",
  layout: "Laying out the landscape",
};

function NotReady({ phase, reload }: { phase: Exclude<Phase, { kind: "ready" }>; reload: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (phase.kind !== "loading") return;
    const t = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(t);
  }, [phase.kind]);
  if (phase.kind === "loading") {
    const seconds = Math.max(0, Math.round((now - phase.since) / 1000));
    return (
      <div className="mt-6 max-w-prose" role="status" data-testid="landscape-loading">
        <p className="flex items-center gap-3">
          <span aria-hidden="true" className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-neutral-300 border-t-blue-600 motion-reduce:animate-none dark:border-neutral-700 dark:border-t-blue-400" />
          <span>
            Preparing the landscape{phase.stage ? `: ${STAGE[phase.stage].toLowerCase()}` : ""}…{seconds >= 3 ? ` (${seconds} s)` : ""}
          </span>
        </p>
        <p className={`mt-2 ${MUTED}`}>
          The first time after indexing or a restart this takes a while in the background (about 15 s for 3,000 conversations, about a minute for 10,000). The rest of the app stays usable.
        </p>
      </div>
    );
  }
  if (phase.kind === "no-index")
    return (
      <p className={`mt-6 max-w-prose ${NOTE.info}`} data-testid="landscape-no-index">
        The landscape places conversations by meaning once they are indexed.{" "}
        <Link href="/import" className={LINK}>
          Index them on the Import page
        </Link>
        .
      </p>
    );
  if (phase.kind === "empty")
    return (
      <p className={`mt-6 max-w-prose ${NOTE.info}`} data-testid="landscape-empty">
        No conversation is indexed yet, so there is nothing to place.{" "}
        <Link href="/import" className={LINK}>
          Import or index conversations
        </Link>
        .
      </p>
    );
  if (phase.kind === "too-large")
    return (
      <p className={`mt-6 max-w-prose ${NOTE.warning}`} data-testid="landscape-too-large">
        The landscape is limited to {phase.limit.toLocaleString("en-US")} conversations for now, and this archive has {phase.conversations.toLocaleString("en-US")}. Use the{" "}
        <Link href="/map" className={LINK}>
          Map
        </Link>{" "}
        or{" "}
        <Link href="/search" className={LINK}>
          Search
        </Link>{" "}
        instead.
      </p>
    );
  return (
    <div className="mt-6 max-w-prose" role="alert" data-testid="landscape-failed">
      <p>{phase.kind === "failed" ? "The landscape couldn't be prepared this time. It is tried again a few minutes after a failure." : "The landscape couldn't be loaded."}</p>
      <button type="button" className={`mt-3 ${BUTTON_SECONDARY}`} onClick={reload}>
        Try again
      </button>
    </div>
  );
}

function Ready({ model, initial, onModel, reload }: { model: Landscape; initial: LandscapeParams; onModel: (m: Landscape) => void; reload: () => void }) {
  const theme = useTheme();
  const mode = theme === "dark" ? "dark" : "light";
  const reducedMotion = useReducedMotion();
  const c = model.overview.conversations;
  const startAt = initial.conversation !== null ? (model.index.get(initial.conversation) ?? null) : null;
  const [selected, setSelected] = useState<number | null>(startAt);
  const [view, setView] = useState<"landscape" | "list">(initial.view);
  // Whether the drawing can run: no WebGL, or Sigma failing to start, leaves the list.
  const [unavailable, setUnavailable] = useState<"webgl" | "failed" | null>(null);
  const webgl = unavailable === null;
  const [panelOpen, setPanelOpen] = useState(true);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ReadonlySet<number>>(() => new Set());
  const [colourByTheme, setColourByTheme] = useState(true);
  const [camera, setCamera] = useState<CameraRequest | null>(startAt !== null ? { index: startAt, seq: 0 } : null);
  const [stale, setStale] = useState(false);
  const [announce, setAnnounce] = useState("");
  const seq = useRef(1);
  const missing = initial.conversation !== null && startAt === null;
  const drawing = view === "landscape" && webgl;

  const themeName = useCallback((t: number) => model.overview.themes.list[t]?.name ?? `Theme ${t + 1}`, [model]);
  const regions = useMemo(() => regionLabels(model).slice(0, 14), [model]);

  // The URL follows the selection and the view, replaced in place.
  useEffect(() => {
    const href = landscapeHref({ conversation: selected !== null ? c.id[selected]! : null, view: view === "list" ? "list" : null });
    if (`${window.location.pathname}${window.location.search}` !== href) window.history.replaceState(window.history.state, "", href);
  }, [selected, view, c.id]);

  const select = useCallback(
    (i: number | null, how: { locate?: boolean } = {}) => {
      setSelected(i);
      if (i !== null) {
        setPanelOpen(true);
        const n = degreeOf(model, i);
        setAnnounce(`Selected ${model.titles[i]}: ${n === 0 ? "no links" : n === 1 ? "1 similar conversation" : `${n} similar conversations`}.`);
        if (how.locate) setCamera({ index: i, seq: seq.current++ });
      } else setAnnounce("Selection cleared.");
    },
    [model],
  );
  const choose = useCallback(
    (i: number) => {
      if (view === "list" && webgl) setView("landscape");
      select(i, { locate: true });
    },
    [select, view, webgl],
  );
  const onStale = useCallback(() => setStale(true), []);
  const onUnavailable = useCallback((why: "webgl" | "failed") => setUnavailable(why), []);

  // Themes still being prepared for the map: ask again, and add them when they are ready.
  useEffect(() => {
    if (model.overview.themes.status !== "preparing") return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      void fetchOverview(ctrl.signal)
        .then((r) => {
          if (r.status !== "ready") return;
          if (r.state !== model.overview.state) setStale(true);
          else onModel(buildLandscape(r));
        })
        .catch(() => undefined);
    }, THEME_POLL_MS);
    return () => {
      ctrl.abort();
      clearTimeout(t);
    };
  }, [model, onModel]);

  const tab = (on: boolean) => `rounded-md px-3 py-1.5 text-sm font-medium ${FOCUS} ${on ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900" : "text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"}`;
  const panel = (
    <LandscapePanel
      model={model}
      mode={mode}
      selected={selected}
      onSelect={select}
      themeName={themeName}
      filter={filter}
      setFilter={setFilter}
      colourByTheme={colourByTheme}
      setColourByTheme={setColourByTheme}
      onStale={onStale}
    />
  );

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Landscape</h1>
        <LandscapeSearch model={model} query={query} setQuery={setQuery} themeName={themeName} onChoose={choose} suggest={view === "landscape" && webgl} />
        <div role="group" aria-label="View" className="flex gap-1">
          <button type="button" className={tab(view === "landscape")} aria-pressed={view === "landscape"} onClick={() => setView("landscape")} disabled={!webgl}>
            Landscape
          </button>
          <button type="button" className={tab(view === "list")} aria-pressed={view === "list"} onClick={() => setView("list")} data-testid="landscape-list-toggle">
            List
          </button>
        </div>
        {drawing && (
          <button type="button" className={`${tab(false)} hidden lg:inline-flex`} aria-expanded={panelOpen} aria-controls="landscape-panel" onClick={() => setPanelOpen((o) => !o)} data-testid="landscape-panel-toggle">
            {panelOpen ? "Hide panel" : "Show panel"}
          </button>
        )}
      </div>
      <p className="sr-only" aria-live="polite" data-testid="landscape-announce">
        {announce}
      </p>
      {stale && (
        <p className={`mt-3 ${NOTE.warning}`} role="alert" data-testid="landscape-stale">
          The index has changed since this landscape was prepared.{" "}
          <button type="button" className={LINK} onClick={reload}>
            Reload the landscape
          </button>
        </p>
      )}
      {missing && (
        <p className={`mt-3 ${NOTE.info}`} data-testid="landscape-missing">
          That conversation isn&apos;t in the landscape: it may not be indexed yet, or has no text to compare.
        </p>
      )}
      {unavailable === "webgl" && (
        <p className={`mt-3 ${NOTE.info}`} data-testid="landscape-no-webgl">
          The landscape drawing needs WebGL, which isn&apos;t available in this browser; the list below has the same conversations and links.
        </p>
      )}
      {unavailable === "failed" && (
        <p className={`mt-3 ${NOTE.info}`} data-testid="landscape-drawing-failed">
          The landscape drawing couldn&apos;t start in this browser; the list below has the same conversations and links.
        </p>
      )}
      {drawing ? (
        // Wide screens: the panel beside the drawing (collapsible), so fitting and locating frame
        // conversations in the visible area; small screens: the panel below it.
        <div className="mt-3 lg:flex lg:h-[calc(100dvh-11.5rem)] lg:min-h-[32rem] lg:gap-3">
          <LandscapeCanvas
            model={model}
            mode={mode}
            colourByTheme={colourByTheme}
            filter={filter}
            selected={selected}
            onSelect={select}
            camera={camera}
            reducedMotion={reducedMotion}
            regions={regions}
            themeName={themeName}
            onUnavailable={onUnavailable}
            className="h-[62dvh] min-h-[22rem] rounded-lg border border-neutral-200 bg-neutral-50/40 lg:h-full lg:min-w-0 lg:flex-1 dark:border-neutral-800 dark:bg-neutral-900/30"
          />
          <aside
            id="landscape-panel"
            aria-label="Landscape details"
            // Hidden only on wide screens (where its toggle is): below them it is always shown.
            className={`${panelOpen ? "" : "lg:hidden"} mt-4 rounded-lg border border-neutral-200 bg-white p-4 lg:mt-0 lg:w-[22rem] lg:shrink-0 lg:overflow-y-auto dark:border-neutral-800 dark:bg-neutral-950`}
            data-testid="landscape-panel"
          >
            {panel}
          </aside>
        </div>
      ) : (
        <div className="mt-4 gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem]">
          <LandscapeList model={model} mode={mode} query={query} filter={filter} themeName={themeName} selected={selected} onSelect={choose} canDraw={webgl} />
          <aside aria-label="Landscape details" className="mt-6 lg:mt-0" data-testid="landscape-panel">
            {panel}
          </aside>
        </div>
      )}
    </>
  );
}
