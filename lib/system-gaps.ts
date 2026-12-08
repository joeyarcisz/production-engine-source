/**
 * Computed system gaps: derived "live" actions a project should resolve.
 *
 * These are NOT stored Tasks. They're synthesized on-demand by joining
 * production state across models (ScheduleDay / CallSheet / ProjectCrew /
 * Deliverable / etc.) and surfaced alongside stored isCritical Tasks in
 * the project Tasks tab.
 *
 * Spec mapping (§8 Type A: System tasks, auto-detected):
 *   - Missing call sheets for shoot days
 *   - Schedule days with null wrapTime within 7 days of shoot
 *   - Deliverables with no version variants
 *   - Crew rows with bookingStatus=held but no booking lock past 7 days
 *
 * The detection rules are intentionally conservative: false positives
 * make the list noise; false negatives surface as Phase 1 isCritical Tasks
 * (or as the producer asks the assistant). Iterate the rule set against
 * dogfood signal, not in advance.
 */
import { prisma } from "./prisma";

export type SystemGapKind =
  | "schedule_day_no_call_sheet"
  | "schedule_day_no_wrap_time"
  | "deliverable_no_versions"
  | "crew_held_too_long";

export interface SystemGap {
  kind: SystemGapKind;
  /** Concise label for UI rendering. */
  title: string;
  /** Short reason / detail for the producer. */
  detail: string;
  /** Optional related entity id (ScheduleDay, Deliverable, ProjectCrew, etc.). */
  entityId?: string;
  /** Path inside the admin to remediate the gap. */
  remediationHref: string;
}

const HELD_TOO_LONG_DAYS = 7;
const NEAR_SHOOT_WINDOW_DAYS = 7;

/**
 * Compute live system gaps for a project. Returns an empty array if no
 * issues are detected. Order: schedule first (chronological), then
 * crew lifecycle, then deliveries.
 */
export async function computeSystemGaps(
  projectId: string,
): Promise<SystemGap[]> {
  const now = new Date();
  const nearShootCutoff = new Date(
    now.getTime() + NEAR_SHOOT_WINDOW_DAYS * 86_400_000,
  );
  const heldCutoff = new Date(
    now.getTime() - HELD_TOO_LONG_DAYS * 86_400_000,
  );

  const [scheduleDays, deliverables, heldCrew] = await Promise.all([
    prisma.scheduleDay.findMany({
      where: { projectId },
      orderBy: { date: "asc" },
      select: {
        id: true,
        date: true,
        wrapTime: true,
        locationName: true,
        callSheet: { select: { id: true } },
      },
    }),
    prisma.deliverable.findMany({
      where: { projectId },
      select: {
        id: true,
        title: true,
        _count: { select: { versionVariants: true } },
      },
    }),
    prisma.projectCrew.findMany({
      where: {
        projectId,
        bookingStatus: "held",
        // The lifecycle column has no `updatedAt` of its own, so we proxy
        // with the row's createdAt: held that's been sitting since at
        // least HELD_TOO_LONG_DAYS ago is the signal.
        createdAt: { lte: heldCutoff },
      },
      select: { id: true, name: true, role: true, createdAt: true },
    }),
  ]);

  const gaps: SystemGap[] = [];

  for (const day of scheduleDays) {
    if (!day.callSheet) {
      gaps.push({
        kind: "schedule_day_no_call_sheet",
        title: `No call sheet for ${formatDate(day.date)}`,
        detail: day.locationName
          ? `${day.locationName} shoot day has no call sheet linked.`
          : "Shoot day has no call sheet linked.",
        entityId: day.id,
        remediationHref: `/app/production/projects/${projectId}?tab=callsheets`,
      });
    }
    if (
      !day.wrapTime &&
      day.date <= nearShootCutoff &&
      day.date >= startOfDay(now)
    ) {
      gaps.push({
        kind: "schedule_day_no_wrap_time",
        title: `Wrap time unset for ${formatDate(day.date)}`,
        detail: `Shoot is within ${NEAR_SHOOT_WINDOW_DAYS} days. Lock wrap time before PPM.`,
        entityId: day.id,
        remediationHref: `/app/production/projects/${projectId}?tab=schedule`,
      });
    }
  }

  for (const crew of heldCrew) {
    const ageDays = Math.floor(
      (now.getTime() - crew.createdAt.getTime()) / 86_400_000,
    );
    gaps.push({
      kind: "crew_held_too_long",
      title: `${crew.name} held ${ageDays} days`,
      detail: `${crew.role}: held without booking. Confirm or release the hold.`,
      entityId: crew.id,
      remediationHref: `/app/production/projects/${projectId}?tab=crew`,
    });
  }

  for (const deliverable of deliverables) {
    if (deliverable._count.versionVariants === 0) {
      gaps.push({
        kind: "deliverable_no_versions",
        title: `${deliverable.title}: no versions`,
        detail:
          "Deliverable has no version variants. Post must produce at least one.",
        entityId: deliverable.id,
        remediationHref: `/app/production/projects/${projectId}/traffic`,
      });
    }
  }

  return gaps;
}

function formatDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function startOfDay(d: Date): Date {
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  return out;
}
