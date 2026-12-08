"use client";

import { useState } from "react";

/**
 * Compact one-row strip for an empty section on the Person detail page.
 *
 * GLM operational doctrine: a section with no data renders as a single-row
 * collapsed strip, NOT a full dashboard-card with paragraphs of placeholder
 * copy. Empty-state copy still exists, but it lives behind the chevron so
 * producers can expand it on demand without paying the vertical-space cost
 * by default.
 *
 * Visual contract:
 *   Collapsed: ~36px tall, muted background, dim title, indicator phrase,
 *     and a chevron button on the right.
 *   Expanded: same strip header + the empty-state content (passed as
 *     children) rendered below at the same muted background.
 *
 * Default state is COLLAPSED. No persistence; producers expand on demand.
 */
export default function CollapsedSectionStrip({
  title,
  emptyIndicator = "empty",
  children,
  action,
}: {
  title: string;
  emptyIndicator?: string;
  children: React.ReactNode;
  /**
   * Optional inline affordance rendered to the right of the indicator,
   * before the chevron. Used by sections like Activity to expose a
   * "Log touch" button even when the section is otherwise empty.
   */
  action?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const contentId = `empty-${title.replace(/\s+/g, "-").toLowerCase()}`;

  return (
    <section className="rounded border border-card-border/60 bg-card/40 overflow-hidden">
      <div className="flex w-full items-center justify-between gap-3 px-4 py-2 transition-colors hover:bg-white/[0.02]">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={contentId}
          className="flex flex-1 items-center justify-between text-left focus:outline-none focus:ring-1 focus:ring-steel/40"
        >
          <span className="text-[10px] uppercase tracking-[0.18em] text-muted font-[family-name:var(--font-heading)]">
            {title}
          </span>
          <span className="flex items-center gap-3">
            <span className="text-[10px] uppercase tracking-widest text-muted/70 font-[family-name:var(--font-heading)]">
              {emptyIndicator}
            </span>
            <Chevron open={open} />
          </span>
        </button>
        {action ? (
          <span
            className="flex items-center"
            onClick={(e) => e.stopPropagation()}
          >
            {action}
          </span>
        ) : null}
      </div>
      {open ? (
        <div
          id={contentId}
          className="px-4 py-3 text-[11px] text-muted leading-relaxed border-t border-card-border/60"
        >
          {children}
        </div>
      ) : null}
    </section>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      className={`w-3 h-3 text-muted transition-transform duration-150 ${
        open ? "rotate-90" : ""
      }`}
      aria-hidden="true"
    >
      <path d="M7 5l6 5-6 5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
