import { prisma } from "@/lib/prisma";
import { formatCents, formatShortDate } from "@/lib/people/detail-loader";
import EditStandingRateInline from "../EditStandingRateInline";

/**
 * Standing vs Locked side-by-side rate-card view.
 *
 * Standing side: stacked per-service cards. A Person who works as Key
 * Grip and AC carries two stacked Standing cards here, each with its
 * own drift history. Service keying lives on PersonRateCard.serviceLabel.
 *
 * Locked side: every Booking that has a rate. Bookings do not carry a
 * serviceLabel of their own, so locked snapshots are not grouped per
 * service here. The variance is the locked rate minus
 * Booking.standingDayRateCentsAtLock, the cents the standing card read at
 * lock time; Booking.standingRateCardIdAtLock records which card that was.
 * Both are written by lib/people/lock-event.ts at every point a rate locks.
 * A booking made before that module existed has neither and shows no
 * variance, which is correct: nothing recorded what standing was that day.
 *
 * Drift history: walks the supersedes chain within each service.
 */

interface RateCardVersion {
  id: string;
  serviceLabel: string;
  dayRateCents: number | null;
  halfDayRateCents: number | null;
  kitFeeCents: number | null;
  otMultiplier: string | null;
  unit: string;
  notes: string | null;
  effectiveDate: Date | null;
  createdAt: Date;
  isCurrent: boolean;
  // Friendly label like "v1", "v2", scoped per service.
  version: string;
}

interface ServiceGroup {
  serviceLabel: string;
  versions: RateCardVersion[];
  createdByName: string | null;
}

const SNAPSHOT_STATUS_LABELS: Record<"wrapped" | "active" | "held" | "cancelled", string> = {
  wrapped: "Wrapped",
  active: "Active",
  held: "Held",
  cancelled: "Cancelled",
};

interface LockedSnapshot {
  bookingId: string;
  projectId: string;
  projectTitle: string;
  startDate: Date | null;
  endDate: Date | null;
  days: number;
  status: "wrapped" | "active" | "held" | "cancelled";
  lockedRateCents: number;
  standingAtLockCents: number | null;
  standingCardVersionAtLock: string | null;
  rationale: string | null;
}

interface StandingVsLockedSectionProps {
  personId: string;
  /**
   * Suggested service labels for the "Set rate" / "Add service" form
   * (typically the Person's known crew roles). The section still allows
   * free-text entry; this only drives the autocomplete list.
   */
  serviceSuggestions: string[];
}

async function loadRateHistory(personId: string): Promise<{
  groups: ServiceGroup[];
  versionLabelByCardId: Map<string, string>;
}> {
  const cards = await prisma.personRateCard.findMany({
    where: { personId, deletedAt: null },
    orderBy: { createdAt: "asc" },
  });
  const versionLabelByCardId = new Map<string, string>();
  if (cards.length === 0) {
    return { groups: [], versionLabelByCardId };
  }

  // Group by serviceLabel (null is bucketed as "Day rate" for display
  // safety; the backfill should have populated everything but be defensive).
  const byService = new Map<string, typeof cards>();
  for (const c of cards) {
    const key = c.serviceLabel ?? "Day rate";
    const list = byService.get(key) ?? [];
    list.push(c);
    byService.set(key, list);
  }

  const groups: ServiceGroup[] = [];
  for (const [serviceLabel, list] of byService) {
    const versions: RateCardVersion[] = list.map((c, i) => {
      const version = `v${i + 1}`;
      versionLabelByCardId.set(c.id, version);
      return {
        id: c.id,
        serviceLabel,
        dayRateCents: c.dayRateCents,
        halfDayRateCents: c.halfDayRateCents,
        kitFeeCents: c.kitFeeCents,
        otMultiplier: c.otMultiplier ? c.otMultiplier.toString() : null,
        unit: c.unit,
        notes: c.notes,
        effectiveDate: c.effectiveDate,
        createdAt: c.createdAt,
        isCurrent: c.supersededByCardId == null,
        version,
      };
    });
    groups.push({
      serviceLabel,
      versions,
      createdByName: null,
    });
  }
  groups.sort((a, b) => a.serviceLabel.localeCompare(b.serviceLabel));
  return { groups, versionLabelByCardId };
}

