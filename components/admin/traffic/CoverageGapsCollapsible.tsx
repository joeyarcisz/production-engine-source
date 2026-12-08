"use client";

import { useState, type ReactNode } from "react";

interface Props {
  totalShots: number;
  totalGaps: number;
  shotListCount: number;
  children: ReactNode;
}

export default function CoverageGapsCollapsible({
  totalShots,
  totalGaps,
  shotListCount,
  children,
}: Props) {
  const [open, setOpen] = useState(false);

  const hasShotLists = shotListCount > 0;
  const hasGaps = totalGaps > 0;

  let summary: string;
  if (!hasShotLists) {
    summary = "No shot lists yet";
  } else if (totalShots === 0) {
    summary = "No shots planned in these lists";
  } else if (!hasGaps) {
    summary = `All ${totalShots} shot${totalShots === 1 ? "" : "s"} marked complete`;
  } else {
    summary = `${totalGaps} of ${totalShots} shot${totalShots === 1 ? "" : "s"} remaining`;
  }

  return (
    <section className="mb-8">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-baseline gap-3 min-w-0">
          <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
            Shot list coverage
          </h2>
          <span
            className={`text-[10px] uppercase tracking-widest ${
              hasGaps ? "text-[#8a6228]" : "text-muted"
            }`}
          >
            {summary}
          </span>
        </div>
        {hasShotLists && (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="text-[10px] uppercase tracking-widest text-muted hover:text-steel whitespace-nowrap"
            aria-expanded={open}
          >
            {open ? "Hide details" : "Show details"}
          </button>
        )}
      </div>
      {open && <div className="mt-3">{children}</div>}
    </section>
  );
}
