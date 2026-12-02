/**
 * The global graph's parameters and safeguards (G1e). No dependencies: read by the server (the
 * cache key) and by the graph worker. Semantics are not here: the edges use the related list's
 * own `RELATED_LIMIT` and `RELATED_FLOOR` (`similarity.ts`), unchanged.
 */

/** Bump with any change to how the graph is prepared that its parameters don't show. */
export const GRAPH_VERSION = 1;

/**
 * The approved layout (G1e.0, owner's final decision after the visual review of the synthetic
 * sheets, column 4): UMAP on the 15 nearest neighbours, PCA start, `minDist` 0.5, seed 1. The PCA
 * start's own seed and iterations are the spike's. Part of the cache key.
 */
export const LAYOUT = { method: "umap", init: "pca", minDist: 0.5, neighbours: 15, seed: 1, pcaSeed: 7, pcaIterations: 100 } as const;

/**
 * Size safeguard: above this many indexed conversations no graph is prepared ("too-large"). The
 * exact neighbours are quadratic: 27–29 s at 10,000 on the development Mac (G1e.0), so about
 * 65 s here. Provisional, like the section map's.
 */
export const GRAPH_MAX_CONVERSATIONS = 15_000;
/** Resource safeguard: above this many, the PCA layout instead of UMAP (umap-js's own peak: 714 MB at 10,000, G1e.0). */
export const UMAP_MAX_CONVERSATIONS = 12_000;
/** UMAP's time budget; past it, the PCA layout (12–14 s at 10,000 in G1e.0). */
export const UMAP_BUDGET_MS = 120_000;
/** The whole graph worker's time limit (neighbours and layout); past it the worker is stopped. */
export const GRAPH_TIME_LIMIT_MS = 600_000;
/**
 * The graph worker's V8 old-generation heap limit (`resourceLimits.maxOldGenerationSizeMb`): past
 * it the worker stops (out of memory), never the server. It does not count ArrayBuffer memory
 * (vectors, neighbour, edge and position arrays), the young generation or native overhead, so it
 * does not bound resident memory (10,000 conversations: heap peak 161 MB, RSS +0.5 GB). A guard
 * against a runaway layout, not a memory budget. Internal constant, not a user setting.
 */
export const GRAPH_HEAP_LIMIT_MB = 2_048;
