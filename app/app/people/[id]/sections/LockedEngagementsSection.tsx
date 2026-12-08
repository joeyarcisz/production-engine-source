/**
 * Locked engagements list. LOCKED treatment: solid Steel border,
 * "LOCKED" label-tag, Steel/White text. These are the financial-truth
 * surfaces: existing Booking rows, ProjectCast assignments, and
 * DealMemo-signed engagements.
 *
 * Spec: docs/architecture/people-domain-spec.md sections 5 and 10;
 *       docs/architecture/people/rate-state-model.md section 4.
 */
import { formatCents, formatShortDate } from "@/lib/people/detail-loader";
import type { LockedEngagement } from "@/lib/people/detail-loader";
import CollapsedSectionStrip from "./CollapsedSectionStrip";
import VarianceRationaleInline from "./VarianceRationaleInline";
import BookingCancellationInline from "./BookingCancellationInline";
import BookingDeleteInline from "./BookingDeleteInline";

export default function LockedEngagementsSection({
  personId,
  engagements,
}: {
  personId: string;
  engagements: LockedEngagement[];
}) {
  if (engagements.length === 0) {
    return (
      <CollapsedSectionStrip title="Booked jobs" emptyIndicator="no jobs">
        <p>
          No booked jobs yet. Bookings and deal memos
          appear here once they are created on a project that
          references this Person.
        </p>
        <p className="mt-2">
          Booked rates are financial truth. They are frozen at the lock
          event and only mutated via a change order, a successor booking,
          or a deal memo change (each producing a new record).
        </p>
      </CollapsedSectionStrip>
    );
  }
  return (
    <section className="rounded border border-card-border bg-card overflow-hidden">
      <header className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-card-border">
        <div className="flex items-center gap-2">
          <span className="text-[9px] uppercase tracking-[0.22em] font-bold px-2 py-0.5 border border-steel/80 text-white bg-steel/10 rounded-sm font-[family-name:var(--font-heading)]">
            Booked
          </span>
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Jobs
          </h2>
        </div>
        <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          Booking / Deal memo / Records
        </span>
      </header>

      <div className="divide-y divide-card-border">
        {engagements.map((e) => (
          <EngagementRow key={e.key} personId={personId} engagement={e} />
        ))}
      </div>
    </section>
  );
}

function EngagementRow({
  personId,
  engagement,
}: {
  personId: string;
  engagement: LockedEngagement;
}) {
  const cancelled = engagement.cancelledAt != null;
  return (
    <article className="px-4 py-3">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="text-[13px] uppercase tracking-[0.08em] font-[family-name:var(--font-heading)] font-bold text-white truncate">
            {engagement.projectTitle}
          </div>
          <div className="flex items-center gap-2 flex-wrap text-[12px] text-chrome">
            <span>
              {engagement.startDate || engagement.endDate
                ? `${formatShortDate(engagement.startDate)} - ${formatShortDate(engagement.endDate)}`
                : "dates not on file"}
            </span>
            <span className="text-card-border">|</span>
            <span className="text-[10px] uppercase tracking-widest px-2 py-0.5 border border-steel/40 text-white rounded-sm font-[family-name:var(--font-heading)]">
              Booked
            </span>
            {engagement.lockedAmountCents != null ? (
              <span className="text-white tabular-nums font-medium">
                {formatCents(engagement.lockedAmountCents)}
                {engagement.unitLabel ? ` ${engagement.unitLabel}` : ""}
              </span>
            ) : (
              <span className="text-muted text-[11px]">amount not on file</span>
            )}
          </div>
          <VarianceLine personId={personId} engagement={engagement} />
        </div>
        <div className="flex flex-col items-end gap-1 shrink-0">
          <span
            className={`text-[10px] uppercase tracking-widest px-2 py-0.5 border rounded-sm font-[family-name:var(--font-heading)] ${
              cancelled
                ? "border-red-500/40 text-red-300"
                : engagement.status === "confirmed" ||
                    engagement.status === "booked"
                  ? "border-emerald-500/40 text-emerald-400"
                  : "border-card-border text-muted"
            }`}
          >
            {cancelled ? "Cancelled" : engagement.status}
          </span>
          {cancelled ? (
            <span className="text-[10px] text-muted">
              cancelled {formatShortDate(engagement.cancelledAt)}
            </span>
          ) : null}
          {/* Phase 6: producer-facing cancel action. Renders only on
              an ACTIVE Booking (not ProjectCast: cancellation for
              ProjectCast lives on its own surface) and only when we
              know the project id to POST against. The Remove row
              affordance below mirrors this gate for cancelled rows. */}
          {!cancelled &&
          engagement.source === "booking" &&
          engagement.projectId ? (
            <BookingCancellationInline
              projectId={engagement.projectId}
              bookingId={engagement.engagementId}
            />
          ) : null}
          {cancelled &&
          engagement.source === "booking" &&
          engagement.projectId ? (
            <BookingDeleteInline
              projectId={engagement.projectId}
              bookingId={engagement.engagementId}
            />
          ) : null}
        </div>
      </div>
      {cancelled && engagement.cancellationReason ? (
        <p className="mt-1.5 text-[11px] text-muted italic">
          &ldquo;{engagement.cancellationReason}&rdquo;
        </p>
      ) : null}
    </article>
  );
}

/**
 * Inline variance display + optional rationale capture. Renders only
 * when the engagement has a Standing snapshot recorded. Per Rule 5,
 * if the snapshot is missing entirely (e.g., a pre-Phase-4 record
 * never backfilled because no Standing card existed at the time),
 * nothing renders here.
 *
 * Rule 3 acknowledged: a $0 variance is operationally meaningful
 * (locked matches standing); we render it with a "matches standing"
 * indicator rather than hiding it.
 */
function VarianceLine({
  personId,
  engagement,
}: {
  personId: string;
  engagement: LockedEngagement;
}) {
  const { standingDayRateCentsAtLock, varianceCents, rateVarianceRationale } = engagement;
  if (standingDayRateCentsAtLock == null || varianceCents == null) return null;

  const matches = varianceCents === 0;
  const sign = varianceCents > 0 ? "+" : "";
  const varianceTone = matches
    ? "text-muted"
    : varianceCents > 0
      ? "text-amber-300"
      : "text-[#2f6b7a]";
  const engagementType = engagement.source === "booking" ? "booking" : "projectcast";

  return (
    <div className="text-[11px] text-muted flex flex-wrap items-center gap-x-3 gap-y-1">
      <span>
        Usual rate at lock:{" "}
        <span className="text-chrome tabular-nums">
          {formatCents(standingDayRateCentsAtLock)}
        </span>
      </span>
      <span className="text-card-border">|</span>
      <span className={`tabular-nums font-medium ${varianceTone}`}>
        {matches ? "matches usual rate" : `${sign}${formatCents(varianceCents)} variance`}
      </span>
      {rateVarianceRationale ? (
        <>
          <span className="text-card-border">|</span>
          <span className="text-chrome italic">
            &ldquo;{rateVarianceRationale}&rdquo;
          </span>
        </>
      ) : !matches ? (
        <>
          <span className="text-card-border">|</span>
          <VarianceRationaleInline
            personId={personId}
            engagementType={engagementType}
            engagementId={engagement.engagementId}
          />
        </>
      ) : null}
    </div>
  );
}
