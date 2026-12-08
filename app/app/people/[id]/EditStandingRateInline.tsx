"use client";

/**
 * Inline editor wrapper for a Standing rate card on the Rate Cards tab.
 *
 * Layout: renders the caller-provided header on the left (typically a
 * service label or section title) and an Edit / Set button on the right.
 * Click expands StandingRateForm full-width below the header. Posts go
 * to /api/people/[id]/rate-card; the server section re-reads via
 * router.refresh() on success.
 *
 * Two modes:
 *   - initial != null  → editing an existing service card (lockServiceLabel
 *                        defaults to true so the service can't be re-keyed).
 *   - initial == null  → adding a fresh service rate.
 */
import { useState } from "react";
import StandingRateForm, {
  EMPTY_RATE_FORM,
  type StandingRateFormInitial,
} from "./StandingRateForm";

export default function EditStandingRateInline({
  personId,
  initial,
  children,
  serviceSuggestions,
  buttonLabel,
  lockServiceLabel,
}: {
  personId: string;
  initial: StandingRateFormInitial | null;
  children: React.ReactNode;
  serviceSuggestions?: readonly string[];
  /** Override the default button label ("Edit rate" / "Set rate"). */
  buttonLabel?: string;
  /** Lock the service-label field. Defaults to true when initial is non-null. */
  lockServiceLabel?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const hasCard = initial !== null;
  const resolvedButtonLabel =
    buttonLabel ?? (hasCard ? "Edit rate" : "Set rate");
  const resolvedLock = lockServiceLabel ?? hasCard;

  return (
    <>
      <div className="flex items-center justify-between gap-2">
        {children}
        {!open ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="text-[10px] uppercase tracking-widest border border-chrome text-chrome hover:text-white hover:bg-chrome/10 px-3 py-1 rounded-sm font-[family-name:var(--font-heading)] transition-colors"
          >
            {resolvedButtonLabel}
          </button>
        ) : null}
      </div>
      {open ? (
        <StandingRateForm
          personId={personId}
          initial={initial ?? EMPTY_RATE_FORM}
          serviceSuggestions={serviceSuggestions}
          lockServiceLabel={resolvedLock}
          onCancel={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}
