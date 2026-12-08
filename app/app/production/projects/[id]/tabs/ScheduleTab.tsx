"use client";

import type { ShootDayScheduleStatus } from "@prisma/client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { EmptyState } from "@/components/app/EmptyState";
import { adminOk, adminErrorMessage } from "@/lib/admin-fetch";
import { projectScheduleHref, selectedScheduleDayId } from "@/lib/project-schedule-navigation";
import type { ProjectDetail, LocationOption, ShootDayScheduleSummary, CallSheetSummary } from "@/lib/production-types";
import ShootDayScheduleEditor from "@/components/admin/production/ShootDayScheduleEditor";
import { formatTime } from "@/lib/printable-helpers";
import {
  PLANNED_DAY_COST_HELP,
  PLANNED_DAY_COST_LABEL,
} from "@/lib/schedule-day-cost";

function formatDate(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

const STATUS_COLORS: Record<ShootDayScheduleStatus, string> = {
  DRAFT: "#707070",
  PUBLISHED: "#4488ff",
  LIVE: "#44cc88",
};

export interface ScheduleTabProps {
  projectId: string;
  scheduleDays: (ProjectDetail["scheduleDays"][number] & {
    shootDaySchedule?: ShootDayScheduleSummary | null;
  })[];
  locations: LocationOption[];
  callSheets: CallSheetSummary[];
}

export default function ScheduleTab({ projectId, scheduleDays, locations, callSheets }: ScheduleTabProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const search = searchParams?.toString() ?? "";
  const expandedDayId = selectedScheduleDayId(search, scheduleDays);
  const [creatingForDayId, setCreatingForDayId] = useState<string | null>(null);
  const [creationError, setCreationError] = useState<{ dayId: string; message: string } | null>(null);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  async function handleCreateSchedule(dayId: string, dayDate: string) {
    const originHref = window.location.href;
    setCreatingForDayId(dayId);
    setCreationError(null);
    try {
      const dateLabel = formatDate(dayDate);
      await adminOk("/api/production/shoot-day-schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          scheduleDayId: dayId,
          title: `${dateLabel} Schedule`,
        }),
      }, "The day schedule could not be created. Refresh the page to check for an existing schedule, then try again.");
      // The write can finish after the producer leaves. Do not move them back.
      if (!mountedRef.current || window.location.href !== originHref) return;
      router.replace(projectScheduleHref(projectId, dayId, search), { scroll: false });
      router.refresh();
    } catch (error) {
      if (!mountedRef.current || window.location.href !== originHref) return;
      setCreationError({
        dayId,
        message: adminErrorMessage(error, "We could not confirm that the schedule was saved. Check your connection and refresh the page before trying again."),
      });
    } finally {
      if (mountedRef.current) setCreatingForDayId(null);
    }
  }

  return (
    <div className="dashboard-card">
      <div className="dashboard-card-header">
        <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          Schedule
        </h2>
      </div>
      <div className="dashboard-card-body">
        {scheduleDays.length === 0 ? (
          <EmptyState
            title="No shoot days scheduled yet."
            detail="A shoot day is the date, location and hours the crew works. Everything downstream hangs off it: the call sheet pre-fills from a day, shot lists group under one, and travel and bookings are dated against it. Add the days first."
            action={{
              label: "New shoot day",
              href: `/app/production/projects/${projectId}/schedule/new`,
            }}
          />
        ) : (
          <div className="space-y-3">
            {scheduleDays.some((d) => typeof d.plannedDayCost === "number" && d.plannedDayCost > 0) && (
              <p className="text-[10px] text-muted/70 italic">
                <span className="not-italic font-[family-name:var(--font-heading)] uppercase tracking-widest text-muted">
                  {PLANNED_DAY_COST_LABEL}
                </span>{" "}
                shown per row. {PLANNED_DAY_COST_HELP}
              </p>
            )}
            {scheduleDays.map((day) => {
              const schedule = day.shootDaySchedule;
              const isExpanded = expandedDayId === day.id;

              return (
                <div key={day.id} className="border border-card-border/50">
                  <div className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                      <Link
                        href={`/app/production/projects/${projectId}/schedule/${day.id}`}
                        className="whitespace-nowrap text-white text-sm hover:text-steel transition-colors"
                      >
                        {formatDate(day.date)}
                      </Link>
                      {day.locationName && (
                        <span className="text-muted text-xs">{day.locationName}</span>
                      )}
                      <span className="text-muted text-[10px]">
                        {formatTime(day.startTime)}
                        {day.wrapTime && ` – ${formatTime(day.wrapTime)}`}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <span className="whitespace-nowrap text-muted text-[10px] uppercase tracking-widest">
                        {day._count?.crewAssignments ?? 0} crew | {day._count?.equipmentAssignments ?? 0} gear
                      </span>

                      {typeof day.plannedDayCost === "number" && day.plannedDayCost > 0 && (
                        <span
                          className="text-muted text-[11px] tabular-nums"
                          title={PLANNED_DAY_COST_HELP}
                        >
                          ${day.plannedDayCost.toLocaleString()}
                        </span>
                      )}

                      {schedule ? (
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          aria-controls={`day-schedule-${day.id}`}
                          onClick={() => router.push(projectScheduleHref(projectId, isExpanded ? null : day.id, search), { scroll: false })}
                          className="flex shrink-0 items-center gap-1.5 px-2 py-0.5 text-[10px] uppercase tracking-widest rounded-full cursor-pointer"
                          style={{
                            backgroundColor: `${STATUS_COLORS[schedule.status] ?? "#707070"}20`,
                            color: STATUS_COLORS[schedule.status] ?? "#707070",
                          }}
                        >
                          Day Schedule ({schedule._count?.blocks ?? 0} blocks)
                          <span>{isExpanded ? "▲" : "▼"}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleCreateSchedule(day.id, day.date)}
                          disabled={creatingForDayId !== null}
                          className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          {creatingForDayId === day.id ? "Creating..." : "+ Day Schedule"}
                        </button>
                      )}
                    </div>
                  </div>

                  {!schedule && creationError?.dayId === day.id && (
                    <div role="alert" className="border-t border-card-border/50 px-3 py-3 text-sm text-chrome">
                      <p>{creationError.message}</p>
                      <button type="button" onClick={() => router.refresh()} className="mt-2 text-xs text-steel underline underline-offset-4">
                        Refresh schedules
                      </button>
                    </div>
                  )}

                  {schedule && (
                    <div
                      id={`day-schedule-${day.id}`}
                      hidden={!isExpanded}
                      role="region"
                      aria-label={`${formatDate(day.date)} day schedule`}
                      tabIndex={0}
                      className="overflow-x-auto border-t border-card-border/50 p-4 focus-visible:outline focus-visible:outline-1 focus-visible:outline-steel"
                    >
                      {isExpanded && (
                        <ShootDayScheduleEditor
                          scheduleId={schedule.id}
                          projectId={projectId}
                          scheduleDayId={day.id}
                          locations={locations}
                          callSheets={callSheets}
                        />
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
