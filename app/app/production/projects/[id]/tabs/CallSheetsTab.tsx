"use client";

import { useState } from "react";
import Link from "next/link";
import DialogShell from "@/components/admin/DialogShell";
import { SourceRow, sheetActionClasses, sheetPrimaryClasses } from "@/components/admin/AddSheetParts";
import { EmptyState } from "@/components/app/EmptyState";
import {
  PROJECT_STATUSES,
  CALL_SHEET_STATUSES,
} from "@/lib/production-types";
import type { ProjectDetail, ScheduleDaySummary } from "@/lib/production-types";
import { formatTime } from "@/lib/printable-helpers";

function StatusBadge({ status, type }: { status: string; type: "project" | "callsheet" }) {
  const configs = type === "project" ? PROJECT_STATUSES : CALL_SHEET_STATUSES;
  const config = configs.find((s) => s.value === status);
  const color = config?.color ?? "#707070";
  const label = config?.label ?? status;

  return (
    <span
      className="inline-flex items-center px-2.5 py-0.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] rounded-full"
      style={{ backgroundColor: `${color}20`, color }}
    >
      {label}
    </span>
  );
}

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

export interface CallSheetsTabProps {
  projectId: string;
  callSheets: ProjectDetail["callSheets"];
  scheduleDays?: ScheduleDaySummary[];
}

export default function CallSheetsTab({ projectId, callSheets, scheduleDays = [] }: CallSheetsTabProps) {
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [dayId, setDayId] = useState("");
  const base = `/app/production/projects/${projectId}`;
  const fromDayHref = `${base}/callsheets/new?scheduleDayId=${encodeURIComponent(dayId || scheduleDays[0]?.id || "")}`;

  return (
    <div className="dashboard-card">
      <div className="dashboard-card-header">
        <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          Call Sheets
        </h2>
        <button type="button" hidden data-project-add-door onClick={() => setAddSheetOpen(true)} />
      </div>
      {/* One door for every way a call sheet starts: from a shoot day (date,
          location and times carry over), blank, or for talent. Talent sheets
          used to be reachable only from the Cast tab. Each row opens the same
          form it always did. */}
      <DialogShell
        open={addSheetOpen}
        onClose={() => setAddSheetOpen(false)}
        title="New call sheet"
        description="Pick how this call sheet starts."
      >
        <ul className="divide-y divide-card-border">
          {scheduleDays.length > 0 ? (
            <SourceRow
              name="From a shoot day"
              detail={
                <>
                  Date, location and times carry over.
                  <select
                    aria-label="Shoot day"
                    value={dayId || scheduleDays[0].id}
                    onChange={(e) => setDayId(e.target.value)}
                    className="mt-2 block w-full max-w-xs border border-card-border bg-transparent px-2 py-1.5 text-[13px] text-white"
                  >
                    {scheduleDays.map((d) => (
                      <option key={d.id} value={d.id}>
                        {formatDate(d.date)}
                        {d.label ? ` | ${d.label}` : d.locationName ? ` | ${d.locationName}` : ""}
                      </option>
                    ))}
                  </select>
                </>
              }
              action={
                <Link href={fromDayHref} className={sheetPrimaryClasses}>
                  Open
                </Link>
              }
            />
          ) : null}
          <SourceRow
            name="Blank call sheet"
            detail="Start empty and fill in the day yourself."
            action={
              <Link
                href={`${base}/callsheets/new`}
                className={scheduleDays.length > 0 ? sheetActionClasses : sheetPrimaryClasses}
              >
                Open
              </Link>
            }
          />
          <SourceRow
            name="Talent call sheet"
            detail="Call times for cast and talent, kept apart from the crew sheet."
            action={
              <Link href={`${base}/talent-callsheets/new`} className={sheetActionClasses}>
                Open
              </Link>
            }
          />
        </ul>
      </DialogShell>
      <div className="dashboard-card-body">
        {callSheets.length === 0 ? (
          <EmptyState
            title="No call sheets yet."
            detail="One call sheet per shoot day: call time, wrap, location, weather, and every crew and talent call for that day. Start it from a schedule day and the date, location and times carry over, or open a blank one here."
            action={{
              label: "New call sheet",
              href: `/app/production/projects/${projectId}/callsheets/new`,
            }}
            secondary={{
              label: "Schedule",
              href: `/app/production/projects/${projectId}?tab=schedule`,
            }}
          />
        ) : (
          <div className="space-y-2">
            {callSheets.map((cs) => (
              <Link
                key={cs.id}
                href={`/app/production/projects/${projectId}/callsheets/${cs.id}`}
                className="flex items-center justify-between p-3 border border-card-border/50 hover:border-card-border transition-colors"
              >
                <div>
                  <span className="text-white text-sm">
                    {formatDate(cs.shootDate)}
                  </span>
                  {cs.locationName && (
                    <span className="text-muted text-xs ml-3">{cs.locationName}</span>
                  )}
                  <p className="text-muted text-[10px] mt-0.5">
                    Call: {formatTime(cs.callTime)}
                    {cs.wrapTime && ` | Wrap: ${formatTime(cs.wrapTime)}`}
                    {" | "}
                    {cs._count?.crewCalls ?? 0} crew
                  </p>
                </div>
                <StatusBadge status={cs.status} type="callsheet" />
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
