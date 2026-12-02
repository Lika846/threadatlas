import Link from "next/link";
import { atlasHref, type AtlasParams } from "@/lib/semantic/topics/atlas-view";

/**
 * Switches between the section map (the default since D4.1e) and the map of whole conversations
 * (D4.1c). Two links, the current one marked with `aria-current`; server-rendered, so it works
 * with a keyboard, a screen reader and without JavaScript, and it is shown while the map is
 * prepared.
 *
 * The current choice is the requested one (`params.method`): when the section map falls back to
 * whole conversations, "Sections" stays current and the page says why. Switching keeps the
 * small-screen view, and with map experiments the section map's configuration (D4.1d) and the
 * naming (D4.1d.1), but not the selection, whose ids belong to one method. The chosen grouping
 * is then kept in every map link (`atlas-view.ts`). The k-means baseline is neither (it is
 * reached from the conversation map's footer).
 */

const TAB = "rounded-md px-3 py-1.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600";
const tabClass = (current: boolean) =>
  `${TAB} ${current ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900" : "text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"}`;

export function MethodSwitch({ params }: { params: Pick<AtlasParams, "method" | "config" | "naming" | "view"> }) {
  const options = [
    { method: "sections", label: "Sections" },
    { method: "topics", label: "Whole conversations" },
  ] as const;
  return (
    <nav aria-label="Grouping" className="mt-4 flex flex-wrap items-center gap-1" data-testid="method-switch">
      <span className="mr-1 text-sm text-neutral-600 dark:text-neutral-400" aria-hidden="true">
        Group by
      </span>
      {options.map((o) => {
        const current = params.method === o.method;
        return (
          <Link key={o.method} href={atlasHref({ method: o.method, config: params.config, naming: params.naming, view: params.view })} scroll={false} aria-current={current ? "page" : undefined} className={tabClass(current)}>
            {o.label}
          </Link>
        );
      })}
    </nav>
  );
}
