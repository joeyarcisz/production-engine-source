import { notFound } from "next/navigation";
import { loadPersonDetail } from "@/lib/people/detail-loader";
import { prisma } from "@/lib/prisma";
import StandingVsLockedSection from "../sections/StandingVsLockedSection";

export const metadata = { title: "Contact rate cards · Production Engine" };

/**
 * Rate Cards tab. Per-service Standing stack on the left, Locked
 * snapshots on the right. The section component does its own Prisma
 * reads against PersonRateCard + Booking so it can resolve each
 * per-service supersedes chain without re-fetching the unified detail
 * payload.
 *
 * This page derives the service-label suggestions for the "Add service
 * rate" affordance from the Person's known CrewMember roles; the input
 * itself stays free-text so a producer can capture an off-roster rate.
 */
async function PersonRateCardsTabPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const data = await loadPersonDetail(id);
  if (!data) notFound();

  const crewRoles = await prisma.crewMember.findMany({
    where: { personId: id, deletedAt: null },
    select: { role: true },
  });
  const serviceSuggestions = Array.from(
    new Set(
      crewRoles
        .map((r) => r.role)
        .filter((r): r is string => !!r && r.trim().length > 0),
    ),
  );

  return (
    <StandingVsLockedSection
      personId={id}
      serviceSuggestions={serviceSuggestions}
    />
  );
}


/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function PersonRateCardsTabPageScoped(
  props: Parameters<typeof PersonRateCardsTabPage>[0]
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => PersonRateCardsTabPage(props));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
