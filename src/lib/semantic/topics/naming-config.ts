/**
 * The theme-naming setting (D4.1d.1). Pure, no dependencies, so the page, its URL state and the
 * server share one definition.
 *
 * Naming is independent of grouping: it applies to the conversation map and to every section
 * map configuration (`section-config.ts`), and switching it never changes a group.
 * - **`original`:** the earlier rule (`concept-names.ts`): one vocabulary name per theme, each
 *   name used once, no confidence check.
 * - **`improved`:** the rule from the D4.1d naming audit (`theme-labels.ts`, D4.1d.1).
 *
 * **Production (D4.1e):** the improved names on both maps (`PRODUCTION_NAMING`), chosen after the
 * D5 usability evaluation. The original names stay available for evaluation only when the server
 * enables map experiments (`THREADATLAS_MAP_EXPERIMENTS=1`); otherwise the parameter is ignored.
 */

export type ThemeNaming = "original" | "improved";

export const THEME_NAMINGS: readonly ThemeNaming[] = ["original", "improved"];

export const THEME_NAMING_LABELS: Readonly<Record<ThemeNaming, string>> = { original: "Original", improved: "Improved" };

/** The naming in production (D4.1e). */
export const PRODUCTION_NAMING: ThemeNaming = "improved";

/** The naming a URL value names, or the production one (unknown values are ignored, never echoed). */
export function parseThemeNaming(value: string | null | undefined): ThemeNaming {
  return value === "original" ? "original" : PRODUCTION_NAMING;
}
