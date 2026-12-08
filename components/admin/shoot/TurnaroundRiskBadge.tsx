import { runPageInTenantScope } from "@/lib/page-tenant";
import { prisma } from "@/lib/prisma";
import { computeTurnaround } from "@/lib/turnaround";
import { parseCallTimeOnDate } from "@/lib/call-time";

/**
 * Turnaround is the rest between one day's wrap and the next day's call.
 *
 * This used to take an optional `nextCallSheetId`, and its one caller never
 * passed it, so `nextCallAt` was always null: every wrapped DPR read "Next
 * call not set" even with tomorrow's call sheet already published, and the
 * green / tight / violation states that computeTurnaround exists to produce
 * were unreachable. The next call is derivable from the DPR itself, so the
 * badge finds it rather than waiting to be handed it. GLM Admin has the same
 * prop and the same single caller that omits it.
 */
interface Props {
  dprId: string;
}

async function TurnaroundRiskBadgeInner({ dprId }: Props) {
  const dpr = await prisma.dailyProductionReport.findFirst({
    where: { id: dprId },
    select: { wrappedAt: true, shootDate: true, projectId: true },
  });

  if (!dpr) return null;

  const previousWrapAt = dpr.wrappedAt;

  // The soonest call this project has after this shoot day. Ordering by date
  // and taking one keeps this right when a project has several days ahead.
  const nextCallSheet = await prisma.callSheet.findFirst({
    where: { projectId: dpr.projectId, shootDate: { gt: dpr.shootDate } },
    orderBy: { shootDate: "asc" },
    select: { shootDate: true, callTime: true },
  });
  const nextCallAt = nextCallSheet
    ? parseCallTimeOnDate(nextCallSheet.shootDate, nextCallSheet.callTime)
    : null;

  let chipClass = "bg-card-border text-chrome";
  let label = "Pending wrap";
  let cadence = "Awaiting wrap or next call";

  if (previousWrapAt && nextCallAt) {
    const result = computeTurnaround({ previousWrapAt, nextCallAt });
    const hoursLabel = `${result.hours.toFixed(1)} hr gap`;
    if (result.severity === "green") {
      chipClass = "bg-card-border text-steel";
      label = "Turnaround OK";
      cadence = `${hoursLabel} (min ${result.minimumHours} hr)`;
    } else if (result.severity === "yellow") {
      chipClass = "bg-[#8a6228]/12 text-[#8a6228]";
      label = "Tight turnaround";
      cadence = `${hoursLabel}, ${result.shortfallHours.toFixed(1)} hr short`;
    } else {
      chipClass = "bg-red-500/20 text-red-300";
      label = "Turnaround violation";
      cadence = `${hoursLabel}, ${result.shortfallHours.toFixed(1)} hr short of ${result.minimumHours} hr`;
    }
  } else if (!previousWrapAt) {
    cadence = "DPR not wrapped yet";
  } else if (!nextCallSheet) {
    cadence = "No later call sheet on this project";
  } else {
    // The sheet exists and its call time did not parse, which is a different
    // problem from having no next day and is worth saying out loud: the fix is
    // to edit that call sheet, not to publish one. The date names which sheet;
    // echoing the unreadable string itself would put an unformatted stored
    // time on screen, which tests/platform/call-sheet-time-format.ts forbids
    // for good reason.
    const when = nextCallSheet.shootDate.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
    cadence = `Next call sheet (${when}) has no readable call time`;
  }

  return (
    <div className="flex flex-col gap-1">
      <span
        className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded w-fit ${chipClass}`}
      >
        {label}
      </span>
      <p className="text-xs text-muted">{cadence}</p>
    </div>
  );
}


// PE seam: this nested async RSC is rendered by a scoped page but
// AFTER the page body's runPageInTenantScope has unwound (React renders
// nested async server components in a later pass), so it must enter the
// tenant scope itself before its scoped Prisma reads.
export default async function TurnaroundRiskBadge(props: Props) {
  return runPageInTenantScope(() => TurnaroundRiskBadgeInner(props));
}
