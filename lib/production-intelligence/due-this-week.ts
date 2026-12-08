/**
 * What is due across every open project in the next few days: shoot days,
 * deliverables, tasks, holds and permits. The read behind the MCP daily_brief.
 *
 * No screen asks this across projects today (the dashboard route lists the
 * next ten schedule days and nothing else), so this composes the per-area
 * helpers the project screens already use:
 *  - lib/call-sheet-days getProjectShootDays for shoot days (call sheet time
 *    and location win over the schedule row, orphan call sheets count)
 *  - lib/deliverable-attention isDeliverableOverdue for "overdue"
 *  - the open-item rules of lib/project-assistant-tools find_open_items
 *    (task not Done, hold and permit dates) widened across projects
 *
 * Callers must already be inside a tenant scope. Every date decision is made
 * in the workspace's wall-clock zone (never UTC): the window is whole local
 * days, and shoot days are matched by their zone calendar key.
 */
import type { DeliverableStatus, HoldStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { dayBoundaryInZone, isoDayInZone } from "@/lib/dates";
import { getProjectShootDays } from "@/lib/call-sheet-days";
import { isDeliverableOverdue } from "@/lib/deliverable-attention";
import { ON_SET_PROJECT_STATUSES } from "@/lib/on-set";
import { getTenantTimeZone } from "@/lib/tenant-timezone";
import { requireTenant, runWithTenant } from "@/lib/tenant-context";

export const DUE_THIS_WEEK_CAP = 50;
const SHOOT_PROJECT_CAP = 25;

export const DELIVERABLE_STATUS_LABELS: Record<DeliverableStatus, string> = {
  NOT_STARTED: "Not started",
  IN_PRODUCTION: "In production",
  IN_EDIT: "In edit",
  IN_REVIEW: "In review",
  REVISION: "Revision",
  APPROVED: "Approved",
  DELIVERED: "Delivered",
};

export const HOLD_STATUS_LABELS: Record<HoldStatus, string> = {
  pending: "Pending",
  confirmed: "Confirmed",
  released: "Released",
};

export interface DueShootDay {
  date: string;
  dayNumber: number;
  project: { id: string; name: string };
  scheduleDayId: string | null;
  callTime: string | null;
  wrapTime: string | null;
  location: string | null;
  callSheetStatus: string | null;
}

export interface DueDeliverable {
  id: string;
  title: string;
  project: { id: string; name: string };
  status: string;
  dueDate: string;
  overdue: boolean;
}

export interface DueTask {
  id: string;
  title: string;
  project: { id: string; name: string } | null;
  status: string;
  priority: string;
  isCritical: boolean;
  dueDate: string;
  overdue: boolean;
}

export interface ExpiringHold {
  id: string;
  what: string;
  project: { id: string; name: string } | null;
  status: string;
  expiresAt: string;
  expiresOn: string;
}

export interface ExpiringPermit {
  id: string;
  name: string;
  project: { id: string; name: string };
  status: string;
  expiresAt: string;
  expiresOn: string;
}

export interface DueThisWeek {
  timeZone: string;
  today: string;
  through: string;
  days: number;
  shootDays: DueShootDay[];
  deliverables: DueDeliverable[];
  tasks: DueTask[];
  holds: ExpiringHold[];
  permits: ExpiringPermit[];
  /** True for any list that hit its cap, so the reader knows it is partial. */
  truncated: { shootDays: boolean; deliverables: boolean; tasks: boolean; holds: boolean; permits: boolean };
}

function addDays(dayKey: string, days: number): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days, 12)).toISOString().slice(0, 10);
}

const openProject = { deletedAt: null, status: { in: ON_SET_PROJECT_STATUSES } } as const;

