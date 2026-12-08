import EngagementDetailSection from "../../sections/EngagementDetailSection";

export const metadata = { title: "Job · Production Engine" };

/**
 * Engagement detail page (mockup 3). Drills into a single Booking for
 * one of this Person's crewMember projections. The shared layout at
 * /app/people/[id]/layout.tsx still renders the Person header + tab
 * strip on top; this page renders only the engagement body.
 */
export default async function PersonEngagementDetailPage({
  params,
}: {
  params: Promise<{ id: string; engagementId: string }>;
}) {
  const { id, engagementId } = await params;
  return <EngagementDetailSection personId={id} engagementId={engagementId} />;
}
