"use client";

import { useId, useMemo, useState, type KeyboardEvent } from "react";
import { FOCUS } from "@/components/styles";
import { searchTitles, type Landscape } from "@/lib/semantic/graph/landscape";

/**
 * Finds a conversation in the landscape by title (G1f): a combobox with up to eight suggestions.
 * Choosing one selects it and moves the camera to it; nothing else moves. Titles only: searching
 * the content is the Search page's job. In the list view the same text filters the list.
 */
type Props = {
  model: Landscape;
  query: string;
  setQuery: (q: string) => void;
  themeName: (theme: number) => string;
  onChoose: (i: number) => void;
  /** The list view filters by the query itself: no suggestions there. */
  suggest: boolean;
};

export function LandscapeSearch({ model, query, setQuery, themeName, onChoose, suggest }: Props) {
  const id = useId();
  const listId = `${id}-options`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const results = useMemo(() => (suggest ? searchTitles(model, query, 8) : []), [model, query, suggest]);
  const expanded = suggest && open && query.trim() !== "";
  const choose = (i: number) => {
    onChoose(i);
    setOpen(false);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!expanded) {
      if (e.key === "ArrowDown" && suggest) setOpen(true);
      return;
    }
    if (e.key === "ArrowDown") setActive((a) => Math.min(results.length - 1, a + 1));
    else if (e.key === "ArrowUp") setActive((a) => Math.max(0, a - 1));
    else if (e.key === "Enter" && results[active] !== undefined) choose(results[active]!);
    else if (e.key === "Escape") setOpen(false);
    else return;
    e.preventDefault();
  };
  const c = model.overview.conversations;
  return (
    <div className="relative w-full sm:w-80">
      <label htmlFor={`${id}-input`} className="sr-only">
        Find a conversation by title
      </label>
      <input
        id={`${id}-input`}
        name="title"
        type="search"
        role={suggest ? "combobox" : undefined}
        aria-expanded={suggest ? expanded : undefined}
        aria-controls={suggest ? listId : undefined}
        aria-autocomplete={suggest ? "list" : undefined}
        aria-activedescendant={expanded && results[active] !== undefined ? `${id}-o${active}` : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder="Find a conversation by title…"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        className={`w-full rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm placeholder:text-neutral-500 dark:border-neutral-700 dark:bg-neutral-900 dark:placeholder:text-neutral-400 ${FOCUS}`}
        data-testid="landscape-search"
      />
      {suggest && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Matching conversations"
          hidden={!expanded || results.length === 0}
          className="absolute top-full right-0 left-0 z-20 mt-1 max-h-80 overflow-y-auto rounded-md border border-neutral-300 bg-white py-1 text-sm shadow-lg dark:border-neutral-700 dark:bg-neutral-900"
        >
          {results.map((i, k) => (
              <li
                key={i}
                id={`${id}-o${k}`}
                role="option"
                aria-selected={k === active}
                // Pointer down, not click: the input's blur would close the list first.
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(i);
                }}
                onMouseEnter={() => setActive(k)}
                className={`cursor-pointer px-3 py-1.5 ${k === active ? "bg-blue-50 dark:bg-blue-950/60" : ""}`}
              >
                <span className="block truncate">{model.titles[i]}</span>
                <span className="block truncate text-xs text-neutral-600 dark:text-neutral-400">{c.theme[i]! >= 0 ? themeName(c.theme[i]!) : "No theme"}</span>
              </li>
            ))}
        </ul>
      )}
      {suggest && expanded && results.length === 0 && (
        <p role="status" className="absolute top-full right-0 left-0 z-20 mt-1 rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm text-neutral-600 shadow-lg dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-400">
          No title matches. The Search page searches the text.
        </p>
      )}
    </div>
  );
}
