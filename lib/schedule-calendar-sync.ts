import {
  buildCalendarEventInput,
  createGoogleCalendarEvent,
  deleteGoogleCalendarEvent,
  updateGoogleCalendarEvent,
} from "@/lib/integrations/google-calendar";
import {
  hasConnectedIntegration,
  requireIntegrationAccessToken,
  updateIntegrationActivity,
} from "@/lib/integrations/connection";
import { isSyntheticMoneyProject } from "@/lib/example-project";
import { logError, logWarn } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { getTenant } from "@/lib/tenant-context";

export type CalendarSyncOutcome =
  | "created"
  | "updated"
  | "skipped"
  | "failed";

export interface CalendarBackfillResult {
  fetched: number;
  created: number;
  updated: number;
  skipped: number;
  failed: number;
}

function hasExpectedTenantScope(tenantId: string): boolean {
  const current = getTenant();
  if (current?.tenantId === tenantId) return true;
  logWarn(
    { route: "schedule-calendar-sync", tenantId },
    "calendar mirror skipped outside its authenticated tenant scope",
  );
  return false;
}

/**
 * Only real, live work belongs on the owner's Google Calendar.
 *
 * Example fixtures (the guided walkthrough and the calendar holds in
 * lib/example-calendar-seed.ts) carry fake dates, and the calendar seed
 * re-dates them around `now` on every run, so mirroring them makes the owner
 * look booked on days they are free. Same classifier the money surfaces use.
 */
export function isCalendarMirrorable(project: {
  id: string;
  isExample?: boolean | null;
  deletedAt?: Date | null;
}): boolean {
  return !isSyntheticMoneyProject(project) && !project.deletedAt;
}

async function syncOneScheduleDay(
  accessToken: string,
  scheduleDayId: string,
): Promise<CalendarSyncOutcome> {
  const [day, config] = await Promise.all([
    prisma.scheduleDay.findFirst({
      where: { id: scheduleDayId },
      include: {
        project: {
          select: { id: true, name: true, isExample: true, deletedAt: true },
        },
      },
    }),
    prisma.tenantConfig.findFirst({ select: { ianaTimezone: true } }),
  ]);
  if (!day) return "skipped";
  if (!isCalendarMirrorable(day.project)) {
    // Take down anything an earlier sync already mirrored.
    if (day.calendarEventId) {
      await deleteGoogleCalendarEvent(accessToken, day.calendarEventId);
      await prisma.scheduleDay.update({
        where: { id: day.id },
        data: { calendarEventId: null },
      });
    }
    return "skipped";
  }
  const input = buildCalendarEventInput(
    {
      id: day.id,
      date: day.date,
      startTime: day.startTime,
      wrapTime: day.wrapTime,
      locationName: day.locationName,
      locationAddress: day.locationAddress,
      notes: day.notes,
      label: day.label,
      projectName: day.project.name,
    },
    config?.ianaTimezone || "UTC",
  );
  if (!input) return "skipped";

  if (day.calendarEventId) {
    await updateGoogleCalendarEvent(
      accessToken,
      day.calendarEventId,
      input,
    );
    return "updated";
  }
  const event = await createGoogleCalendarEvent(accessToken, input);
  await prisma.scheduleDay.update({
    where: { id: day.id },
    data: { calendarEventId: event.id },
  });
  return "created";
}

export async function syncScheduleDayToCalendar(
  tenantId: string,
  scheduleDayId: string,
): Promise<CalendarSyncOutcome> {
  if (!hasExpectedTenantScope(tenantId)) return "skipped";
  if (!(await hasConnectedIntegration("google_calendar"))) return "skipped";
  try {
    const accessToken =
      await requireIntegrationAccessToken("google_calendar");
    const outcome = await syncOneScheduleDay(accessToken, scheduleDayId);
    await updateIntegrationActivity({
      providerId: "google_calendar",
      syncSummary: { [outcome]: 1 },
    });
    return outcome;
  } catch (error) {
    logError(
      { route: "schedule-calendar-sync.sync", tenantId, scheduleDayId },
      error,
    );
    await updateIntegrationActivity({
      providerId: "google_calendar",
      error: "Google Calendar needs to be reconnected or tried again",
    }).catch(() => undefined);
    return "failed";
  }
}

export async function syncAllScheduleDaysToCalendar(
  tenantId: string,
): Promise<CalendarBackfillResult> {
  const summary: CalendarBackfillResult = {
    fetched: 0,
    created: 0,
    updated: 0,
    skipped: 0,
    failed: 0,
  };
  if (!hasExpectedTenantScope(tenantId)) return summary;
  try {
    const accessToken =
      await requireIntegrationAccessToken("google_calendar");
    const days = await prisma.scheduleDay.findMany({
      orderBy: [{ date: "asc" }, { sortOrder: "asc" }],
      select: { id: true },
    });
    summary.fetched = days.length;
    for (const day of days) {
      try {
        const outcome = await syncOneScheduleDay(accessToken, day.id);
        summary[outcome] += 1;
      } catch (error) {
        summary.failed += 1;
        logError(
          { route: "schedule-calendar-sync.backfill", tenantId, dayId: day.id },
          error,
        );
      }
    }
    await updateIntegrationActivity({
      providerId: "google_calendar",
      syncSummary: summary,
      error:
        summary.failed > 0
          ? `${summary.failed} shoot day${summary.failed === 1 ? "" : "s"} could not be synced`
          : null,
    });
    return summary;
  } catch (error) {
    await updateIntegrationActivity({
      providerId: "google_calendar",
      error: "Google Calendar needs to be reconnected or tried again",
    }).catch(() => undefined);
    throw error;
  }
}

export async function removeScheduleDayFromCalendar(
  tenantId: string,
  calendarEventId: string,
): Promise<void> {
  if (!calendarEventId || !hasExpectedTenantScope(tenantId)) return;
  if (!(await hasConnectedIntegration("google_calendar"))) return;
  try {
    const accessToken =
      await requireIntegrationAccessToken("google_calendar");
    await deleteGoogleCalendarEvent(accessToken, calendarEventId);
    await updateIntegrationActivity({
      providerId: "google_calendar",
      syncSummary: { deleted: 1 },
    });
  } catch (error) {
    logError(
      {
        route: "schedule-calendar-sync.delete",
        tenantId,
        calendarEventId,
      },
      error,
    );
  }
}
