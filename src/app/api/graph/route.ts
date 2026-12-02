import { handleGraphOverview } from "@/lib/semantic/graph/global-http";

/**
 * The global graph's overview (G1e): read-only JSON for the overview page (G1f). The handler
 * checks Host and the request's site itself (`global-http.ts`). Other methods get Next.js's 405.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request): Promise<Response> {
  return handleGraphOverview(request);
}
