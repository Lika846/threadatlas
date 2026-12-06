"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BUTTON_SECONDARY, FOCUS, LINK, MUTED, NOTE } from "@/components/styles";
import { plainPassage } from "@/lib/conversations/plain-passage";
import type { ConversationThemes, RelationshipEvidence } from "@/lib/semantic/graph/global-graph";
import { graphHref } from "@/lib/semantic/graph/graph-params";
import { COLOURED_THEMES, edgesOf, themeColour, type EdgeView, type Landscape, type Mode } from "@/lib/semantic/graph/landscape";
import { atlasHref } from "@/lib/semantic/topics/atlas-view";

/**
 * The landscape's information panel (G1f). With a conversation selected: its links to the reader,
 * the focus mode (the ego graph) and the map; its main and secondary themes with the links to the
 * supporting sections (fetched on selection); and its measured similarities, each with its
 * provenance, and the passages explaining it fetched only when asked (`Why?`). Without one: what
 * the landscape shows, the theme legend and filter, and the colour switch.
 *
 * Imported text (titles, theme names, passages) is rendered by React as plain text.
 */

type Props = {
  model: Landscape;
  mode: Mode;
  selected: number | null;
  onSelect: (i: number | null, how?: { locate?: boolean }) => void;
  themeName: (theme: number) => string;
  filter: ReadonlySet<number>;
  setFilter: (f: ReadonlySet<number>) => void;
  colourByTheme: boolean;
  setColourByTheme: (on: boolean) => void;
  /** The index changed since this landscape was prepared (an answer came from another state). */
  onStale: () => void;
};

export function LandscapePanel(props: Props) {
  return props.selected === null ? <Overview {...props} /> : <Selected {...props} selected={props.selected} />;
}

const H2 = "text-base font-semibold";
const H3 = "mt-5 text-sm font-semibold";

function Swatch({ theme, mode, hollow = false }: { theme: number; mode: Mode; hollow?: boolean }) {
  const colour = themeColour(theme, mode);
  return (
    <span
      aria-hidden="true"
      className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
      style={hollow ? { border: `2px solid ${colour}` } : { backgroundColor: colour }}
    />
  );
}

// ------------------------------------------------------------------------------- nothing selected

