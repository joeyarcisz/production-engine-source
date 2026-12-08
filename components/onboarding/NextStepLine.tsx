"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import type {
  OnboardingNextAction,
  OnboardingSnapshot,
} from "@/lib/onboarding-contract";

export const GETTING_STARTED_HREF = "/app/getting-started";

type LineAction = Pick<OnboardingNextAction, "headline" | "label" | "href">;

/**
 * The next step, carried onto every page while a workspace is new.
 *
 * WHY A LINE AND NOT A PANEL. Per-page guidance was removed once already
 * (#385) because a block explaining each page reads as hand-holding to a
 * producer who knows the trade. This is not about the page. It is the one
 * thing THIS workspace should do next, named from its own records ("Send
 * PE-2026-004 to Acme"), in the same muted register as the trial line, and it
 * retires on its own at the first real project or when Getting Started is
 * dismissed (`journeyActive`). An established workspace never sees it.
 *
 * IN FLOW, NEVER ON TOP. No fixed position, no z-index, nothing that covers
 * work: it sits above the page like the trial line and scrolls away with it.
 *
 * FRESHNESS. The layout renders the first value, so there is no flash. A
 * layout is not re-rendered on client navigation, so the line refetches the
 * snapshot when the path changes: saving a first estimate and moving on turns
 * "Price a real job" into "Send PE-2026-004" without a reload. A failed
 * refetch keeps the last step it had rather than inventing one; the step on
 * Getting Started itself is always read fresh.
 */
export function NextStepLine({
  initialAction,
}: {
  initialAction: LineAction | null;
}) {
  const pathname = usePathname();
  const [action, setAction] = useState<LineAction | null>(initialAction);
  const firstPath = useRef(pathname);

  useEffect(() => {
    // The server already rendered the step for the path the page opened on.
    if (pathname === firstPath.current) return;
    const controller = new AbortController();
    fetch("/api/app/onboarding", {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) return;
        const body = (await response.json()) as { snapshot?: OnboardingSnapshot };
        const snapshot = body.snapshot;
        if (!snapshot) return;
        setAction(snapshot.journeyActive ? snapshot.nextAction : null);
      })
      .catch(() => {
        // failure-honesty: silent because this is a hint line that keeps its
        // last step when a refresh fails; nothing the producer asked for is
        // lost, and Getting Started reads the step fresh and reports its own.
      });
    return () => controller.abort();
  }, [pathname]);

  if (!action) return null;
  if (!shouldShowOn(pathname, action.href)) return null;

  return (
    <div
      role="note"
      aria-label="Next step"
      className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 border border-black/15 px-4 py-2 text-xs text-[#2a2722]"
    >
      <span className="font-bold uppercase tracking-wide">Next</span>
      <span>{action.headline}</span>
      <Link href={action.href} className="font-bold underline underline-offset-2">
        {action.label}
      </Link>
      <Link
        href={GETTING_STARTED_HREF}
        className="ml-auto text-[#5c574d] underline underline-offset-2"
      >
        Getting Started
      </Link>
    </div>
  );
}

/**
 * Not on Getting Started, which already leads with the same step, and not on
 * the page the step opens: telling a producer to open the estimate they are
 * looking at is noise.
 */
export function shouldShowOn(pathname: string | null, href: string): boolean {
  if (!pathname) return true;
  if (pathname === GETTING_STARTED_HREF) return false;
  return pathname !== href;
}
