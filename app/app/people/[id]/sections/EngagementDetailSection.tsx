import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { formatCents, formatShortDate } from "@/lib/people/detail-loader";
import { LIVE_PROJECT_BOOKING } from "@/lib/people/crew-conflicts";
import { runPageInTenantScope } from "@/lib/page-tenant";

/**
 * Engagement detail surface (mockup 3). Renders one Booking on its own
 * page with state strip, transition timeline, and double-booking signal.
 *
 * BookingStateEvent + RateLockEvent audit tables don't exist in this
 * schema yet, so the transition timeline is *derived* from the columns
 * that DO exist: Hold.createdAt (held), the booking's createdAt (booking
 * created), startDate (worked-expected), cancelledAt (cancelled), and
 * Project.status (wrapped). When the dedicated audit tables ship the
 * timeline can be replaced with the real per-event history.
 */

interface EngagementDetailSectionProps {
  personId: string;
  engagementId: string;
}

type StripStage =
  "held" | "confirmed" | "worked" | "invoiced" | "wrapped" | "cancelled";

interface StripCell {
  stage: StripStage;
  label: string;
  /** When this stage was hit (ISO), or null if not yet reached. */
  whenIso: string | null;
  /** Producer-readable secondary line. */
  note: string | null;
  state: "past" | "current" | "future" | "cancelled";
}

interface TimelineRow {
  whenIso: string;
  event: string;
}

interface OverlapRow {
  bookingId: string;
  projectId: string;
  projectTitle: string;
  startDate: Date | null;
  endDate: Date | null;
  days: number;
  status: "held" | "confirmed" | "wrapped" | "cancelled";
  lockedRateCents: number | null;
}

function diffDays(start: Date | null, end: Date | null): number {
  if (!start || !end) return 1;
  return Math.max(
    1,
    Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1,
  );
}

function rangesOverlap(
  aStart: Date | null,
  aEnd: Date | null,
  bStart: Date | null,
  bEnd: Date | null,
): boolean {
  if (!aStart || !bStart) return false;
  const aS = aStart.getTime();
  const aE = (aEnd ?? aStart).getTime();
  const bS = bStart.getTime();
  const bE = (bEnd ?? bStart).getTime();
  return aS <= bE && bS <= aE;
}

