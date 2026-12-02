/**
 * The global graph's read-only HTTP endpoints (G1e), for the overview page (G1f). Server-only.
 *
 * - `GET /api/graph`: the overview (`overview`), waiting at most `OVERVIEW_WAIT_MS` for a
 *   preparation; otherwise `{ status: "preparing" }`, and the page asks again.
 * - `GET /api/graph/evidence?a=<id>&b=<id>`: the passages explaining one relationship of the
 *   current graph (`relationshipEvidence`), computed on inspection.
 *
 * Both return imported titles and passages, so they check the request themselves as route
 * handlers must (plan amendments A6, A11), although the proxy also runs for them: the Host must
 * be a loopback name (DNS rebinding), and a browser request must come from this app itself
 * (`Sec-Fetch-Site`: same-origin or none). Responses are JSON, never cached, and carry no error
 * details (they could name stored data); nothing is logged.
 */
import { getDb, type DbClient } from "../../db/client";
import { checkRequestHost } from "../../host-validation";
import { RelatedUnavailableError } from "../related/related-host.ts";
import { conversationThemes, overviewJson, relationshipEvidence } from "./global-graph.ts";

/** How long a request for the overview waits for a running preparation. */
export const OVERVIEW_WAIT_MS = 2_000;
/** Conversation ids are cuids; anything else is refused before reaching the database. */
const ID = /^[a-z0-9_-]{1,64}$/i;

const HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: HEADERS });

/** Null when the request may read the graph, else the refusal. */
export function refuse(request: Request): Response | null {
  if (!checkRequestHost(request.headers).ok) return json(403, { status: "forbidden" });
  const site = request.headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin" && site !== "none") return json(403, { status: "forbidden" });
  return null;
}

export type GraphHttpDeps = { db?: () => DbClient };

export async function handleGraphOverview(request: Request, deps: GraphHttpDeps = {}): Promise<Response> {
  const refused = refuse(request);
  if (refused) return refused;
  try {
    const body = await overviewJson((deps.db ?? getDb)(), { wait: OVERVIEW_WAIT_MS });
    return new Response(body, { status: 200, headers: HEADERS });
  } catch (e) {
    return json(e instanceof RelatedUnavailableError ? 503 : 500, { status: "unavailable" });
  }
}

/** `GET /api/graph/conversation?id=<id>`: one conversation's theme associations and supporting sections (G1f). */
export async function handleGraphConversation(request: Request, deps: GraphHttpDeps = {}): Promise<Response> {
  const refused = refuse(request);
  if (refused) return refused;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!ID.test(id)) return json(400, { status: "invalid" });
  try {
    return json(200, await conversationThemes((deps.db ?? getDb)(), id));
  } catch {
    return json(500, { status: "unavailable" });
  }
}

export async function handleGraphEvidence(request: Request, deps: GraphHttpDeps = {}): Promise<Response> {
  const refused = refuse(request);
  if (refused) return refused;
  const params = new URL(request.url).searchParams;
  const a = params.get("a") ?? "";
  const b = params.get("b") ?? "";
  if (!ID.test(a) || !ID.test(b)) return json(400, { status: "invalid" });
  try {
    return json(200, await relationshipEvidence((deps.db ?? getDb)(), a, b));
  } catch (e) {
    return json(e instanceof RelatedUnavailableError ? 503 : 500, { status: "unavailable" });
  }
}