export async function loadDueThisWeek(params: { days: number; now?: Date }): Promise<DueThisWeek> {
  const now = params.now ?? new Date();
  const timeZone = await getTenantTimeZone();
  // Stamp the zone so lib/call-sheet-days shootDayKey reads the workspace's
  // calendar, not the UTC default a token-authenticated scope carries.
  return runWithTenant({ ...requireTenant(), timezone: timeZone }, async () => {
    const today = isoDayInZone(now, timeZone);
    const through = addDays(today, params.days - 1);
    const windowStart = dayBoundaryInZone(today, "start", timeZone)!;
    const windowEnd = dayBoundaryInZone(through, "end", timeZone)!;
    // Shoot dates are noon-UTC values; widen the query by a day each side and
    // decide membership by the zone calendar key below.
    const dayMs = 24 * 60 * 60 * 1000;
    const queryStart = new Date(windowStart.getTime() - dayMs);
    const queryEnd = new Date(windowEnd.getTime() + dayMs);

    const [scheduled, orphaned, deliverables, tasks, holds, permits] = await Promise.all([
      prisma.scheduleDay.findMany({
        where: { date: { gte: queryStart, lte: queryEnd }, project: openProject },
        select: { projectId: true },
        distinct: ["projectId"],
        take: SHOOT_PROJECT_CAP,
      }),
      prisma.callSheet.findMany({
        where: { scheduleDayId: null, shootDate: { gte: queryStart, lte: queryEnd }, project: openProject },
        select: { projectId: true },
        distinct: ["projectId"],
        take: SHOOT_PROJECT_CAP,
      }),
      prisma.deliverable.findMany({
        where: {
          project: openProject,
          status: { notIn: ["APPROVED", "DELIVERED"] },
          dueDate: { not: null, lte: windowEnd },
        },
        select: { id: true, title: true, status: true, dueDate: true, project: { select: { id: true, name: true } } },
        orderBy: { dueDate: "asc" },
        take: DUE_THIS_WEEK_CAP + 1,
      }),
      prisma.task.findMany({
        where: {
          status: { not: "Done" },
          dueDate: { not: null, lte: windowEnd },
          board: { project: openProject },
        },
        select: {
          id: true,
          title: true,
          status: true,
          priority: true,
          isCritical: true,
          dueDate: true,
          board: { select: { project: { select: { id: true, name: true } } } },
        },
        orderBy: [{ dueDate: "asc" }, { isCritical: "desc" }],
        take: DUE_THIS_WEEK_CAP + 1,
      }),
      prisma.hold.findMany({
        where: {
          status: { not: "released" },
          expiresAt: { gte: windowStart, lte: windowEnd },
          OR: [{ projectId: null }, { project: openProject }],
        },
        select: {
          id: true,
          status: true,
          expiresAt: true,
          reason: true,
          resourceType: true,
          project: { select: { id: true, name: true } },
          gearItem: { select: { name: true } },
          crewMember: { select: { name: true } },
          vendor: { select: { name: true } },
          location: { select: { name: true } },
        },
        orderBy: { expiresAt: "asc" },
        take: DUE_THIS_WEEK_CAP + 1,
      }),
      prisma.permit.findMany({
        where: { expiresAt: { gte: windowStart, lte: windowEnd }, project: openProject },
        select: {
          id: true,
          name: true,
          kind: true,
          status: true,
          expiresAt: true,
          project: { select: { id: true, name: true } },
        },
        orderBy: { expiresAt: "asc" },
        take: DUE_THIS_WEEK_CAP + 1,
      }),
    ]);

    const projectIds = [...new Set([...scheduled, ...orphaned].map((row) => row.projectId))].slice(0, SHOOT_PROJECT_CAP);
    const projects = projectIds.length
      ? await prisma.project.findMany({ where: { id: { in: projectIds }, ...openProject }, select: { id: true, name: true } })
      : [];
    const shootRows: DueShootDay[] = [];
    for (const project of projects) {
      for (const day of await getProjectShootDays(project.id)) {
        if (day.dateKey < today || day.dateKey > through) continue;
        shootRows.push({
          date: day.dateKey,
          dayNumber: day.dayNumber,
          project,
          scheduleDayId: day.scheduleDayId,
          callTime: day.callTime,
          wrapTime: day.wrapTime,
          location: [day.locationName, day.locationAddress].filter(Boolean).join(", ") || null,
          callSheetStatus: day.callSheetStatus,
        });
      }
    }
    shootRows.sort((a, b) => a.date.localeCompare(b.date) || a.project.name.localeCompare(b.project.name));

    const cap = <T,>(rows: T[]) => ({ data: rows.slice(0, DUE_THIS_WEEK_CAP), truncated: rows.length > DUE_THIS_WEEK_CAP });
    const shoot = cap(shootRows);
    const dels = cap(deliverables);
    const tks = cap(tasks);
    const hds = cap(holds);
    const pms = cap(permits);

    return {
      timeZone,
      today,
      through,
      days: params.days,
      shootDays: shoot.data,
      deliverables: dels.data.map((row) => ({
        id: row.id,
        title: row.title,
        project: row.project,
        status: DELIVERABLE_STATUS_LABELS[row.status],
        dueDate: isoDayInZone(row.dueDate!, timeZone),
        overdue: isDeliverableOverdue(row.dueDate!.toISOString(), row.status, windowStart),
      })),
      tasks: tks.data.map((row) => ({
        id: row.id,
        title: row.title,
        project: row.board.project,
        status: row.status,
        priority: row.priority,
        isCritical: row.isCritical,
        dueDate: isoDayInZone(row.dueDate!, timeZone),
        overdue: row.dueDate!.getTime() < windowStart.getTime(),
      })),
      holds: hds.data.map((row) => {
        const named = row.gearItem?.name ?? row.crewMember?.name ?? row.vendor?.name ?? row.location?.name ?? null;
        return {
          id: row.id,
          what: [named, row.reason].filter(Boolean).join(": ") || "Hold",
          project: row.project,
          status: HOLD_STATUS_LABELS[row.status],
          expiresAt: row.expiresAt!.toISOString(),
          expiresOn: isoDayInZone(row.expiresAt!, timeZone),
        };
      }),
      permits: pms.data.map((row) => ({
        id: row.id,
        name: row.name ?? String(row.kind).replace(/_/g, " ").toLowerCase(),
        project: row.project,
        status: row.status,
        expiresAt: row.expiresAt!.toISOString(),
        expiresOn: isoDayInZone(row.expiresAt!, timeZone),
      })),
      truncated: {
        shootDays: shoot.truncated,
        deliverables: dels.truncated,
        tasks: tks.truncated,
        holds: hds.truncated,
        permits: pms.truncated,
      },
    };
  });
}
