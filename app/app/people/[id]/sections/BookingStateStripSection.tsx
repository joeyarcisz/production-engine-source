/**
 * Booking state strip: Hold / Confirmed / Worked / Invoiced / Wrapped.
 * Current stage highlighted; later stages dimmed; off-path states
 * (cancelled, released) render as a single-cell terminal display.
 *
 * Spec: docs/architecture/people-domain-spec.md section 6;
 *       docs/architecture/people/booking-state-machine.md.
 */
import type { ActiveBookingSnapshot, DoubleBookSignal } from "@/lib/people/detail-loader";
import { formatShortDate } from "@/lib/people/detail-loader";
import CollapsedSectionStrip from "./CollapsedSectionStrip";

const STAGES = [
  { key: "held", label: "Held" },
  { key: "confirmed", label: "Confirmed" },
  { key: "worked", label: "Worked" },
  { key: "invoiced", label: "Invoiced" },
  { key: "wrapped", label: "Wrapped" },
] as const;

export default function BookingStateStripSection({
  activeBooking,
  doubleBookSignals,
}: {
  activeBooking: ActiveBookingSnapshot | null;
  doubleBookSignals: DoubleBookSignal[];
}) {
  if (activeBooking == null && doubleBookSignals.length === 0) {
    return (
      <CollapsedSectionStrip title="Current booking" emptyIndicator="no active booking">
        <p>
          No active booking. The state strip appears when this Person
          has a non-cancelled Booking or ProjectCast.
        </p>
      </CollapsedSectionStrip>
    );
  }

  return (
    <section className="rounded border border-card-border bg-card overflow-hidden">
      <header className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-card-border">
        <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          Current booking
        </h2>
        <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          Hold &rsaquo; Confirmed &rsaquo; Worked &rsaquo; Invoiced &rsaquo; Wrapped
        </span>
      </header>

      {activeBooking == null ? (
        <div className="p-4 text-[11px] text-muted leading-relaxed">
          No active booking, but a double-booking warning flagged this
          Person. Resolve it on the Jobs tab.
        </div>
      ) : (
        <div className="p-4 space-y-3">
          <div className="text-[12px] text-chrome">
            <span className="text-white font-medium">
              {activeBooking.projectTitle}
            </span>
            {activeBooking.startDate || activeBooking.endDate ? (
              <>
                {" "}&middot;{" "}
                {formatShortDate(activeBooking.startDate)} -{" "}
                {formatShortDate(activeBooking.endDate)}
              </>
            ) : null}
          </div>
          <StateStrip activeStage={activeBooking.stage} />
        </div>
      )}

      {doubleBookSignals.length > 0 ? (
        <div className="px-4 py-3 border-t border-amber-500/40 bg-amber-500/10 text-amber-400 text-[12px]">
          <strong className="font-[family-name:var(--font-heading)] uppercase tracking-widest text-[10px] mr-2">
            Double-booking warning
          </strong>
          {doubleBookSignals.length}{" "}
          {doubleBookSignals.length === 1 ? "job overlaps" : "jobs overlap"}
          {" "}this booking. Producer review required, not auto-resolved.
        </div>
      ) : null}
    </section>
  );
}

function StateStrip({
  activeStage,
}: {
  activeStage: ActiveBookingSnapshot["stage"];
}) {
  const activeIdx = STAGES.findIndex((s) => s.key === activeStage);
  return (
    <div className="grid grid-cols-5 rounded border border-card-border bg-black/40 overflow-hidden">
      {STAGES.map((s, i) => {
        const isPast = i < activeIdx;
        const isCurrent = i === activeIdx;
        const cellClasses = isCurrent
          ? "bg-navy/40 border-t-2 border-t-steel relative"
          : "";
        const stageClasses = isCurrent
          ? "text-white"
          : isPast
            ? "text-chrome"
            : "text-muted opacity-70";
        const valueClasses = isCurrent
          ? "text-white"
          : isPast
            ? "text-steel"
            : "text-muted";
        return (
          <div
            key={s.key}
            className={`text-center px-3 py-3.5 border-r border-card-border last:border-r-0 ${cellClasses}`}
          >
            <div
              className={`text-[10px] uppercase tracking-[0.22em] font-bold font-[family-name:var(--font-heading)] ${stageClasses}`}
            >
              {s.label}
            </div>
            <div className={`mt-1 text-[12px] ${valueClasses}`}>
              {isCurrent ? "now" : isPast ? "done" : "·"}
            </div>
          </div>
        );
      })}
    </div>
  );
}
