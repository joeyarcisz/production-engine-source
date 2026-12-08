"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * Tab strip for the Person detail surface. Each tab maps to a sub-route
 * under /app/people/[id]/. Clicking a tab is a real navigation, not a
 * client-side state swap. This keeps URLs shareable and the back button
 * functional. The surrounding `layout.tsx` stays mounted across tab
 * switches so the header doesn't refetch.
 *
 * Active state is derived from the URL (pathname) so it stays correct
 * across hard reloads, deep links, and back-button traversal.
 */

interface PersonDetailTabsProps {
  personId: string;
}

interface TabDef {
  label: string;
  /** Path segment under /app/people/[id]/. "" = overview (index). */
  segment: "" | "engagements" | "rate-cards" | "documents" | "activity";
}

const TABS: readonly TabDef[] = [
  { label: "Overview", segment: "" },
  { label: "Jobs", segment: "engagements" },
  { label: "Rate cards", segment: "rate-cards" },
  { label: "Documents", segment: "documents" },
  { label: "Activity", segment: "activity" },
];

export default function PersonDetailTabs({ personId }: PersonDetailTabsProps) {
  const pathname = usePathname() ?? "";
  const base = `/app/people/${personId}`;
  return (
    <nav
      className="border-b border-card-border"
      aria-label="Person detail sections"
    >
      <div className="flex flex-wrap items-end gap-6 px-4 sm:px-6">
        {TABS.map((tab) => {
          const href = tab.segment ? `${base}/${tab.segment}` : base;
          // Overview is the index: match only on EXACT base. Other tabs
          // match if their segment is the path's first child of base.
          const active =
            tab.segment === ""
              ? pathname === base
              : pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={tab.segment}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`relative pb-2 text-xs sm:text-sm uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors ${
                active ? "text-white" : "text-muted hover:text-steel"
              }`}
            >
              {tab.label}
              {active ? (
                <span className="absolute left-0 right-0 -bottom-px h-px bg-white" />
              ) : null}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
