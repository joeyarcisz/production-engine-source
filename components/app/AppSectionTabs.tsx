"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  isAppNavItemActive,
  sectionTabsFor,
  type AppNavItem,
} from "@/lib/app-nav";
import type { AppSection } from "@/lib/section-permissions";

/**
 * The tab strip across the top of every page in a `tabs` group (see
 * `AppNavItem.tabs`). Drawn by the shell, not by the pages, so a page joins
 * its group's strip by being listed in lib/app-nav.ts and nothing else.
 */
export function AppSectionTabs({
  role,
  sections,
}: {
  role: string;
  sections: readonly AppSection[];
}) {
  const pathname = usePathname() ?? "";
  const strip = sectionTabsFor(pathname, { role, sections });
  if (!strip) return null;

  const activeHref = strip.tabs.filter((tab) => isAppNavItemActive(pathname, tab))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  // Adjacent children sharing a `tabGroup` draw as one dropdown tab.
  const entries: (AppNavItem | { group: string; items: AppNavItem[] })[] = [];
  for (const tab of strip.tabs) {
    const last = entries[entries.length - 1];
    if (tab.tabGroup && last && "group" in last && last.group === tab.tabGroup) {
      last.items.push(tab);
    } else if (tab.tabGroup) {
      entries.push({ group: tab.tabGroup, items: [tab] });
    } else {
      entries.push(tab);
    }
  }

  return (
    // The paper class carries the page's colour tokens; its full-height ground
    // is for pages, so it is switched off here or the strip fills the screen.
    <div className="admin-paper border-b border-card-border" style={{ minHeight: 0 }}>
      <nav
        aria-label={`${strip.label} sections`}
        className="flex items-end gap-5 overflow-x-auto px-4 pt-3 sm:px-6"
      >
        {entries.map((entry) =>
          "group" in entry ? (
            <TabDropdown
              key={entry.group}
              label={entry.group}
              items={entry.items}
              pathname={pathname}
              activeHref={activeHref}
            />
          ) : (
            <Tab key={entry.href} item={entry} active={entry.href === activeHref} />
          ),
        )}
      </nav>
    </div>
  );
}

/* The underline is an inset shadow, not a border, on purpose: the paper
   stylesheet boxes any link or button whose class mentions a border. */
const TAB_CLASS =
  "paper-quiet shrink-0 pb-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest transition-colors";
const TAB_ACTIVE = "text-steel shadow-[inset_0_-2px_0_currentColor]";
const TAB_IDLE = "text-muted hover:text-steel";

function Tab({ item, active }: { item: AppNavItem; active: boolean }) {
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={`${TAB_CLASS} ${
        active ? TAB_ACTIVE : TAB_IDLE
      }`}
    >
      {item.label}
    </Link>
  );
}

function TabDropdown({
  label,
  items,
  pathname,
  activeHref,
}: {
  label: string;
  items: AppNavItem[];
  pathname: string;
  activeHref?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const active = items.some((item) => item.href === activeHref);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- closing on navigation is the effect's whole job
  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="shrink-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className={`${TAB_CLASS} flex items-center gap-1 ${
          active ? TAB_ACTIVE : TAB_IDLE
        }`}
      >
        {label}
        <svg
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          aria-hidden="true"
          className={`h-3 w-3 transition-transform ${open ? "rotate-180" : ""}`}
        >
          <path d="M5 7.5l5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {/* Fixed, not absolute: the strip scrolls sideways on a phone, and an
          absolutely placed panel would be clipped by that scroll box. */}
      <div
        id={panelId}
        hidden={!open}
        className="fixed z-50 mt-1 w-56 border border-card-border bg-card py-2 shadow-xl"
      >
        {items.map((item) => {
          const itemActive = item.href === activeHref;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={itemActive ? "page" : undefined}
              className={`block px-4 py-1.5 font-[family-name:var(--font-heading)] text-[11px] uppercase tracking-widest transition-colors hover:bg-black/5 ${
                itemActive ? "text-steel" : "text-chrome"
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
