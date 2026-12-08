import Link from "next/link";

import { MONEY_SUBNAV, type MoneySubnavKey } from "@/lib/app-subnav";

/**
 * The tab list moved to lib/app-subnav.ts. It is not decoration here: the
 * guidance gate (tests/platform/page-guidance.test.ts) walks that registry the
 * way it walks APP_NAV, so a seventh Money tab cannot ship without a written
 * page of its own. Keeping the list in this file would have put it out of the
 * gate's reach, which is how all six of these tabs came to inherit the Money
 * paragraph and answer a producer's question about a different screen.
 */
export type FinanceArea = MoneySubnavKey;

export default function CockpitSubnav({ active }: { active: FinanceArea }) {
  return (
    <div className="relative">
      <nav
        className="flex gap-5 overflow-x-auto border-b border-card-border/40 pb-0.5 pr-6"
        aria-label={MONEY_SUBNAV.ariaLabel}
      >
        {MONEY_SUBNAV.destinations.map((tab) =>
          tab.key === active ? (
            <span
              key={tab.key}
              aria-current="page"
              className="shrink-0 border-b border-steel pb-2 text-[10px] uppercase tracking-widest text-white font-[family-name:var(--font-heading)]"
            >
              {tab.label}
            </span>
          ) : (
            <Link
              key={tab.key}
              href={tab.href}
              className="shrink-0 pb-2 text-[10px] uppercase tracking-widest text-muted hover:text-steel transition-colors font-[family-name:var(--font-heading)]"
            >
              {tab.label}
            </Link>
          ),
        )}
      </nav>
      <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-black to-transparent sm:hidden" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 flex w-12 items-center justify-end bg-gradient-to-l from-black to-transparent pr-1 text-muted sm:hidden"><span className="text-xs">›</span></div>
    </div>
  );
}
