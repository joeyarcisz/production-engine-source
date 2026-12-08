"use client";

/**
 * The inline state a region renders when its data could not be loaded.
 *
 * Read lib/failure-honesty.ts first. It carries the rule for which failures
 * speak here, which speak through a toast, and which may stay quiet.
 *
 * Three things this component exists to guarantee, none of which the previous
 * silent catches provided:
 *
 *   1. It is not the empty state. The empty states in this app were written
 *      as onboarding copy for a brand-new tenant and are correct; the bug was
 *      showing them for a 500. This notice replaces the empty state on
 *      failure and leaves it alone otherwise.
 *   2. The status is in the words. "Not Loaded" reads the same in greyscale,
 *      in the paper theme, and in the dark theme. The muted red is a second
 *      signal, never the only one.
 *   3. There is a way out. The retry button is named for the outcome it
 *      produces, not "Try again".
 *
 * Kept deliberately plain: no card, no icon repeating the word, no oversized
 * type. It is an exception marker inside an operational surface, not a moment.
 */

import { useId } from "react";

import {
  LOAD_FAILURE_DISTINCTION,
  LOAD_FAILURE_LABEL,
  loadFailureSentence,
} from "@/lib/failure-honesty";

export interface LoadFailureNoticeProps {
  /**
   * What failed, as a lowercase noun phrase that reads inside a sentence:
   * "talent call sheets", "the shot list", "crew for this project".
   */
  what: string;
  /** Re-run the load. Omit only when the region genuinely cannot retry. */
  onRetry?: () => void;
  /** True while a retry is in flight, so the button can say so. */
  retrying?: boolean;
  /**
   * An authored message from the API, when there is one. Raw exception text
   * must never be passed here; use loadFailureMessage() from
   * lib/failure-honesty to filter it.
   */
  detail?: string | null;
  /** Compact single-line form, for pickers and toolbars. */
  compact?: boolean;
  className?: string;
}

export function LoadFailureNotice({
  what,
  onRetry,
  retrying = false,
  detail,
  compact = false,
  className = "",
}: LoadFailureNoticeProps) {
  const labelId = useId();
  const sentence = detail?.trim() || loadFailureSentence(what);

  if (compact) {
    return (
      <p
        role="alert"
        className={`text-xs leading-relaxed text-red-300 ${className}`}
      >
        <span className="font-[family-name:var(--font-heading)] uppercase tracking-widest">
          {LOAD_FAILURE_LABEL}
        </span>{" "}
        <span className="text-muted">
          {sentence} {LOAD_FAILURE_DISTINCTION}
        </span>
        {onRetry ? (
          <>
            {" "}
            <button
              type="button"
              onClick={onRetry}
              disabled={retrying}
              className="underline underline-offset-2 hover:no-underline focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 disabled:opacity-60"
            >
              {retrying ? `Loading ${what}` : `Load ${what} again`}
            </button>
          </>
        ) : null}
      </p>
    );
  }

  return (
    <div
      role="alert"
      aria-labelledby={labelId}
      className={`border border-rose-500/30 bg-red-500/5 px-4 py-3.5 ${className}`}
    >
      <p
        id={labelId}
        className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-red-300"
      >
        {LOAD_FAILURE_LABEL}
      </p>
      <p className="mt-1.5 text-sm leading-relaxed text-white/90">{sentence}</p>
      <p className="mt-1 text-xs leading-relaxed text-muted">
        {LOAD_FAILURE_DISTINCTION}
      </p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          disabled={retrying}
          className="mt-3 border border-card-border px-3 py-1.5 text-xs text-white transition-colors hover:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 disabled:opacity-60"
        >
          {retrying ? `Loading ${what}` : `Load ${what} again`}
        </button>
      ) : null}
    </div>
  );
}

export default LoadFailureNotice;