async function loadLockedSnapshots(personId: string): Promise<LockedSnapshot[]> {
  const crewMembers = await prisma.crewMember.findMany({
    where: { personId, deletedAt: null },
    select: { id: true },
  });
  if (crewMembers.length === 0) return [];

  const bookings = await prisma.booking.findMany({
    where: {
      crewMemberId: { in: crewMembers.map((member) => member.id) },
      rateCents: { not: null },
    },
    orderBy: { startsAt: "desc" },
    include: {
      project: { select: { id: true, name: true, status: true } },
    },
  });

  return bookings.map((b) => {
    const startDate = b.startsAt;
    const endDate = b.endsAt;
    const days =
      startDate && endDate
        ? Math.max(
            1,
            Math.round(
              (endDate.getTime() - startDate.getTime()) /
                (1000 * 60 * 60 * 24),
            ) + 1,
          )
        : 1;
    const projectStatus = String(b.project.status).toLowerCase();
    const status: LockedSnapshot["status"] =
      b.cancelledAt || b.status === "CANCELLED"
      ? "cancelled"
      : ["complete", "archived", "closed", "wrap"].includes(projectStatus)
        ? "wrapped"
        : "active";
    return {
      bookingId: b.id,
      projectId: b.project.id,
      projectTitle: b.project.name,
      startDate,
      endDate,
      days,
      status,
      lockedRateCents: b.rateCents!,
      standingAtLockCents: b.standingDayRateCentsAtLock,
      // PE stores the snapshotted amount but not the donor card id.
      standingCardVersionAtLock: null,
      rationale: b.rateVarianceRationale,
    };
  });
}

