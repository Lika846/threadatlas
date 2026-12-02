"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { LINK } from "@/components/styles";

/**
 * "Being found…" while work continues on the server (G1c.1: related conversations and
 * connections, computed off the server's main thread). A polite status line says so, once.
 *
 * - **With JavaScript:** the page refreshes itself a moment after each refresh has finished
 *   (never overlapping), until the result replaces this line; after `maxTries` it stops and
 *   says it is taking longer than expected.
 * - **Without JavaScript:** "Check again" reloads the page.
 */
export function PendingRefresh({ message, href, intervalMs = 1_000, maxTries = 90 }: { message: string; href: string; intervalMs?: number; maxTries?: number }) {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (refreshing || tries >= maxTries) return;
    const timer = setTimeout(() => {
      setTries((n) => n + 1);
      startTransition(() => router.refresh());
    }, intervalMs);
    return () => clearTimeout(timer);
  }, [refreshing, tries, maxTries, intervalMs, router]);
  return (
    <p role="status" className="text-sm text-neutral-700 dark:text-neutral-300" data-testid="pending-refresh">
      {tries >= maxTries ? "This is taking longer than expected." : message}{" "}
      <a href={href} className={LINK}>
        Check again
      </a>
    </p>
  );
}
