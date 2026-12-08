import { notFound } from "next/navigation";
import { loadPersonDetail } from "@/lib/people/detail-loader";
import LockedEngagementsSection from "../sections/LockedEngagementsSection";
import BookingStateStripSection from "../sections/BookingStateStripSection";
import FinancialRollupSection from "../sections/FinancialRollupSection";
import BookOnProjectStrip from "../sections/BookOnProjectStrip";

export const metadata = { title: "Contact jobs · Production Engine" };

/**
 * Engagements tab. Booking-side surfaces lifted out of the Overview body
 * so producers can land here directly when they only want to see the
 * locked-engagement picture (no header chrome, no activity log noise).
 *
 * Drill-down to a single engagement lives at /engagements/[engagementId].
 */
async function PersonEngagementsTabPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const data = await loadPersonDetail(id);
  if (!data) notFound();

  const bookable =
    data.projections.crewMembers > 0 ||
    data.projections.castMembers > 0 ||
    data.projections.talent > 0;

  return (
    <>
      {bookable ? (
        <BookOnProjectStrip
          projection={data.projections.crewMembers > 0 ? "crew" : "cast"}
        />
      ) : null}
      <LockedEngagementsSection personId={id} engagements={data.lockedEngagements} />
      <BookingStateStripSection
        activeBooking={data.activeBooking}
        doubleBookSignals={data.doubleBookSignals}
      />
      <FinancialRollupSection rollup={data.financialRollup} />
    </>
  );
}


/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function PersonEngagementsTabPageScoped(
  props: Parameters<typeof PersonEngagementsTabPage>[0]
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => PersonEngagementsTabPage(props));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
