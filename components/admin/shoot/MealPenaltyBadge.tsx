import { runPageInTenantScope } from "@/lib/page-tenant";
import { prisma } from "@/lib/prisma";
import { computeMealPenalty } from "@/lib/meal-penalty";
import { parseCallTimeOnDate } from "@/lib/call-time";

interface Props {
  dprId: string;
}

async function MealPenaltyBadgeInner({ dprId }: Props) {
  const dpr = await prisma.dailyProductionReport.findFirst({
    where: { id: dprId },
    include: {
      callSheet: { select: { callTime: true } },
      mealEvents: { orderBy: { calledAt: "asc" } },
    },
  });

  if (!dpr) return null;

  const callAt = dpr.callSheet
    ? parseCallTimeOnDate(dpr.shootDate, dpr.callSheet.callTime)
    : null;

  let chipClass = "bg-card-border text-steel";
  let cadence = "On time, no penalty";
  let totalUnits = 0;

  if (!callAt) {
    cadence = "Call time not set";
  } else if (dpr.mealEvents.length === 0) {
    cadence = "No meals logged";
  } else {
    const firstMealCalledAt = dpr.mealEvents[0]?.calledAt ?? null;
    const secondMealCalledAt = dpr.mealEvents[1]?.calledAt ?? null;
    const result = computeMealPenalty({
      callAt,
      firstMealCalledAt,
      secondMealCalledAt,
    });
    totalUnits = result.totalUnits;
    if (totalUnits === 0) {
      cadence = "On time, no penalty";
    } else {
      cadence = `${totalUnits} penalty unit${totalUnits === 1 ? "" : "s"} @ 30min each`;
    }
    if (result.severity === "yellow") chipClass = "bg-[#8a6228]/12 text-[#8a6228]";
    if (result.severity === "red") chipClass = "bg-red-500/20 text-red-300";
  }

  const label =
    totalUnits === 0
      ? "No penalty"
      : `${totalUnits} unit${totalUnits === 1 ? "" : "s"}`;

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
export default async function MealPenaltyBadge(props: Props) {
  return runPageInTenantScope(() => MealPenaltyBadgeInner(props));
}