async function EngagementDetailSectionInner({
  personId,
  engagementId,
}: EngagementDetailSectionProps) {
  // Production Engine stores a booking's person/crew projection as the
  // polymorphic resourceId instead of the donor's direct crewMember FK.
  // Resolve that seam once, then keep the donor view model intact below.
  const crewMembers = await prisma.crewMember.findMany({
    where: { personId, deletedAt: null },
    select: { id: true, name: true, role: true },
  });
  const crewById = new Map(crewMembers.map((crew) => [crew.id, crew]));
  const rawBooking = await prisma.booking.findFirst({
    where: {
      id: engagementId,
      resourceType: "PERSON",
      resourceId: { in: crewMembers.map((crew) => crew.id) },
    },
    include: {
      project: {
        select: { id: true, name: true, status: true, phase: true },
      },
      fromHold: { select: { id: true, createdAt: true } },
    },
  });

  if (!rawBooking) notFound();

  const booking = {
    ...rawBooking,
    project: { ...rawBooking.project, title: rawBooking.project.name },
    crewMember: rawBooking.resourceId
      ? (crewById.get(rawBooking.resourceId) ?? null)
      : null,
    fromHold: rawBooking.fromHold,
    startDate: rawBooking.startsAt,
    endDate: rawBooking.endsAt,
    rate: rawBooking.rateCents,
    cancelledAt:
      rawBooking.status === "CANCELLED" ? rawBooking.updatedAt : null,
    cancellationReason:
      rawBooking.status === "CANCELLED" ? rawBooking.notes : null,
  };

  // Days from start->end inclusive (single-day bookings = 1).
  const days = diffDays(booking.startDate, booking.endDate);

  // Strip cells. Held / confirmed / worked / invoiced / wrapped, or a
  // collapsed cancelled-state strip when cancelledAt is set. This
  // Server Component renders once per request; reading the current
  // time here is the canonical "request time" for past/current/future
  // classification of strip cells and the transition timeline.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const heldAt = booking.fromHold?.createdAt ?? null;
  const confirmedAt = booking.createdAt;
  const workedAt =
    booking.startDate && booking.startDate.getTime() <= now
      ? booking.startDate
      : null;
  const wrappedAt =
    booking.project.status === "closed" || booking.project.status === "wrap"
      ? (booking.endDate ?? null)
      : null;

  const strip: StripCell[] = booking.cancelledAt
    ? [
        {
          stage: "held",
          label: "Held",
          whenIso: heldAt?.toISOString() ?? null,
          note: heldAt ? formatShortDate(heldAt.toISOString()) : null,
          state: heldAt ? "past" : "future",
        },
        {
          stage: "cancelled",
          label: "Cancelled",
          whenIso: booking.cancelledAt.toISOString(),
          note: formatShortDate(booking.cancelledAt.toISOString()),
          state: "current",
        },
      ]
    : [
        {
          stage: "held",
          label: "Held",
          whenIso: heldAt?.toISOString() ?? null,
          note: heldAt ? formatShortDate(heldAt.toISOString()) : null,
          state: heldAt ? "past" : "future",
        },
        {
          stage: "confirmed",
          label: "Confirmed",
          whenIso: confirmedAt.toISOString(),
          note: `${booking.project.title} · ${days} day${days === 1 ? "" : "s"}`,
          state: workedAt ? "past" : "current",
        },
        {
          stage: "worked",
          label: "Worked",
          whenIso:
            workedAt?.toISOString() ?? booking.startDate?.toISOString() ?? null,
          note: booking.startDate
            ? workedAt
              ? formatShortDate(booking.startDate.toISOString())
              : `starts ${formatShortDate(booking.startDate.toISOString())}`
            : null,
          state: workedAt ? "current" : "future",
        },
        {
          stage: "invoiced",
          label: "Invoiced",
          whenIso: null,
          note: null,
          state: wrappedAt ? "past" : "future",
        },
        {
          stage: "wrapped",
          label: "Wrapped",
          whenIso: wrappedAt?.toISOString() ?? null,
          note: wrappedAt ? formatShortDate(wrappedAt.toISOString()) : null,
          state: wrappedAt ? "current" : "future",
        },
      ];

  // Find the currently active strip cell so it renders highlighted.
  const activeCellIndex = strip.findIndex((c) => c.state === "current");

  // Transition timeline rows. Derived from the columns we have.
  const timeline: TimelineRow[] = [];
  if (heldAt) {
    timeline.push({
      whenIso: heldAt.toISOString(),
      event: "Hold created",
    });
  }
  timeline.push({
    whenIso: confirmedAt.toISOString(),
    event: booking.rate
      ? `Booking created · rate locked at ${formatCents(booking.rate)}/day`
      : "Booking created",
  });
  if (booking.startDate) {
    timeline.push({
      whenIso: booking.startDate.toISOString(),
      event:
        booking.startDate.getTime() <= now ? "Worked" : "Worked (expected)",
    });
  }
  if (booking.endDate && booking.endDate.getTime() < now) {
    timeline.push({
      whenIso: booking.endDate.toISOString(),
      event: "Wrapped (expected end)",
    });
  }
  if (booking.cancelledAt) {
    timeline.push({
      whenIso: booking.cancelledAt.toISOString(),
      event: booking.cancellationReason
        ? `Cancelled · ${booking.cancellationReason}`
        : "Cancelled",
    });
  }
  timeline.sort((a, b) => a.whenIso.localeCompare(b.whenIso));

  // Double-booking signal: other Bookings for this same crewMember
  // whose date range overlaps with this one.
  const siblingBookings = booking.crewMember
    ? await prisma.booking.findMany({
        where: {
          resourceType: "PERSON",
          resourceId: booking.crewMember.id,
          id: { not: booking.id },
          status: { not: "CANCELLED" },
          AND: [LIVE_PROJECT_BOOKING],
        },
        include: {
          project: { select: { id: true, name: true, status: true } },
        },
      })
    : [];
  const overlaps: OverlapRow[] = siblingBookings.flatMap((b) =>
    b.startsAt && rangesOverlap(booking.startDate, booking.endDate, b.startsAt, b.endsAt) ? [{
      bookingId: b.id,
      projectId: b.project.id,
      projectTitle: b.project.name,
      startDate: b.startsAt,
      endDate: b.endsAt,
      days: diffDays(b.startsAt, b.endsAt),
      status:
        b.project.status === "closed" || b.project.status === "wrap"
          ? "wrapped"
          : "confirmed",
      lockedRateCents: b.rateCents,
    }] : []);

  const lockedTotal =
    booking.rate != null && days > 0 ? booking.rate * days : null;

  return (
    <div className="space-y-4">
      <header className="space-y-2">
        <div className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          Job {"·"} {booking.project.title}
        </div>
        <div className="flex items-baseline justify-between gap-3 flex-wrap">
          <h2 className="text-lg font-[family-name:var(--font-heading)] font-bold tracking-wide uppercase text-white">
            {booking.crewMember?.name ?? "Unnamed"}{" "}
            {booking.crewMember?.role ? (
              <span className="text-muted">
                {"·"} {booking.crewMember.role}
              </span>
            ) : null}{" "}
            <span className="text-muted">
              {"·"} {days} day{days === 1 ? "" : "s"}
            </span>
          </h2>
          <div className="flex items-center gap-2">
            <Link
              href={`/app/people/${personId}/engagements`}
              className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)] transition-colors"
            >
              {"← All jobs"}
            </Link>
          </div>
        </div>
        <div className="text-xs text-chrome">
          {booking.startDate
            ? formatShortDate(booking.startDate.toISOString())
            : "no start date"}
          {booking.endDate
            ? ` to ${formatShortDate(booking.endDate.toISOString())}`
            : ""}
          {booking.rate != null ? (
            <>
              {" "}
              {"·"} locked at {formatCents(booking.rate)}/day
              {lockedTotal != null ? (
                <span className="text-muted">
                  {" "}
                  ({formatCents(lockedTotal)} total)
                </span>
              ) : null}
            </>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {booking.cancelledAt ? (
            <span className="text-[9px] uppercase tracking-[0.22em] font-bold px-2 py-0.5 border border-red-900/60 bg-red-950/40 text-red-200 rounded-sm font-[family-name:var(--font-heading)]">
              Cancelled
            </span>
          ) : (
            <span className="text-[9px] uppercase tracking-[0.22em] font-bold px-2 py-0.5 border border-steel/80 bg-steel/10 text-white rounded-sm font-[family-name:var(--font-heading)]">
              Confirmed
            </span>
          )}
          {overlaps.length > 0 ? (
            <span className="text-[9px] uppercase tracking-[0.22em] font-bold px-2 py-0.5 border border-amber-500/60 bg-amber-950/40 text-amber-200 rounded-sm font-[family-name:var(--font-heading)]">
              Overlap warning
            </span>
          ) : null}
        </div>
      </header>

      <p className="text-[12px] text-chrome leading-relaxed max-w-3xl">
        States: Hold (pending or confirmed), then Booking (active {"›"} worked{" "}
        {"›"} wrapped). Cancelled and released are terminal off-paths. The strip
        surfaces where this job is right now.
      </p>

      {/* STATE STRIP */}
      <section className="rounded border border-card-border bg-card overflow-hidden">
        <header className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-card-border">
          <h3 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            State strip
          </h3>
          <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
            {booking.project.title}
          </span>
        </header>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-0">
          {strip.map((cell, i) => {
            const isActive = i === activeCellIndex;
            return (
              <div
                key={cell.stage}
                className={`px-4 py-3 border-r last:border-r-0 border-card-border ${
                  isActive
                    ? "bg-steel/10"
                    : cell.state === "past"
                      ? "bg-card/40"
                      : "bg-card/20"
                }`}
              >
                <div
                  className={`text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] ${
                    isActive ? "text-white" : "text-muted"
                  }`}
                >
                  {cell.label}
                </div>
                <div
                  className={`text-xs ${
                    isActive ? "text-white" : "text-chrome"
                  }`}
                >
                  {cell.note ?? (
                    <span className="text-muted">
                      {"...".replace(/\./g, "·")}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* TRANSITION TIMELINE */}
      {timeline.length > 0 ? (
        <section className="rounded border border-card-border bg-card overflow-hidden">
          <header className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-card-border">
            <h3 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
              Transition timeline
            </h3>
            <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              Derived from booking dates
            </span>
          </header>
          <ol className="divide-y divide-card-border">
            {timeline.map((row, i) => (
              <li
                key={i}
                className="flex items-baseline gap-4 px-4 py-2.5 text-[12px]"
              >
                <span className="text-muted text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] min-w-[80px]">
                  {formatShortDate(row.whenIso)}
                </span>
                <span className="text-chrome">{row.event}</span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {/* DOUBLE-BOOKING SIGNAL */}
      {overlaps.length > 0 ? (
        <section className="rounded border border-amber-500/40 bg-amber-500/5 overflow-hidden">
          <header className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-amber-500/30">
            <h3 className="text-xs uppercase tracking-widest text-amber-200 font-[family-name:var(--font-heading)]">
              Double-booking warning
            </h3>
            <span className="text-[10px] uppercase tracking-widest text-amber-200/60 font-[family-name:var(--font-heading)]">
              Warning, never blocking
            </span>
          </header>
          <div className="p-4 space-y-3">
            <p className="text-[12px] text-amber-200 leading-relaxed">
              <span className="text-[10px] uppercase tracking-widest mr-2 font-[family-name:var(--font-heading)]">
                Overlap detected
              </span>
              Same Person held on {overlaps.length === 1 ? "another" : "other"}{" "}
              project{overlaps.length === 1 ? "" : "s"} with overlapping
              windows. Producer review required, not auto-resolved.
            </p>
            <div className="grid gap-3 md:grid-cols-2">
              {/* This job's card */}
              <article className="rounded border border-card-border bg-card p-3 space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
                    {booking.project.title}
                  </span>
                  <span className="text-[9px] uppercase tracking-[0.22em] font-bold px-2 py-0.5 border border-emerald-700/60 bg-emerald-950/40 text-emerald-200 rounded-sm font-[family-name:var(--font-heading)]">
                    Active
                  </span>
                </div>
                <div className="text-[11px] text-chrome">
                  {booking.startDate
                    ? formatShortDate(booking.startDate.toISOString())
                    : ""}
                  {booking.endDate
                    ? ` to ${formatShortDate(booking.endDate.toISOString())}`
                    : ""}{" "}
                  {"·"} {days} day{days === 1 ? "" : "s"}
                </div>
                {lockedTotal != null ? (
                  <div className="text-[11px] text-steel">
                    {formatCents(lockedTotal)} locked
                  </div>
                ) : null}
              </article>
              {overlaps.map((o) => (
                <article
                  key={o.bookingId}
                  className="rounded border border-amber-500/40 bg-amber-500/5 p-3 space-y-1.5"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
                      {o.projectTitle}
                    </span>
                    <span className="text-[9px] uppercase tracking-[0.22em] font-bold px-2 py-0.5 border border-amber-500/60 bg-amber-950/40 text-amber-200 rounded-sm font-[family-name:var(--font-heading)]">
                      Overlap
                    </span>
                  </div>
                  <div className="text-[11px] text-chrome">
                    {o.startDate ? formatShortDate(o.startDate.toISOString()) : "Date not set"}
                    {o.endDate
                      ? ` to ${formatShortDate(o.endDate.toISOString())}`
                      : ""}{" "}
                    {"·"} {o.days} day{o.days === 1 ? "" : "s"}{" "}
                    <span className="text-muted">
                      {"·"} {o.status}
                    </span>
                  </div>
                  {o.lockedRateCents != null ? (
                    <div className="text-[11px] text-steel">
                      {formatCents(o.lockedRateCents)}/day locked
                    </div>
                  ) : (
                    <div className="text-[11px] text-muted">no rate locked</div>
                  )}
                </article>
              ))}
            </div>
            <p className="text-[11px] text-amber-200/70 leading-relaxed">
              Producer can release the other hold, reschedule those dates, or
              confirm the overlap is intentional (rare). The system surfaces,
              the producer judges.
            </p>
          </div>
        </section>
      ) : null}

      {/* LEGEND */}
      <section className="rounded border border-card-border bg-card/40 p-4">
        <div className="flex items-baseline justify-between gap-3 flex-wrap mb-3">
          <h3 className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
            Legend
          </h3>
          <span className="text-[10px] uppercase tracking-widest text-muted/60 font-[family-name:var(--font-heading)]">
            Quick reference
          </span>
        </div>
        <div className="grid gap-3 md:grid-cols-3 text-[11px] text-chrome">
          <div className="space-y-1">
            <span className="text-[9px] uppercase tracking-[0.22em] font-bold px-2 py-0.5 border border-dashed border-card-border text-muted rounded-sm font-[family-name:var(--font-heading)]">
              Hold
            </span>
            <p className="leading-relaxed">
              No rate lock. Hold can be released without affecting payment records.
            </p>
          </div>
          <div className="space-y-1">
            <span className="text-[9px] uppercase tracking-[0.22em] font-bold px-2 py-0.5 border border-steel/80 bg-steel/10 text-white rounded-sm font-[family-name:var(--font-heading)]">
              Booking
            </span>
            <p className="leading-relaxed">
              Rate is financial truth. Override via a change order, a
              successor booking, or a deal memo change.
            </p>
          </div>
          <div className="space-y-1">
            <span className="text-[9px] uppercase tracking-[0.22em] font-bold px-2 py-0.5 border border-emerald-700/60 bg-emerald-950/40 text-emerald-200 rounded-sm font-[family-name:var(--font-heading)]">
              Wrapped
            </span>
            <p className="leading-relaxed">
              Terminal. Booked rate persists, job moves to history.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

export default async function EngagementDetailSection(
  props: EngagementDetailSectionProps,
) {
  // This is a nested async RSC. React resolves it after the parent page has
  // returned, so its lazy Prisma work must enter a fresh tenant scope here.
  const rendered = await runPageInTenantScope(() =>
    EngagementDetailSectionInner(props),
  );
  if (rendered === null) redirect("/sign-in");
  return rendered;
}
