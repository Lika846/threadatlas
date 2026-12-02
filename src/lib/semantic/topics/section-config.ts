/**
 * Configurations of the section map (D4.1d, ADR 0003 decisions 4 and 5). Pure, no dependencies,
 * so the page, its URL state and the server share one definition.
 *
 * Every configuration uses D2's segmentation and the same section tree; only the choice of
 * themes and the secondary associations differ. The parameters are frozen research results:
 * - **A, `baseline`:** D2's themes and associations (the section map as in D4.1c);
 * - **B, `adaptive`:** the adaptive cut frozen in D3d (minimum share 0.025, shed pieces kept);
 * - **C, `adaptive-votes`:** B plus chunk votes frozen in D3c (σ = 0.2), which may only add
 *   secondary associations to existing themes.
 *
 * **Production (D4.1e):** the section map is C (`PRODUCTION_SECTION_CONFIG`), chosen after the D5
 * usability evaluation (ADR 0003 decision 8). A and B stay available for evaluation only when the
 * server enables map experiments (`THREADATLAS_MAP_EXPERIMENTS=1`, read by the page and the
 * atlas); otherwise the parameter is ignored like any unknown one, and only C is prepared.
 */

export type SectionConfig = "baseline" | "adaptive" | "adaptive-votes";

export const SECTION_CONFIGS: readonly SectionConfig[] = ["baseline", "adaptive", "adaptive-votes"];

/** What each configuration changes: the cut of the section tree, and whether chunk votes add secondaries. */
export const SECTION_CONFIG_PARTS: Readonly<Record<SectionConfig, { cut: "d2" | "adaptive"; votes: boolean }>> = {
  baseline: { cut: "d2", votes: false },
  adaptive: { cut: "adaptive", votes: false },
  "adaptive-votes": { cut: "adaptive", votes: true },
};

/** Labels for the evaluation selector: a letter for notes, and what the configuration does. */
export const SECTION_CONFIG_LABELS: Readonly<Record<SectionConfig, { letter: string; label: string }>> = {
  baseline: { letter: "A", label: "Baseline" },
  adaptive: { letter: "B", label: "Adaptive themes" },
  "adaptive-votes": { letter: "C", label: "Adaptive themes + chunk votes" },
};

/** The section map's configuration in production (D4.1e): adaptive themes with chunk votes. */
export const PRODUCTION_SECTION_CONFIG: SectionConfig = "adaptive-votes";

/** The configuration a URL value names, or the production one (unknown values are ignored, never echoed). */
export function parseSectionConfig(value: string | null | undefined): SectionConfig {
  return SECTION_CONFIGS.find((c) => c === value) ?? PRODUCTION_SECTION_CONFIG;
}

/** Whether the server offers the evaluation settings (configurations A and B, the original names): an explicit opt-in, off by default. */
export function mapExperimentsEnabled(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return env.THREADATLAS_MAP_EXPERIMENTS === "1";
}
