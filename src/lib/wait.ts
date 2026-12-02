/**
 * Waiting a bounded time for work that keeps going (G1c.1). Pure.
 *
 * Pages ask for related conversations and connections, which are computed off the server's
 * main thread; the first time in an index state that can take seconds. A page waits at most a
 * short while, then shows that the work is in progress, and the work continues, so the next
 * request finds its result.
 */

/** How long a page waits for related conversations or connections before saying they're being found. */
export const PAGE_WAIT_MS = 2_000;

export type Waited<T> = { done: true; value: T } | { done: false };

/** The promise's value if it settles within `ms`; otherwise `{ done: false }`, leaving it running. Never rejects for `p`. */
export function waitAtMost<T>(p: Promise<T>, ms: number): Promise<Waited<T>> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<Waited<T>>((resolve) => {
    timer = setTimeout(() => resolve({ done: false }), ms);
  });
  const settled = p.then((value): Waited<T> => ({ done: true, value }));
  // A rejection after the wait has ended must not go unhandled; callers catch what they await.
  settled.catch(() => undefined);
  return Promise.race([settled, late]).finally(() => clearTimeout(timer));
}
