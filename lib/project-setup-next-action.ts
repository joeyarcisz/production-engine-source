import type { ProjectShootDay } from "./call-sheet-days";

type ProjectBriefFields = {
  description?: string | null;
  deliverableNotes?: string | null;
  notes?: string | null;
};

export type ProjectSetupNextAction = {
  label: string;
  reason: string;
  href: string;
  title?: string;
  detail?: string;
  secondary?: { label: string; href: string };
};

type ShootDayContext = {
  /** Resolved by getProjectShootDays in the page's tenant scope. Null means a failed read. */
  shootDays: readonly Pick<ProjectShootDay, "key" | "dayNumber" | "dateKey" | "scheduleDayId" | "callSheetId" | "callSheetStatus" | "locationName">[] | null;
  /** The current calendar day in that same workspace timezone. */
  today: string;
};

function isCalendarDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function shootDayNextAction(base: string, context: ShootDayContext): ProjectSetupNextAction {
  const allDays = { label: "All shoot days", href: `${base}?tab=schedule` };
  const days = context.shootDays;
  if (!days?.length || !isCalendarDay(context.today) || days.some((day) => !isCalendarDay(day.dateKey) || (!day.callSheetId && !day.scheduleDayId))) {
    return {
      label: "Open schedule",
      href: allDays.href,
      reason: "Shoot-day details are unavailable. Open the schedule to continue planning.",
    };
  }
  const ordered = [...days].sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.dayNumber - b.dayNumber || a.key.localeCompare(b.key));
  const next = ordered.find((day) => day.dateKey >= context.today);
  const day = next ?? ordered[ordered.length - 1]!;
  const past = !next;
  // dateKey already represents the workspace calendar. Format that date as-is.
  const dateLabel = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${day.dateKey}T00:00:00Z`));
  const title = `${past ? "Latest shoot day" : day.dateKey === context.today ? "Today's shoot" : "Next shoot day"} · ${dateLabel}`;
  const detail = [`Day ${day.dayNumber} of ${days.length}`, day.locationName?.trim()].filter(Boolean).join(" · ");

  if (day.callSheetId) {
    const draft = day.callSheetStatus === "draft";
    const status = day.callSheetStatus === "sent" ? "Sent" : day.callSheetStatus === "confirmed" ? "Confirmed" : draft ? "Draft" : null;
    const reason = past
      ? `${status ? `Call sheet status: ${status}. ` : ""}This shoot date is in the past. Review its saved call sheet or open all shoot days to plan what comes next.`
      : draft
        ? "Your call sheet is a draft. Review crew, call times and locations."
        : status
          ? `Call sheet status: ${status}. Open it to review the saved details.`
          : "A call sheet is saved for this day. Open it to review the details.";
    return {
      title, detail, label: !past && draft ? "Continue call sheet" : "Review call sheet",
      reason, href: `${base}/callsheets/${day.callSheetId}`, secondary: allDays,
    };
  }
  return {
    title, detail, label: past ? "Review shoot day" : "Plan shoot day",
    reason: past
      ? "This shoot date is in the past. Review its saved plan or open all shoot days to plan what comes next."
      : "Set crew, equipment and call times for this day, then prepare its call sheet.",
    href: `${base}/schedule/${day.scheduleDayId}`, secondary: allDays,
  };
}

type ProjectSetupInput = ProjectBriefFields & {
  id: string;
  phase?: string | null;
  scheduleDays: readonly unknown[];
};

export function projectBriefStatus(
  project: ProjectBriefFields,
  hasSnapshot = false,
): "Brief locked" | "Brief saved" | null {
  if (hasSnapshot) return "Brief locked";
  return [project.description, project.deliverableNotes, project.notes].some(
    (value) => Boolean(value?.trim()),
  ) ? "Brief saved" : null;
}

/** Optional orientation based on saved records, never an approval or readiness claim. */
export function projectSetupNextAction(project: ProjectSetupInput, hasSnapshot = false, context?: ShootDayContext): ProjectSetupNextAction | null {
  if (project.phase != null && !["brief", "scope_bid", "awarded", "pre_pro"].includes(project.phase)) {
    return null;
  }
  const base = `/app/production/projects/${project.id}`;
  if (!projectBriefStatus(project, hasSnapshot)) {
    return {
      label: "Add project brief",
      reason: "Record what you are making, the deliverables and the details the team needs. You can plan in any order.",
      href: `${base}/scope`,
    };
  }
  if (context) return shootDayNextAction(base, context);
  if (project.scheduleDays.length === 0) {
    return {
      label: "Plan first shoot day",
      reason: "Your brief is saved. Add a shoot date to start building the day's schedule.",
      href: `${base}/schedule/new`,
    };
  }
  return {
    label: "Open schedule",
    reason: "Your project has a shoot day. Continue planning the schedule, crew and equipment.",
    href: `${base}?tab=schedule`,
  };
}
