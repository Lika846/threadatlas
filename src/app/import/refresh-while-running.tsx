"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** How often the import page re-reads the server while an import is in progress. */
export const RUNNING_REFRESH_MS = 2_000;

/**
 * Re-renders the page's server components every 2 s while it is mounted and the page is
 * visible (UX audit F1). The Last import panel mounts it only while an import is in progress,
 * so it stops by itself once the import has finished.
 */
export function RefreshWhileRunning() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, RUNNING_REFRESH_MS);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}
