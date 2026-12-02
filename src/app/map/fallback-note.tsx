import type { AtlasFallback } from "@/lib/semantic/topics/atlas";
import { NOTE } from "@/components/styles";

/**
 * Why the section map, the default (D4.1e), isn't shown: over the provisional size safeguard, or
 * its tree could not be computed (D4.1c). Says what is shown instead and what that means: whole
 * conversations, each under one theme, without "also touching on" lists. Shown on every visit
 * while the fallback lasts, so it stays visible as the selection changes; the grouping switch
 * keeps "Sections" as the current choice.
 */
export function FallbackNote({ fallback }: { fallback: AtlasFallback }) {
  return (
    <p role="status" className={`mt-4 max-w-prose ${NOTE.warning}`} data-testid="atlas-fallback">
      {fallback.reason === "too-many-sections" ? (
        <>
          Grouping by sections isn&apos;t available for an archive this size ({fallback.sections.toLocaleString("en-US")} sections; the limit is {fallback.limit.toLocaleString("en-US")}).
        </>
      ) : (
        <>Grouping by sections couldn&apos;t be prepared this time; it will be tried again in a few minutes.</>
      )}{" "}
      Showing whole conversations instead: each conversation is listed under one theme, so the themes it only touches on aren&apos;t shown.
    </p>
  );
}
