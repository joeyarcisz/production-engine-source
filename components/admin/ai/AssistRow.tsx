"use client";

/**
 * AssistRow: one ruled line of one-click suggestions.
 *
 * The AI surfaces on the project tabs already have a chat panel. What they
 * lacked was the obvious next move sitting where the producer is looking:
 * the crew this workspace books most, the positions the roster is missing,
 * the in-house gear that fits the job. This row is that and nothing more.
 * A label, a handful of chips, an optional trailing action. No card, no
 * header, no copy. It renders nothing when it has nothing to say.
 *
 * Chips apply on click and report through `onApply`; the caller owns the
 * write and the refresh. A hidden row stays hidden for the component's life
 * (one session on the tab), not across reloads.
 */

import { useState } from "react";

export interface AssistItem {
  key: string;
  label: string;
  /** Short muted suffix, for example "4 projects" or "$650/day". */
  hint?: string;
  /** Longer why, shown as the title tooltip. */
  reason?: string;
  onApply: () => void | Promise<void>;
}

interface AssistRowProps {
  label: string;
  items: AssistItem[];
  loading?: boolean;
  /** Optional trailing action, for example "Ask CrewBot". */
  trailing?: { label: string; onClick: () => void };
  /** Extra classes on the row. Defaults to the sheet padding and a rule below. */
  className?: string;
}

// A browser may break a line after any hyphen, which splits a range such as
// "18-100mm" or a date into "18-" and "100mm" when a chip wraps on a phone.
// Any word with a hyphen between two digits renders as one unbreakable run;
// hyphens between letters still break, so long names keep wrapping.
const NUMBER_RANGE_WORD = /(\S*\d-\d\S*)/;
function keepNumberRangesWhole(text: string) {
  return text.split(NUMBER_RANGE_WORD).map((part, i) =>
    i % 2 === 1 ? (
      <span key={i} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

export default function AssistRow({
  label,
  items,
  loading = false,
  trailing,
  className,
}: AssistRowProps) {
  const [hidden, setHidden] = useState(false);
  const [applying, setApplying] = useState<string | null>(null);

  if (hidden) return null;
  if (!loading && items.length === 0) return null;

  async function apply(item: AssistItem) {
    if (applying) return;
    setApplying(item.key);
    try {
      await item.onApply();
    } finally {
      setApplying(null);
    }
  }

  return (
    <div
      role="group"
      aria-label={label}
      className={
        className ??
        "flex flex-wrap items-center gap-1.5 px-4 py-2 border-b border-card-border/60"
      }
    >
      <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mr-1">
        {label}
      </span>
      {loading && items.length === 0 ? (
        <span className="text-[11px] text-muted/70 animate-pulse">Looking…</span>
      ) : null}
      {items.map((item) => {
        const busy = applying === item.key;
        return (
          <button
            key={item.key}
            type="button"
            onClick={() => void apply(item)}
            disabled={applying !== null}
            title={item.reason}
            // Inline text, not a flex row: when a chip is wider than a phone
            // it wraps as one left-aligned run inside its border instead of
            // splitting into three shrunken, centered columns.
            className="inline-block max-w-full text-left text-[11px] text-white border border-card-border hover:border-steel px-2 py-0.5 rounded-sm transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
          >
            <span aria-hidden className="text-steel mr-1">+</span>
            <span>
              {keepNumberRangesWhole(item.label)}
              {busy ? "…" : null}
            </span>
            {item.hint ? (
              <span className="ml-1 whitespace-nowrap text-[10px] text-muted">{item.hint}</span>
            ) : null}
          </button>
        );
      })}
      {trailing ? (
        <button
          type="button"
          onClick={trailing.onClick}
          className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)] ml-1"
        >
          {trailing.label}
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => setHidden(true)}
        aria-label={`Hide ${label.toLowerCase()}`}
        className="ml-auto text-muted hover:text-white text-xs leading-none px-1"
      >
        ×
      </button>
    </div>
  );
}
