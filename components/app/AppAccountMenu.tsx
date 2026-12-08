"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ACCOUNT_MENU_LABEL,
  ACCOUNT_NAV,
  PLATFORM_OWNER_NAV,
  filterAppNav,
  isAppNavItemActive,
  type AppNavItem,
} from "@/lib/app-nav";
import type { AppSection } from "@/lib/section-permissions";
import { PLATFORM_SUPPORT_EMAIL } from "@/lib/platform/mail";
import { SignOutButton } from "./SignOutButton";

/**
 * The top-bar menu behind the member's name. Renders ACCOUNT_NAV (and the
 * platform-owner rows for a platform owner) through the same `filterAppNav`
 * the sidebar uses, so it can never offer a row the gate would refuse. Sign
 * out lives at the bottom of it, where it sat alone in the top bar before.
 */
export function AppAccountMenu({
  userName,
  role,
  sections,
  platformOwner = false,
}: {
  userName: string;
  role: string;
  sections: readonly AppSection[];
  platformOwner?: boolean;
}) {
  const pathname = usePathname() ?? "";
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const items = filterAppNav(
    platformOwner ? [...ACCOUNT_NAV, ...PLATFORM_OWNER_NAV] : ACCOUNT_NAV,
    { role, sections },
  );

  // A route change closes it, so a clicked link never leaves it hanging open.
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

  const initials =
    userName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0]?.toUpperCase())
      .join("") || "?";

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        aria-label={ACCOUNT_MENU_LABEL}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="flex items-center gap-2 rounded-sm px-2 py-1.5 text-muted transition-colors hover:text-white focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
      >
        <span
          aria-hidden="true"
          className="flex h-7 w-7 items-center justify-center rounded-full border border-card-border font-[family-name:var(--font-heading)] text-[10px] tracking-widest text-white"
        >
          {initials}
        </span>
        <span className="hidden max-w-[12rem] truncate font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest sm:inline">
          {userName}
        </span>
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

      <div
        id={panelId}
        hidden={!open}
        className="absolute right-0 top-full z-50 mt-1 w-64 border border-card-border bg-card py-2 shadow-xl"
      >
        <nav aria-label={ACCOUNT_MENU_LABEL}>
          {items.map((item) => (
            <AccountMenuGroup key={item.href + item.label} item={item} pathname={pathname} />
          ))}
        </nav>
        <div className="mt-2 border-t border-card-border px-2 pt-2">
          {/* Ungated on purpose: every signed-in member gets a way to reach
              support, regardless of what sections they hold, so this sits
              beside the menu rather than inside ACCOUNT_NAV where
              filterAppNav would run it through decidePathAccess. */}
          <a
            href={`mailto:${PLATFORM_SUPPORT_EMAIL}`}
            className="block px-2 py-1.5 font-[family-name:var(--font-heading)] text-[11px] uppercase tracking-widest text-steel transition-colors hover:bg-white/5 hover:text-white"
          >
            Contact support
          </a>
          <SignOutButton />
        </div>
      </div>
    </div>
  );
}

function AccountMenuGroup({
  item,
  pathname,
}: {
  item: AppNavItem;
  pathname: string;
}) {
  if (!item.children?.length) {
    return <AccountMenuLink item={item} pathname={pathname} />;
  }
  return (
    <div role="group" aria-label={item.label} className="py-1">
      <div className="px-4 pb-1 pt-2 font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-[0.22em] text-muted">
        {item.label}
      </div>
      {item.children.map((child) => (
        <AccountMenuLink key={child.href} item={child} pathname={pathname} />
      ))}
    </div>
  );
}

function AccountMenuLink({
  item,
  pathname,
}: {
  item: AppNavItem;
  pathname: string;
}) {
  const active = isAppNavItemActive(pathname, item);
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={`block px-4 py-1.5 font-[family-name:var(--font-heading)] text-[11px] uppercase tracking-widest transition-colors hover:bg-white/5 hover:text-white ${
        active ? "text-white" : "text-steel"
      }`}
    >
      {item.label}
    </Link>
  );
}
