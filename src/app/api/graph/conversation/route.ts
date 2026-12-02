import { handleGraphConversation } from "@/lib/semantic/graph/global-http";

/**
 * One conversation's theme associations in the global graph (G1f), with links to its supporting
 * sections: `?id=<conversation id>`. Read-only JSON; the handler checks Host and the request's
 * site itself (`global-http.ts`). Other methods get Next.js's 405.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request): Promise<Response> {
  return handleGraphConversation(request);
}
