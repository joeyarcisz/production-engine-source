"use client";

import { useState } from "react";
import Link from "next/link";
import DialogShell from "@/components/admin/DialogShell";
import { SourceRow, sheetActionClasses, sheetPrimaryClasses } from "@/components/admin/AddSheetParts";
import { EmptyState } from "@/components/app/EmptyState";
import type { ProjectDetail } from "@/lib/production-types";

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

export interface ShotListsTabProps {
  projectId: string;
  shotLists: ProjectDetail["shotLists"];
  scheduleDays: ProjectDetail["scheduleDays"];
}

export default function ShotListsTab({ projectId, shotLists, scheduleDays }: ShotListsTabProps) {
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  // Build a lookup map: scheduleDayId → ScheduleDaySummary
  const dayMap = new Map(scheduleDays.map((d) => [d.id, d]));

  // Group shot lists by scheduleDayId; null key = unscheduled
  const groups = new Map<string | null, typeof shotLists>();
  for (const sl of shotLists) {
    const key = sl.scheduleDayId ?? null;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(sl);
  }

  // Ordered list of schedule day ids that have shot lists, sorted by day date
  const scheduledDayIds = [...groups.keys()]
    .filter((k): k is string => k !== null)
    .sort((a, b) => {
      const dateA = dayMap.get(a)?.date ?? "";
      const dateB = dayMap.get(b)?.date ?? "";
      return dateA.localeCompare(dateB);
    });

  const unscheduled = groups.get(null) ?? [];

  function renderShotListRow(sl: ProjectDetail["shotLists"][number]) {
    return (
      <Link
        key={sl.id}
        href={`/app/production/projects/${projectId}/shotlists/${sl.id}`}
        className="flex items-center justify-between p-3 border border-card-border/50 hover:border-card-border transition-colors"
      >
        <div>
          <span className="text-white text-sm">{sl.title}</span>
          {sl.sceneNumber && (
            <span className="text-muted text-xs ml-3">
              Scene {sl.sceneNumber}
            </span>
          )}
        </div>
        <span className="text-muted text-[10px] uppercase tracking-widest shrink-0 ml-3">
          {sl._count?.shots ?? 0} shots
        </span>
      </Link>
    );
  }

  return (
    <div className="dashboard-card">
      <div className="dashboard-card-header">
        <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          Shot Lists
        </h2>
        <button type="button" hidden data-project-add-door onClick={() => setAddSheetOpen(true)} />
      </div>
      {/* One door for both ways a shot list starts: by hand, or generated
          from the script on the Script page, which was not linked from here. */}
      <DialogShell
        open={addSheetOpen}
        onClose={() => setAddSheetOpen(false)}
        title="New shot list"
        description="Pick how this shot list starts."
      >
        <ul className="divide-y divide-card-border">
          <SourceRow
            name="Blank shot list"
            detail="Name it, attach a shoot day, then add shots one by one."
            action={
              <Link href={`/app/production/projects/${projectId}/shotlists/new`} className={sheetPrimaryClasses}>
                Open
              </Link>
            }
          />
          <SourceRow
            name="From the script"
            detail="Open the script and use Generate shot list to draft shots from its scenes."
            action={
              <Link href={`/app/production/projects/${projectId}/script`} className={sheetActionClasses}>
                Open script
              </Link>
            }
          />
        </ul>
      </DialogShell>
      <div className="dashboard-card-body">
        {shotLists.length === 0 ? (
          <EmptyState
            title="No shot lists yet."
            detail="A shot list is the shots for one scene or one day, each with its own description, framing and gear notes. Attach it to a schedule day and the shots group under that day here, and the Creative tab counts them against the storyboard."
            action={{
              label: "New shot list",
              href: `/app/production/projects/${projectId}/shotlists/new`,
            }}
          />
        ) : (
          <div className="space-y-6">
            {scheduledDayIds.map((dayId) => {
              const day = dayMap.get(dayId);
              const dayShotLists = groups.get(dayId) ?? [];
              return (
                <div key={dayId}>
                  <p className="text-xs uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-2">
                    {formatDate(day?.date ?? null)}
                    {day?.locationName ? `: ${day.locationName}` : ""}
                  </p>
                  <div className="space-y-2">
                    {dayShotLists.map(renderShotListRow)}
                  </div>
                </div>
              );
            })}

            {unscheduled.length > 0 && (
              <div>
                <p className="text-xs uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-2">
                  Unscheduled
                </p>
                <div className="space-y-2">
                  {unscheduled.map(renderShotListRow)}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
