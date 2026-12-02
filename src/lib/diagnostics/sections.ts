/**
 * D2: section-based grouping (`npm run diagnose:sections`, `docs/spikes/d2-sections/`). Since
 * D4.1a the implementation is the production one (`src/lib/semantic/sections/`): segmentation
 * (`segment.ts`) and the section tree with D2's association rule (`group.ts`). This module
 * re-exports it under the names the diagnostics and spike scripts use, so they measure exactly
 * what the product runs.
 */
export { depthAt, gapScores, segment, SECTION_DEFAULTS, type Section, type SectionOptions, type Segmentation, type Turn } from "../semantic/sections/segment.ts";
export { groupSections, type Association, type SectionGrouping } from "../semantic/sections/group.ts";
