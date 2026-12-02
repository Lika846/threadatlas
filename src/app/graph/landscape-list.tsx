"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { BUTTON_SECONDARY, FOCUS, LINK, MUTED } from "@/components/styles";
import { degreeOf, filterMatch, normalise, type Landscape, type Mode, themeColour } from "@/lib/semantic/graph/landscape";

/**
 * The landscape as a list (G1f): the accessible equivalent of the drawing, and the view without
 * WebGL. Every conversation is reachable by its title (the search box filters, the theme filter
 * applies), but only `PAGE` rows are rendered at a time: "Show more" adds the next ones, so a
 * 10,000-conversation archive never puts 10,000 rows in the page. Rows are in the landscape's
 * theme order (largest theme first, then title), so neighbours in meaning tend to be near.
 */
export const PAGE = 50;

type Props = {
  model: Landscape;
  mode: Mode;
  query: string;
  filter: ReadonlySet<number>;
  themeName: (theme: number) => string;
  selected: number | null;
  /** Select a conversation; `locate` also shows it in the drawing (when it can be drawn). */
  onSelect: (i: number, how: { locate: boolean }) => void;
  canDraw: boolean;
};

export function LandscapeList({ model, mode, query, filter, themeName, selected, onSelect, canDraw }: Props) {
  const order = useMemo(() => {
    const c = model.overview.conversations;
    const idx = Array.from({ length: model.count }, (_, i) => i);
    // No theme last; then title (locale-independent) for a stable order.
    const rank = (t: number) => (t < 0 ? Number.MAX_SAFE_INTEGER : t);
    return idx.sort((x, y) => rank(c.theme[x]!) - rank(c.theme[y]!) || (model.keys[x]! < model.keys[y]! ? -1 : model.keys[x]! > model.keys[y]! ? 1 : x - y));
  }, [model]);
  const words = normalise(query).split(" ").filter(Boolean);
  const matches = useMemo(
    () => order.filter((i) => (filter.size === 0 || filterMatch(model, i, filter) !== "none") && words.every((w) => model.keys[i]!.includes(w))),
    // `words` is derived from `query`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [order, filter, query, model],
  );
  const [shown, setShown] = useState({ key: "", n: PAGE });
  const key = `${query}|${[...filter].join(",")}`;
  const n = shown.key === key ? shown.n : PAGE;
  const c = model.overview.conversations;
  return (
    <section aria-labelledby="landscape-list-title" data-testid="landscape-list">
      <h2 id="landscape-list-title" className="text-base font-semibold">
        Conversations in the landscape
      </h2>
      <p className={`mt-1 ${MUTED}`} aria-live="polite" data-testid="landscape-list-count">
        {matches.length === model.count ? `All ${model.count.toLocaleString("en-US")} conversations` : `${matches.length.toLocaleString("en-US")} of ${model.count.toLocaleString("en-US")} conversations`}
        {matches.length > n ? `, showing the first ${n.toLocaleString("en-US")}` : ""}.
      </p>
      {matches.length === 0 ? (
        <p className="mt-3">No conversation title matches. Search by content on the <Link href="/search" className={LINK}>Search</Link> page.</p>
      ) : (
        <ul className="mt-3 divide-y divide-neutral-200 dark:divide-neutral-800">
          {matches.slice(0, n).map((i) => {
            const t = c.theme[i]!;
            const links = degreeOf(model, i);
            return (
              <li key={i} className={`flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 ${i === selected ? "bg-blue-50 dark:bg-blue-950/40" : ""}`} aria-current={i === selected ? "true" : undefined} data-testid="landscape-list-row">
                <span aria-hidden="true" className="relative top-0.5 inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: themeColour(t, mode) }} />
                <Link href={`/conversations/${encodeURIComponent(c.id[i]!)}`} className={`${LINK} min-w-0 break-words`}>
                  {model.titles[i]}
                </Link>
                <span className="text-xs text-neutral-600 dark:text-neutral-400">
                  {t >= 0 ? themeName(t) : "No theme"} · {links === 0 ? "no links" : links === 1 ? "1 link" : `${links} links`}
                </span>
                <button type="button" onClick={() => onSelect(i, { locate: canDraw })} className={`ml-auto rounded px-1 text-xs font-medium text-blue-700 underline underline-offset-4 hover:text-blue-900 dark:text-blue-400 dark:hover:text-blue-300 ${FOCUS}`} aria-label={`${canDraw ? "Show in the landscape" : "Select"}: ${model.titles[i]}`}>
                  {canDraw ? "Show in the landscape" : "Select"}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {matches.length > n && (
        <button type="button" className={`mt-3 ${BUTTON_SECONDARY}`} onClick={() => setShown({ key, n: n + PAGE })} data-testid="landscape-list-more">
          Show {Math.min(PAGE, matches.length - n)} more
        </button>
      )}
    </section>
  );
}
