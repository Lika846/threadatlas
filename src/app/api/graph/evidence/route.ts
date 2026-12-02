import { handleGraphEvidence } from "@/lib/semantic/graph/global-http";

/**
 * One relationship's evidence in the global graph (G1e), computed when it is inspected:
 * `?a=<conversation id>&b=<conversation id>`. Read-only JSON; the handler checks Host and the
 * request's site itself (`global-http.ts`). Other methods get Next.js's 405.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request): Promise<Response> {
  return handleGraphEvidence(request);
}
