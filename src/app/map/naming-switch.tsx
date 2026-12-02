import Link from "next/link";
import { atlasHref, type AtlasParams } from "@/lib/semantic/topics/atlas-view";
import { THEME_NAMING_LABELS, THEME_NAMINGS } from "@/lib/semantic/topics/naming-config";

/**
 * Chooses how themes are named, for evaluation (D4.1d.1): the original rule or the improved one
 * (`naming-config.ts`). Independent of the grouping and of the section map's configuration, so it
 * is shown on both maps, and only when the server enables map experiments; the page decides.
 *
 * Links like the other switches: server-rendered, the current one marked with `aria-current`,
 * usable by keyboard, screen reader and without JavaScript. Switching changes names only, so it
 * keeps everything else: the grouping, its configuration, the selection and the small-screen view.
 */

const TAB = "rounded-md px-2.5 py-1 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600";
const tabClass = (current: boolean) =>
  `${TAB} ${current ? "bg-amber-200 text-neutral-900 dark:bg-amber-300" : "text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"}`;

export function NamingSwitch({ params }: { params: Pick<AtlasParams, "method" | "config" | "naming" | "theme" | "topic" | "view"> }) {
  return (
    <nav aria-label="Theme naming" className="mt-2 flex flex-wrap items-center gap-1" data-testid="naming-switch">
      <span className="mr-1 text-sm text-neutral-600 dark:text-neutral-400" aria-hidden="true">
        Theme names (evaluation)
      </span>
      {THEME_NAMINGS.map((naming) => {
        const current = params.naming === naming;
        return (
          <Link
            key={naming}
            href={atlasHref({ method: params.method, config: params.config, naming, theme: params.theme, topic: params.topic, view: params.view })}
            scroll={false}
            aria-current={current ? "page" : undefined}
            className={tabClass(current)}
          >
            {THEME_NAMING_LABELS[naming]}
          </Link>
        );
      })}
    </nav>
  );
}
