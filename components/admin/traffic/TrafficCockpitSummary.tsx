import { prisma } from "@/lib/prisma";

interface Props {
  projectId: string;
}

function startOfWeek(now: Date): Date {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

async function TrafficCockpitSummaryBody({ projectId }: Props) {
  const now = new Date();
  const thirtyDaysOut = new Date(now.getTime() + 30 * 86_400_000);
  const weekStart = startOfWeek(now);
  const weekEnd = new Date(weekStart.getTime() + 7 * 86_400_000);

  const [
    versionsInReview,
    versionsAwaitingDelivery,
    rightsExpiringSoon,
    deliveriesThisWeek,
  ] = await Promise.all([
    prisma.versionVariant.count({
      where: { projectId, status: "review" },
    }),
    prisma.versionVariant.count({
      where: { projectId, status: "releasesafe" },
    }),
    prisma.rightsWindow.count({
      where: {
        projectId,
        endsAt: { gte: now, lte: thirtyDaysOut },
      },
    }),
    prisma.deliveryReceipt.count({
      where: {
        deliveredAt: { gte: weekStart, lt: weekEnd },
        trafficPackage: {
          versionVariant: { projectId },
        },
      },
    }),
  ]);

  const items = [
    { key: "review", label: "in review", count: versionsInReview, urgent: false },
    { key: "awaiting", label: "awaiting delivery", count: versionsAwaitingDelivery, urgent: false },
    { key: "rights", label: "rights expiring within 30d", count: rightsExpiringSoon, urgent: rightsExpiringSoon > 0 },
    { key: "delivered", label: "delivered this week", count: deliveriesThisWeek, urgent: false },
  ].filter((i) => i.count > 0);

  if (items.length === 0) return null;

  return (
    <div className="mb-6 flex flex-wrap items-baseline gap-x-5 gap-y-2">
      {items.map((i) => (
        <span
          key={i.key}
          className="text-[10px] uppercase tracking-widest"
        >
          <span
            className={`mr-1.5 font-[family-name:var(--font-heading)] text-sm ${
              i.urgent ? "text-red-300" : "text-steel"
            }`}
          >
            {i.count}
          </span>
          <span className="text-muted">{i.label}</span>
        </span>
      ))}
    </div>
  );
}

export default async function TrafficCockpitSummary(props: Props) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  return runPageInTenantScope(() => TrafficCockpitSummaryBody(props));
}
