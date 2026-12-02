import Link from "next/link";
import { atlasHref, type AtlasParams } from "@/lib/semantic/topics/atlas-view";
import { SECTION_CONFIG_LABELS, SECTION_CONFIGS } from "@/lib/semantic/topics/section-config";

/**
 * Chooses the section map's configuration for evaluation (D4.1d): A baseline, B adaptive themes,
 * C adaptive themes with chunk votes, the production default since D4.1e (`section-config.ts`).
 * Shown only on the section map and only when the server enables map experiments; the page
 * decides.
 *
 * Links like the grouping switch: server-rendered, the current one marked with `aria-current`,
 * usable by keyboard, screen reader and without JavaScript. Switching keeps the selected theme or
 * topic when the other configuration has it (B and C share their themes; A's may differ, and an
 * unknown id shows the overview), the naming (D4.1d.1) and the small-screen view.
 */

const TAB = "rounded-md px-2.5 py-1 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600";
const tabClass = (current: boolean) =>
  `${TAB} ${current ? "bg-amber-200 text-neutral-900 dark:bg-amber-300" : "text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"}`;

export function ConfigSwitch({ params }: { params: Pick<AtlasParams, "config" | "naming" | "theme" | "topic" | "view"> }) {
  return (
    <nav aria-label="Section map configuration" className="mt-2 flex flex-wrap items-center gap-1" data-testid="config-switch">
      <span className="mr-1 text-sm text-neutral-600 dark:text-neutral-400" aria-hidden="true">
        Configuration (evaluation)
      </span>
      {SECTION_CONFIGS.map((config) => {
        const current = params.config === config;
        const { letter, label } = SECTION_CONFIG_LABELS[config];
        return (
          <Link
            key={config}
            href={atlasHref({ method: "sections", config, naming: params.naming, theme: params.theme, topic: params.topic, view: params.view })}
            scroll={false}
            aria-current={current ? "page" : undefined}
            className={tabClass(current)}
          >
            {letter}: {label}
          </Link>
        );
      })}
    </nav>
  );
}