export default async function StandingVsLockedSection({
  personId,
  serviceSuggestions,
}: StandingVsLockedSectionProps) {
  // PE seam: nested async RSCs render outside the page wrapper's tenant
  // scope (lazy render pass): enter it here, fail-closed guard verified.
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const loaded = await runPageInTenantScope(async () => {
    const history = await loadRateHistory(personId);
    const snapshots = await loadLockedSnapshots(personId);
    return { history, snapshots };
  });
  if (!loaded) return null;
  const { history, snapshots } = loaded;

  const serviceCount = history.groups.length;
  const serviceWord = serviceCount === 1 ? "service" : "services";

  return (
    <div className="space-y-4">
      <header className="space-y-2">
        <div className="flex items-baseline justify-between gap-3 flex-wrap">
          <h2 className="text-sm uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Usual vs booked rate
          </h2>
          <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
            {serviceCount} {serviceWord}, {snapshots.length} booked job
            {snapshots.length === 1 ? "" : "s"}
          </span>
        </div>
        <p className="text-[12px] text-chrome leading-relaxed max-w-3xl">
          A usual rate is advisory. It is never financial truth. A booked
          rate is the agreed value on a specific job, frozen at lock
          time. They render side-by-side so a producer can read both without
          conflating them.
        </p>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        {/* LEFT: Standing column, stack of per-service cards */}
        <section className="space-y-3">
          <EditStandingRateInline
            personId={personId}
            initial={null}
            serviceSuggestions={serviceSuggestions}
            buttonLabel={serviceCount === 0 ? "Set rate" : "+ Add service rate"}
          >
            <div className="flex items-center gap-2">
              <span className="text-[9px] uppercase tracking-[0.22em] font-bold px-2 py-0.5 border border-steel/80 text-steel bg-steel/5 rounded-sm font-[family-name:var(--font-heading)]">
                Usual
              </span>
              <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                Advisory rate cards
              </span>
            </div>
          </EditStandingRateInline>

          {history.groups.length === 0 ? (
            <p className="text-[11px] text-muted leading-relaxed border border-dashed border-steel/40 bg-card/40 p-4 rounded">
              No usual rate cards on file. Use the button above to set
              one per service so producers have an advisory rate to quote
              against.
            </p>
          ) : (
            history.groups.map((g) => (
              <ServiceCard
                key={g.serviceLabel}
                group={g}
                personId={personId}
                serviceSuggestions={serviceSuggestions}
              />
            ))
          )}
        </section>

        {/* RIGHT: Locked snapshots */}
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <span className="text-[9px] uppercase tracking-[0.22em] font-bold px-2 py-0.5 border border-steel/80 text-white bg-steel/10 rounded-sm font-[family-name:var(--font-heading)]">
              Booked
            </span>
            <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              Financial truth {"·"} {snapshots.length} job
              {snapshots.length === 1 ? "" : "s"}
            </span>
          </div>

          {snapshots.length === 0 ? (
            <p className="text-[11px] text-muted leading-relaxed">
              No booked jobs yet. Bookings appear here once a producer
              creates one on a project that references this Person.
            </p>
          ) : (
            <div className="space-y-2">
              {snapshots.map((s) => {
                const variance =
                  s.standingAtLockCents != null
                    ? s.lockedRateCents - s.standingAtLockCents
                    : null;
                return (
                  <article
                    key={s.bookingId}
                    className="rounded border border-card-border bg-card p-3 space-y-1.5"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
                        {s.projectTitle}
                      </span>
                      <span
                        className={`text-[9px] uppercase tracking-[0.22em] font-bold px-2 py-0.5 border rounded-sm font-[family-name:var(--font-heading)] ${
                          s.status === "wrapped"
                            ? "border-emerald-700/60 bg-emerald-950/40 text-emerald-200"
                            : s.status === "active"
                              ? "border-steel/80 bg-steel/10 text-white"
                              : s.status === "cancelled"
                                ? "border-red-900/60 bg-red-950/40 text-red-200"
                                : "border-card-border text-muted"
                        }`}
                      >
                        {SNAPSHOT_STATUS_LABELS[s.status]}
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between text-[11px]">
                      <span className="text-muted">
                        {s.startDate ? formatShortDate(s.startDate.toISOString()) : "Date not set"}
                        {s.endDate
                          ? ` to ${formatShortDate(s.endDate.toISOString()).replace(/.*-/, "")}`
                          : ""}{" "}
                        {"·"} {s.days} day{s.days === 1 ? "" : "s"}
                      </span>
                      <span className="text-steel">
                        <span className="text-[9px] uppercase tracking-[0.22em] font-bold px-1.5 py-0.5 border border-steel/80 text-white bg-steel/10 rounded-sm font-[family-name:var(--font-heading)] mr-2">
                          Booked
                        </span>
                        {formatCents(s.lockedRateCents)}/day
                      </span>
                    </div>
                    {variance !== null ? (
                      <div className="text-[11px] text-chrome">
                        <span className="text-muted">Variance</span>{" "}
                        {variance === 0 ? (
                          "$0 vs. usual rate at lock"
                        ) : (
                          <>
                            {variance > 0 ? "+" : ""}
                            {formatCents(variance)}/day
                            {s.standingCardVersionAtLock ? (
                              <span className="text-muted">
                                {" over usual rate " +
                                  s.standingCardVersionAtLock}
                              </span>
                            ) : null}
                          </>
                        )}
                      </div>
                    ) : null}
                    {s.rationale ? (
                      <div className="text-[11px] text-chrome">
                        <span className="text-muted">Rationale</span>{" "}
                        {s.rationale}
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {snapshots.length > 0 && history.groups.length > 0 ? (
        <section className="rounded border border-card-border bg-card/40 p-4 space-y-2">
          <div className="flex items-center gap-2">
            <h3 className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              Reading these together
            </h3>
            <span className="text-[10px] uppercase tracking-widest text-muted/60 font-[family-name:var(--font-heading)]">
              Three observations
            </span>
          </div>
          <ol className="text-[12px] text-chrome leading-relaxed space-y-1.5 list-decimal pl-5">
            <li>
              Each booked rate stays at its booked value. Usual-rate raises
              after the lock do not retroactively update the booked figure.
              Financial truth is frozen at lock time.
            </li>
            <li>
              The variance recorded on each Booking references whichever
              usual-rate version was current at the moment of lock, not the
              latest. Producers reading older bookings see the usual rate they
              were quoting against.
            </li>
            <li>
              If this Person raises their usual rate today, every booked figure
              on this page stays the same. Only future estimates and proposals
              see the new advisory value.
            </li>
          </ol>
        </section>
      ) : null}
    </div>
  );
}

function ServiceCard({
  group,
  personId,
  serviceSuggestions,
}: {
  group: ServiceGroup;
  personId: string;
  serviceSuggestions: string[];
}) {
  const currentVersion = group.versions.find((v) => v.isCurrent);
  return (
    <section className="rounded border border-dashed border-steel/40 bg-card/40 p-4 space-y-3">
      <EditStandingRateInline
        personId={personId}
        serviceSuggestions={serviceSuggestions}
        initial={
          currentVersion
            ? {
                serviceLabel: group.serviceLabel,
                dayRateDollars:
                  currentVersion.dayRateCents != null
                    ? (currentVersion.dayRateCents / 100).toString()
                    : "",
                halfDayRateDollars:
                  currentVersion.halfDayRateCents != null
                    ? (currentVersion.halfDayRateCents / 100).toString()
                    : "",
                kitFeeDollars:
                  currentVersion.kitFeeCents != null
                    ? (currentVersion.kitFeeCents / 100).toString()
                    : "",
                otMultiplier: currentVersion.otMultiplier ?? "",
                unit: currentVersion.unit,
                notes: currentVersion.notes ?? "",
                effectiveDate: currentVersion.effectiveDate
                  ? currentVersion.effectiveDate.toISOString().slice(0, 10)
                  : "",
              }
            : null
        }
        lockServiceLabel
        buttonLabel="Edit rate"
      >
        <span className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          {group.serviceLabel}
        </span>
      </EditStandingRateInline>

      {currentVersion ? (
        <>
          <div className="flex items-baseline justify-between gap-2 border-b border-card-border pb-2">
            <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              {currentVersion.version}
            </span>
            <span className="text-[11px] text-muted">
              {currentVersion.effectiveDate
                ? `effective ${formatShortDate(currentVersion.effectiveDate.toISOString())}`
                : "no effective date"}
            </span>
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              Day rate
            </span>
            <span className="text-2xl font-[family-name:var(--font-heading)] text-white">
              {currentVersion.dayRateCents != null
                ? formatCents(currentVersion.dayRateCents)
                : "–"}
            </span>
          </div>

          {group.versions.length > 1 ? (
            <div className="space-y-1 pt-2 border-t border-card-border">
              <div className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                Drift history
              </div>
              {group.versions.map((v) => (
                <div
                  key={v.id}
                  className="flex items-baseline justify-between text-[11px]"
                >
                  <span className="text-muted">
                    {v.effectiveDate
                      ? formatShortDate(v.effectiveDate.toISOString())
                      : formatShortDate(v.createdAt.toISOString())}
                  </span>
                  <span className="text-steel">
                    {v.version} {" · "}
                    {v.dayRateCents != null ? formatCents(v.dayRateCents) : "–"}
                    {v.isCurrent ? (
                      <span className="text-white">{" (current)"}</span>
                    ) : null}
                  </span>
                </div>
              ))}
            </div>
          ) : null}

          <div className="text-[11px] text-muted pt-2 border-t border-card-border space-y-1">
            {group.createdByName ? (
              <p>Source: manual {"· entered by " + group.createdByName}</p>
            ) : null}
            <p>
              <span className="text-chrome">May be read by:</span> estimator,
              AP, bid scenario, proposal builder.
            </p>
            <p>
              <span className="text-chrome">Never read by:</span> invoice,
              payroll, AP/AR, the books, wrap reports.
            </p>
          </div>
        </>
      ) : null}
    </section>
  );
}
