import { notFound } from "next/navigation";
import { loadPersonDetail } from "@/lib/people/detail-loader";
import { getActiveRateCards } from "@/lib/people/rate-card";
import StandingRateSection, {
  type ActiveRateCardView,
} from "./sections/StandingRateSection";
import LockedEngagementsSection from "./sections/LockedEngagementsSection";
import BookingStateStripSection from "./sections/BookingStateStripSection";
import FinancialRollupSection from "./sections/FinancialRollupSection";
import ClientSpendSection from "./sections/ClientSpendSection";
import ClientRelationshipSection from "./sections/ClientRelationshipSection";
import ClientCommunicationSection from "./sections/ClientCommunicationSection";
import ProjectHistorySection from "./sections/ProjectHistorySection";
import ActivitySection from "./sections/ActivitySection";
import PocketSection from "./sections/PocketSection";
import FollowUpSection from "./sections/FollowUpSection";
import DripStatusInline from "./sections/DripStatusInline";
import { prisma } from "@/lib/prisma";
import { getTenantTimeZone } from "@/lib/tenant-timezone";

export const metadata = { title: "Contact · Production Engine" };

/**
 * Person detail OVERVIEW (the index tab under /app/people/[id]).
 *
 * The shared `layout.tsx` renders the header + tab strip and handles the
 * merged / archived edge cases. This file only renders the Overview tab
 * body: role-projection-aware sections that already match the mockup
 * vocabulary (Standing rate, Locked engagements, Booking state strip,
 * Financial rollup, Client spend, Project history, Activity).
 *
 * loadPersonDetail is wrapped in React.cache() so it dedupes to one query
 * even though the layout already called it.
 */
async function PersonDetailOverviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const data = await loadPersonDetail(id);
  if (!data) notFound();

  const hasWorkerProjections =
    data.projections.crewMembers > 0 ||
    data.projections.castMembers > 0 ||
    data.projections.talent > 0 ||
    data.projections.vendorContacts > 0;
  const hasClientProjection = data.projections.contacts > 0;

  // Pocket (personal context: family, interests, prefs, hook) is a
  // relationship-lane affordance. It belongs on Clients and Vendor reps,
  // not on a Key Grip's booking-flavored card. Hide entirely when the
  // person is purely crew/cast/talent, but keep showing it if any
  // Pocket field already carries data so existing entries are not
  // stranded.
  const pureCrewOrTalent =
    (data.projections.crewMembers > 0 ||
      data.projections.castMembers > 0 ||
      data.projections.talent > 0) &&
    data.projections.contacts === 0 &&
    data.projections.vendorContacts === 0;
  const hasPocketData =
    !!data.person.pocketFamily ||
    !!data.person.pocketInterests ||
    !!data.person.pocketPrefs ||
    !!data.person.pocketHook;
  const showPocket = !pureCrewOrTalent || hasPocketData;

  // Legacy rate hints sourced from role-projection columns (CrewMember.dayRate,
  // Talent rate floors). Used as fallback display by StandingRateSection when
  // a Person has no PersonRateCard yet.
  const crewHints = await prisma.crewMember.findMany({
    where: { personId: id, deletedAt: null },
    select: {
      role: true,
      dayRateCents: true,
      kitFeeCents: true,
      dayRateLowCents: true,
      dayRateHighCents: true,
    },
  });
  const talentHints = await prisma.talent.findMany({
    where: { personId: id, deletedAt: null },
    select: {
      name: true,
      commercialSessionFloorCents: true,
      theatricalDayFloorCents: true,
      rateNote: true,
    },
  });

  const activeCards = await getActiveRateCards(id);
  const cardViews: ActiveRateCardView[] = activeCards.map((c) => ({
    id: c.id,
    serviceLabel: c.serviceLabel ?? "Day rate",
    dayRateCents: c.dayRateCents,
    halfDayRateCents: c.halfDayRateCents,
    kitFeeCents: c.kitFeeCents,
    otMultiplier: c.otMultiplier,
    unit: c.unit,
    notes: c.notes,
    effectiveDate: c.effectiveDate ? c.effectiveDate.toISOString() : null,
    createdByUserName: c.createdByUserName,
    updatedAt: c.updatedAt.toISOString(),
  }));

  // Suggestions for the "Service" input on a new rate card. Pulled from
  // the Person's crew roles so a producer typing a rate for an existing
  // role gets autocomplete; free-text still allowed.
  const serviceSuggestions = Array.from(
    new Set(
      crewHints
        .map((h) => h.role)
        .filter((r): r is string => !!r && r.trim().length > 0),
    ),
  );

  return (
    <>
      {/* RM Phase 1: per-contact follow-ups + pocket personal context.
          Both are default-collapsed strips when empty (Rule 1) and live
          inside the contact card; no list-page or board surfaces. */}
      <FollowUpSection
        personId={id}
        initial={data.followUps}
        timeZone={await getTenantTimeZone()}
      />
      <DripStatusInline personId={id} />
      {showPocket ? (
        <PocketSection
          personId={id}
          initial={{
            pocketFamily: data.person.pocketFamily,
            pocketInterests: data.person.pocketInterests,
            pocketPrefs: data.person.pocketPrefs,
            pocketHook: data.person.pocketHook,
          }}
        />
      ) : null}

      {hasWorkerProjections ? (
        <>
          <StandingRateSection
            personId={id}
            cards={cardViews}
            serviceSuggestions={serviceSuggestions}
            crewHints={crewHints}
            talentHints={talentHints}
          />
          <LockedEngagementsSection personId={id} engagements={data.lockedEngagements} />
          <BookingStateStripSection
            activeBooking={data.activeBooking}
            doubleBookSignals={data.doubleBookSignals}
          />
          <FinancialRollupSection rollup={data.financialRollup} />
        </>
      ) : null}

      {hasClientProjection ? (
        <>
          {data.clientRelationship ? (
            <>
              <ClientRelationshipSection relationship={data.clientRelationship} />
              <ClientCommunicationSection
                opportunities={data.clientRelationship.opportunities}
              />
            </>
          ) : null}
          <ClientSpendSection spend={data.clientSpend} />
          <ProjectHistorySection history={data.projectHistory} />
        </>
      ) : null}

      <ActivitySection activities={data.activities} personId={id} />
    </>
  );
}


/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function PersonDetailOverviewPageScoped(
  props: Parameters<typeof PersonDetailOverviewPage>[0]
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => PersonDetailOverviewPage(props));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
