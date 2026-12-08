"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  APP_NAV,
  APP_NAV_SECTION_LABELS,
  sidebarRows,
  isAppNavItemActive,
  type AppNavItem,
} from "@/lib/app-nav";
import type { AppSection } from "@/lib/section-permissions";

/** Consecutive rows that share a `section`, in menu order. */
function groupBySection(items: readonly AppNavItem[]) {
  const runs: { section: AppNavItem["section"]; items: AppNavItem[] }[] = [];
  for (const item of items) {
    const last = runs[runs.length - 1];
    if (last && last.section === item.section) last.items.push(item);
    else runs.push({ section: item.section, items: [item] });
  }
  return runs;
}

export function AppNav({
  label = "Primary",
  onNavigate,
  role,
  sections,
}: {
  label?: string;
  onNavigate?: () => void;
  /**
   * This membership's role, in the PERSISTED case ("OWNER", not "owner"), which
   * is what `holdsWorkspaceAdmin` compares against. The System screens need an
   * administrator rather than a section, and without this the menu offered them
   * to anyone holding `system`, who clicked and was redirected to /app/account.
   */
  role: string;
  /**
   * Sections this membership holds, decided on the server (app/app/layout.tsx)
   * and passed down. Hiding a link here is a courtesy, not the boundary: the
   * page and route gates refuse the request regardless of what the menu shows,
   * so a forged prop reveals nothing. What it prevents is the menu offering a
   * door that answers 404, or a redirect back to the account page.
   */
  sections: readonly AppSection[];
}) {
  const pathname = usePathname() ?? "";
  const items = sidebarRows(APP_NAV, { role, sections });

  return (
    <nav className="app-shell-nav" aria-label={label}>
      {groupBySection(items).map((run, index) => {
        const heading = run.section
          ? APP_NAV_SECTION_LABELS[run.section]
          : null;
        return (
          <div
            key={run.section ?? run.items[0].href}
            role={heading ? "group" : undefined}
            aria-label={heading ?? undefined}
            className={`app-nav-section pb-1 ${
              index > 0 ? "border-t border-card-border" : ""
            }`}
          >
            {heading ? (
              <div className="sidebar-label px-4 pb-1 pt-4 font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-[0.22em] text-muted">
                {heading}
              </div>
            ) : null}
            {run.items.map((item) => (
              <AppNavRow
                key={item.label}
                item={item}
                pathname={pathname}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        );
      })}
    </nav>
  );
}

/**
 * Every sidebar row is a link. A group of pages is one row whose pages are
 * tabs on the page (see `AppNavItem.tabs`), so nothing here opens or closes.
 */
function AppNavRow({
  item,
  pathname,
  onNavigate,
}: {
  item: AppNavItem;
  pathname: string;
  onNavigate?: () => void;
}) {
  const active = isAppNavItemActive(pathname, item);
  return (
    <div className="app-nav-row">
      <Link
        href={item.href}
        title={item.label}
        className={`flex items-center gap-3 px-4 py-2 transition-colors duration-150 hover:text-white focus:outline-none focus:ring-1 focus:ring-steel/40 ${
          active ? "text-white" : "text-steel"
        }`}
        aria-current={active ? "page" : undefined}
        onClick={onNavigate}
      >
        <CompactNavIcon label={item.label} />
        <span className="sidebar-label font-[family-name:var(--font-heading)] text-[11px] uppercase tracking-widest">
          {item.label}
        </span>
      </Link>
    </div>
  );
}


const NAV_ICON_PATHS: Record<string, string[]> = {
  Crew: [
    "M9 7.5a3 3 0 11-6 0 3 3 0 016 0zM21 7.5a3 3 0 11-6 0 3 3 0 016 0z",
    "M1.5 19.5a4.5 4.5 0 019 0M13.5 19.5a4.5 4.5 0 019 0",
  ],
  Wrap: [
    "M4.5 3.75h15v16.5l-3-2.25-2.25 2.25L12 18l-2.25 2.25L7.5 18l-3 2.25z",
    "M8.25 8.25h7.5M8.25 12h7.5",
  ],
  "AI Estimate": [
    "M5.25 3.75h13.5v16.5H5.25z",
    "M8.25 7.5h7.5M8.25 11.25h3M8.25 15h3M14.25 11.25v3.75M12.75 13.5h3",
  ],
  Contacts: [
    "M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0z",
    "M4.5 20.1a7.5 7.5 0 0115 0A17.9 17.9 0 0112 21.75 17.9 17.9 0 014.5 20.1z",
  ],
  Bids: [
    "M3.75 4.5h6.75v6.75H3.75zM13.5 4.5h6.75v6.75H13.5zM3.75 14.25h6.75V21H3.75zM13.5 14.25h6.75V21H13.5z",
  ],
  Projects: ["M3.75 6.75h6l1.5 1.5h9v10.5h-16.5z"],
  Money: [
    "M12 6v12m-3-2.8.9.65c1.17.88 3.07.88 4.24 0 1.17-.88 1.17-2.3 0-3.18C13.54 12.22 12.77 12 12 12c-.73 0-1.45-.22-2-.66-1.1-.88-1.1-2.3 0-3.18 1.11-.88 2.9-.88 4.01 0l.41.33",
    "M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
  ],
  Resources: [
    "M3.75 9.35V21m16.5 0V9.35M2.25 21h19.5M6 13.5h4.5V18H6zM13.5 13.5H18V21h-4.5z",
    "M3.75 9.35a3 3 0 003.75-.62A3 3 0 009.75 9.75 3 3 0 0012 8.73a3 3 0 002.25 1.02 3 3 0 002.25-1.02 3 3 0 003.75.62",
    "M3.75 9.35a3 3 0 01-.62-4.72L4.32 3.44A1.5 1.5 0 015.38 3h13.24a1.5 1.5 0 011.06.44l1.19 1.19a3 3 0 01-.62 4.72",
  ],
  Documents: [
    "M6 2.25h7.5l4.5 4.5v15H6z",
    "M13.5 2.25v4.5H18M9 12h6M9 15.75h6",
  ],
  Files: [
    "M6 2.25h7.5l4.5 4.5v15H6z",
    "M13.5 2.25v4.5H18M9 12h6M9 15.75h6",
  ],
  Library: [
    "M4.5 4.5h6.75v15H4.5zM12.75 4.5h6.75v15h-6.75z",
    "M11.25 6.75h1.5",
  ],
  Gear: [
    "M3.75 7.5h16.5l-.63 10.63a2.25 2.25 0 01-2.24 2.12H6.62a2.25 2.25 0 01-2.24-2.12z",
    "M2.25 3.75h19.5V7.5H2.25zM10 11.25h4",
  ],
  Calendar: ["M4.5 5.25h15v15h-15z", "M8.25 3v4.5M15.75 3v4.5M4.5 9.75h15"],
  "New Job": ["M12 5v14M5 12h14"],
  Pipeline: ["M4.5 19.5V4.5M4.5 19.5h15M8.25 15v-3M12 15V9M15.75 15V6"],
  Estimates: [
    "M12 6v12m-3-2.8.9.65c1.17.88 3.07.88 4.24 0 1.17-.88 1.17-2.3 0-3.18C13.54 12.22 12.77 12 12 12c-.73 0-1.45-.22-2-.66-1.1-.88-1.1-2.3 0-3.18 1.11-.88 2.9-.88 4.01 0l.41.33",
    "M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
  ],
  "Rate Catalog": [
    "M9.57 3H5.25A2.25 2.25 0 003 5.25v4.32c0 .6.24 1.17.66 1.59l9.58 9.58c.7.7 1.78.87 2.61.33a18.1 18.1 0 005.22-5.22c.54-.83.37-1.91-.33-2.61L11.16 3.66A2.25 2.25 0 009.57 3z",
    "M6 6h.01",
  ],
  Locations: [
    "M19.5 10.5c0 7.14-7.5 11.25-7.5 11.25S4.5 17.64 4.5 10.5a7.5 7.5 0 1115 0z",
    "M15 10.5a3 3 0 11-6 0 3 3 0 016 0z",
  ],
  Vendors: [
    "M3.75 9.35V21m16.5 0V9.35M2.25 21h19.5M6 13.5h4.5V18H6zM13.5 13.5H18V21h-4.5z",
  ],
  Quotes: [
    "M6 2.25h7.5l4.5 4.5v15H6z",
    "M13.5 2.25v4.5H18M9 12h6M9 15.75h4.5",
  ],
  Network: [
    "M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0z",
    "M4.5 20.1a7.5 7.5 0 0115 0",
  ],
};

function CompactNavIcon({ label }: { label: string }) {
  const paths = NAV_ICON_PATHS[label] ?? ["M5 5h14v14H5z"];
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      className="app-nav-compact-icon"
      aria-hidden="true"
    >
      {paths.map((path) => (
        <path
          key={path}
          d={path}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}