function Overview({ model, mode, themeName, filter, setFilter, colourByTheme, setColourByTheme }: Props) {
  const o = model.overview;
  const themes = o.themes.list;
  const toggle = (t: number) => {
    const next = new Set(filter);
    if (next.has(t)) next.delete(t);
    else next.add(t);
    setFilter(next);
  };
  const noTheme = o.conversations.theme.filter((t) => t < 0).length;
  return (
    <div data-testid="landscape-overview-panel">
      <h2 className={H2}>About this landscape</h2>
      <p className={`mt-1 ${MUTED}`}>
        {o.conversations.count.toLocaleString("en-US")} conversations, {o.edges.count.toLocaleString("en-US")} links. Nearby conversations are usually similar, but position is approximate. Lines appear for the
        conversation you point at or select: they are measured similarity, not a stated relationship.
      </p>
      {o.layout.method === "pca" && (
        <p className={`mt-3 ${NOTE.info}`} data-testid="landscape-pca-note">
          This landscape uses a simpler projection (PCA){o.layout.fallback === "too-few" ? " because there are only a few conversations" : o.layout.fallback ? " because the detailed layout couldn't be prepared this time" : ""}: groups overlap more and distances say less.
        </p>
      )}
      <ThemeNote status={o.themes.status} />
      {themes.length > 0 && (
        <>
          <div className="mt-4 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold" id="landscape-themes-title">
              Themes
            </h3>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={colourByTheme} onChange={(e) => setColourByTheme(e.target.checked)} className={`h-4 w-4 ${FOCUS}`} data-testid="landscape-colour-toggle" />
              Colour by theme
            </label>
          </div>
          <p className={`mt-1 ${MUTED}`}>
            The {Math.min(COLOURED_THEMES, themes.length)} largest themes have their own colour; tick themes to show only their conversations (positions don&apos;t change).
          </p>
          <fieldset className="mt-2">
            <legend className="sr-only">Show only these themes</legend>
            <ul className="max-h-64 space-y-0.5 overflow-y-auto pr-1" data-testid="landscape-theme-filter">
              {themes.map((t, i) => (
                <li key={t.id}>
                  <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800">
                    <input type="checkbox" checked={filter.has(i)} onChange={() => toggle(i)} className={`h-4 w-4 shrink-0 ${FOCUS}`} />
                    <Swatch theme={i} mode={mode} />
                    <span className="min-w-0 flex-1 truncate">{themeName(i)}</span>
                    <span className="text-xs text-neutral-600 tabular-nums dark:text-neutral-400">
                      {t.conversations}
                      {t.also > 0 && <span title="also as a secondary theme"> +{t.also}</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          {filter.size > 0 && (
            <button type="button" className={`mt-2 ${BUTTON_SECONDARY} px-3 py-1`} onClick={() => setFilter(new Set())}>
              Show all themes
            </button>
          )}
          <p className={`mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-600 dark:text-neutral-400`}>
            <span className="inline-flex items-center gap-1.5">
              <Swatch theme={COLOURED_THEMES} mode={mode} /> other themes
            </span>
            {noTheme > 0 && (
              <span className="inline-flex items-center gap-1.5">
                <Swatch theme={-1} mode={mode} /> no theme ({noTheme})
              </span>
            )}
            <span>Counts: main theme +also as a secondary theme.</span>
          </p>
        </>
      )}
      <h3 className={H3}>Moving around</h3>
      <p className={`mt-1 ${MUTED}`}>Drag to pan, scroll or pinch to zoom. Titles appear as you zoom in. Select a dot, or find a conversation by title with the search above.</p>
    </div>
  );
}

function ThemeNote({ status }: { status: Landscape["overview"]["themes"]["status"] }) {
  const text =
    status === "preparing"
      ? "Themes are still being prepared for the mind map; they will be added here when ready."
      : status === "absent"
        ? "Themes appear once the mind map has been prepared."
        : status === "unavailable"
          ? "Themes aren't shown: the index changed since the mind map was prepared, or the mind map has no themes."
          : status === "fallback"
            ? "Themes come from grouping whole conversations, because grouping by sections isn't available."
            : null;
  if (!text) return null;
  return (
    <p className={`mt-3 ${NOTE.info}`} data-testid="landscape-theme-note">
      {text}{" "}
      {(status === "absent" || status === "unavailable") && (
        <Link href="/map" className={LINK}>
          Open the mind map
        </Link>
      )}
    </p>
  );
}

// ------------------------------------------------------------------------------- selected

type Load<T> = { status: "loading" } | { status: "ok"; value: T } | { status: "error" };

function Selected({ model, mode, selected, onSelect, themeName, onStale }: Props & { selected: number }) {
  const id = model.overview.conversations.id[selected]!;
  const title = model.titles[selected]!;
  const edges = edgesOf(model, selected);
  const [themes, setThemes] = useState<{ id: string; load: Load<Extract<ConversationThemes, { status: "ok" }>> } | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`/api/graph/conversation?id=${encodeURIComponent(id)}`, { signal: ctrl.signal, headers: { accept: "application/json" } })
      .then((r) => r.json() as Promise<ConversationThemes>)
      .then((r) => {
        if (r.status === "ok" && r.state !== model.overview.state) onStale();
        // Another state, or this landscape's graph is no longer the server's (the index changed,
        // or the server restarted): the page offers to reload.
        if (r.status === "preparing" || r.status === "not-in-graph" || r.status === "absent") onStale();
        setThemes({ id, load: r.status === "ok" ? { status: "ok", value: r } : { status: "error" } });
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setThemes({ id, load: { status: "error" } });
        void e;
      });
    return () => ctrl.abort();
  }, [id, model.overview.state, onStale]);
  const themeLoad: Load<Extract<ConversationThemes, { status: "ok" }>> = themes?.id === id ? themes.load : { status: "loading" };
  const themeIndex = new Map(model.overview.themes.list.map((t, i) => [t.id, i]));

  return (
    <div data-testid="landscape-selected" aria-labelledby="landscape-selected-title">
      <div className="flex items-start justify-between gap-2">
        <h2 id="landscape-selected-title" className={`${H2} min-w-0 break-words`}>
          {title}
        </h2>
        <button type="button" onClick={() => onSelect(null)} className={`shrink-0 rounded-md px-2 py-0.5 text-sm text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800 ${FOCUS}`} aria-label="Clear the selection" title="Clear the selection (Escape)">
          ✕
        </button>
      </div>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <Link href={`/conversations/${encodeURIComponent(id)}`} className={LINK}>
          Open conversation
        </Link>
        <Link href={graphHref({ focus: id })} className={LINK} data-testid="landscape-focus-mode">
          Explore connections
        </Link>
        <Link href={atlasHref({ conversation: id })} className={LINK}>
          Show on the mind map
        </Link>
      </p>

      <h3 className={H3}>Themes</h3>
      <div data-testid="landscape-themes">
        {themeLoad.status === "loading" ? (
          <p className={MUTED}>Loading…</p>
        ) : themeLoad.status === "error" ? (
          <p className={MUTED}>The themes couldn&apos;t be loaded.</p>
        ) : themeLoad.value.memberships.length === 0 ? (
          <p className={MUTED}>{themeLoad.value.themes === "ready" || themeLoad.value.themes === "fallback" ? "Not in any theme." : "Themes aren't available yet (see the overview)."}</p>
        ) : (
          <ul className="mt-1 space-y-1 text-sm">
            {themeLoad.value.memberships.map((m) => {
              const t = themeIndex.get(m.theme) ?? -1;
              return (
                <li key={m.theme} className="flex items-baseline gap-2">
                  <span className="relative top-px">
                    <Swatch theme={t} mode={mode} hollow={!m.primary} />
                  </span>
                  <span className="min-w-0">
                    <span className="text-neutral-600 dark:text-neutral-400">{m.primary ? "Mainly about " : "Also in "}</span>
                    <span className="font-medium">{m.name ?? (t >= 0 ? themeName(t) : "a theme")}</span>
                    {m.via !== "conversation" && <span className="text-xs text-neutral-600 tabular-nums dark:text-neutral-400"> · {Math.round(m.weight * 100)}% of its text</span>}
                    {m.href && (
                      <>
                        {" · "}
                        <Link href={m.href} className={LINK} aria-label={`Go to the part on ${m.name ?? "this theme"}`}>
                          go to the part
                        </Link>
                      </>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <h3 className={H3}>Related conversations ({edges.length})</h3>
      {edges.length > 0 && <p className={`mt-0.5 ${MUTED}`} data-testid="landscape-link-counts">{linkCounts(edges)}</p>}
      {edges.length === 0 ? (
        <p className={`mt-1 ${MUTED}`} data-testid="landscape-no-links">
          No conversation is close enough in meaning to be linked. Its position is approximate: nearby dots aren&apos;t necessarily similar.
        </p>
      ) : (
        <ul className="mt-1 space-y-2" data-testid="landscape-links">
          {edges.map((e) => (
            <LinkItem key={e.edge} model={model} from={selected} e={e} onSelect={onSelect} onStale={onStale} />
          ))}
        </ul>
      )}
      <p className={`mt-4 text-xs text-neutral-600 dark:text-neutral-400`}>
        Similarity is found automatically from the text: a reason to look, not a stated, causal or dependent relationship. Only these links are measured; closeness on the landscape is approximate.
      </p>
    </div>
  );
}

/**
 * What the count above counts (UX audit F6): relationships in both directions. Its own related
 * list (the reader's count, at most 5) and the conversations that list it among theirs.
 */
export function linkCounts(edges: readonly EdgeView[]): string {
  const own = edges.filter((e) => e.inOwnList).length;
  const listIt = edges.length - own;
  const ownText = `${own} in this conversation's related list`;
  return listIt === 0 ? `${ownText}.` : `${ownText}, ${listIt} more ${listIt === 1 ? "lists" : "list"} it among ${listIt === 1 ? "its" : "theirs"}.`;
}

function provenance(e: EdgeView): string {
  if (e.reciprocal) return "each lists the other among its related conversations";
  return e.inOwnList ? "in this conversation's related list" : "this conversation is in its related list";
}

function LinkItem({ model, from, e, onSelect, onStale }: { model: Landscape; from: number; e: EdgeView; onSelect: Props["onSelect"]; onStale: () => void }) {
  const [open, setOpen] = useState(false);
  const [evidence, setEvidence] = useState<Load<Extract<RelationshipEvidence, { status: "ok" }>> | { status: "none" } | null>(null);
  const a = model.overview.conversations.id[from]!;
  const b = model.overview.conversations.id[e.other]!;
  const title = model.titles[e.other]!;
  const why = () => {
    const next = !open;
    setOpen(next);
    if (!next || evidence) return;
    setEvidence({ status: "loading" });
    fetch(`/api/graph/evidence?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`, { headers: { accept: "application/json" } })
      .then((r) => r.json() as Promise<RelationshipEvidence>)
      .then((r) => {
        if (r.status === "ok") setEvidence(r.evidence ? { status: "ok", value: r } : { status: "none" });
        else {
          if (r.status === "preparing" || r.status === "not-related" || r.status === "absent") onStale();
          setEvidence({ status: "error" });
        }
      })
      .catch(() => setEvidence({ status: "error" }));
  };
  const panelId = `why-${e.edge}`;
  return (
    <li className="rounded-md border border-neutral-200 p-2 text-sm dark:border-neutral-800" data-testid="landscape-link">
      <div className="flex items-baseline justify-between gap-2">
        <button type="button" onClick={() => onSelect(e.other, { locate: true })} className={`min-w-0 text-left font-medium break-words text-blue-700 underline-offset-4 hover:underline dark:text-blue-400 ${FOCUS}`} aria-label={`Select ${title}`}>
          {title}
        </button>
        <span className="shrink-0 text-xs text-neutral-600 tabular-nums dark:text-neutral-400" title="Similarity in meaning (0 to 1)">
          {e.similarity.toFixed(2)}
        </span>
      </div>
      <p className="mt-0.5 text-xs text-neutral-600 dark:text-neutral-400" data-testid="landscape-provenance">
        {provenance(e)}
      </p>
      <button type="button" onClick={why} aria-expanded={open} aria-controls={panelId} className={`mt-1 text-xs font-medium text-blue-700 underline underline-offset-4 hover:text-blue-900 dark:text-blue-400 dark:hover:text-blue-300 ${FOCUS}`}>
        Why related?
      </button>
      {open && (
        <div id={panelId} className="mt-2" data-testid="landscape-evidence">
          {evidence === null || evidence.status === "loading" ? (
            <p className={MUTED} role="status">
              Finding the passages…
            </p>
          ) : evidence.status === "error" ? (
            <p className={MUTED}>The passages couldn&apos;t be loaded this time.</p>
          ) : evidence.status === "none" ? (
            <p className={MUTED}>No single passage explains this link well; the conversations are similar overall.</p>
          ) : (
            <div className="space-y-2">
              <Passage label="This conversation" p={evidence.value.evidence!.focus} />
              <Passage label={title} p={evidence.value.evidence!.other} />
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function Passage({ label, p }: { label: string; p: { text: string; messageNumber: number; href: string } }) {
  return (
    <figure>
      <blockquote className="border-l-2 border-neutral-300 pl-2 text-sm whitespace-pre-line text-neutral-800 dark:border-neutral-700 dark:text-neutral-200">{plainPassage(p.text)}</blockquote>
      <figcaption className="mt-0.5 text-xs text-neutral-600 dark:text-neutral-400">
        <span className="break-words">{label}</span>,{" "}
        <Link href={p.href} className={LINK}>
          message {p.messageNumber}
        </Link>
      </figcaption>
    </figure>
  );
}
