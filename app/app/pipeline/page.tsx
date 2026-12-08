import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getPageTenant } from "@/lib/app-auth";
import { withTenant } from "@/lib/tenant-context";
import { fromPeOpportunityStage } from "@/lib/people/opportunity-stage";
import {
  ACTIVE_OPPORTUNITY_STAGES,
  CLOSED_OPPORTUNITY_STAGES,
  type ClosedStageTotal,
} from "@/lib/opportunity-stage-groups";
import KanbanBoard from "@/components/admin/KanbanBoard";
import type { CRMActivity, CRMContact, CRMOpportunity } from "@/lib/crm-types";

export const metadata = { title: "Bids · Production Engine" };

/**
 * How many won/lost/deferred opportunities the board loads by default.
 *
 * Active work is bounded by how much a producer can carry, so it loads whole.
 * Closed work only grows: every job a workspace ever won or lost stays in the
 * table forever, and each row here drags a contact, six activities, four
 * estimates and four briefs across the wire with it. The board renders those
 * rows as three collapsed summary lines, so a workspace two years in was
 * paying for hundreds of records to draw a number and a dollar range.
 *
 * The numbers come from a groupBy over the whole table instead, so bounding
 * the rows costs no accuracy. `?closed=all` loads every one for the producer
 * who wants to read back through the history.
 */
const CLOSED_WINDOW = 25;

const OPPORTUNITY_INCLUDE = {
  contact: true,
  activities: { orderBy: { createdAt: "desc" }, take: 6 },
  estimates: {
    orderBy: { updatedAt: "desc" },
    take: 4,
    select: {
      id: true,
      title: true,
      status: true,
      totalCents: true,
      clientRespondedAt: true,
      responseAcknowledged: true,
      createdAt: true,
      updatedAt: true,
    },
  },
  briefs: {
    orderBy: { updatedAt: "desc" },
    take: 4,
    select: {
      id: true,
      title: true,
      status: true,
      intakeStage: true,
      projectType: true,
      projectTypeHint: true,
      summary: true,
      createdAt: true,
      updatedAt: true,
    },
  },
} as const;

type LoadedOpportunity = Awaited<
  ReturnType<
    typeof prisma.opportunity.findMany<{ include: typeof OPPORTUNITY_INCLUDE }>
  >
>[number];

function serialize(opportunity: LoadedOpportunity): CRMOpportunity {
  return {
    id: opportunity.id,
    title: opportunity.title,
    company: opportunity.company,
    stage: fromPeOpportunityStage(opportunity.stage),
    estimatedValueLow:
      opportunity.valueLowCents == null ? null : opportunity.valueLowCents / 100,
    estimatedValueHigh:
      opportunity.valueHighCents == null
        ? null
        : opportunity.valueHighCents / 100,
    lastTouch: opportunity.lastTouch?.toISOString() ?? null,
    nextAction: opportunity.nextAction,
    owner: opportunity.owner,
    priority: opportunity.priority,
    notes: opportunity.notes,
    contactId: opportunity.contactId,
    contact: opportunity.contact
      ? ({
          ...opportunity.contact,
          lastContact: opportunity.contact.lastContact?.toISOString() ?? null,
          createdAt: opportunity.contact.createdAt.toISOString(),
          updatedAt: opportunity.contact.updatedAt.toISOString(),
          deletedAt: opportunity.contact.deletedAt?.toISOString() ?? null,
        } as CRMContact)
      : null,
    activities: opportunity.activities.map((activity) => ({
      ...activity,
      metadata: activity.metadata as Record<string, unknown> | null,
      createdAt: activity.createdAt.toISOString(),
    })) as CRMActivity[],
    estimates: opportunity.estimates.map(({ totalCents, ...estimate }) => ({
      ...estimate,
      status: estimate.status,
      total: totalCents / 100,
      clientRespondedAt: estimate.clientRespondedAt?.toISOString() ?? null,
      createdAt: estimate.createdAt.toISOString(),
      updatedAt: estimate.updatedAt.toISOString(),
    })),
    briefs: opportunity.briefs.map((brief) => ({
      ...brief,
      status: brief.status,
      intakeStage: brief.intakeStage ?? null,
      projectType: brief.projectType ?? null,
      projectTypeHint: brief.projectTypeHint ?? null,
      createdAt: brief.createdAt.toISOString(),
      updatedAt: brief.updatedAt.toISOString(),
    })),
    createdAt: opportunity.createdAt.toISOString(),
    updatedAt: opportunity.updatedAt.toISOString(),
    deletedAt: opportunity.deletedAt?.toISOString() ?? null,
  };
}

export default async function PipelinePage({
  searchParams,
}: {
  searchParams: Promise<{ closed?: string }>;
}) {
  const page = await getPageTenant();
  if (!page) redirect("/sign-in");
  const showingAllClosed = (await searchParams).closed === "all";
  return withTenant(page.ctx, async () => {
    const [active, closed, closedGroups] = await Promise.all([
      prisma.opportunity.findMany({
        where: { deletedAt: null, stage: { in: ACTIVE_OPPORTUNITY_STAGES } },
        include: OPPORTUNITY_INCLUDE,
        orderBy: { updatedAt: "desc" },
      }),
      prisma.opportunity.findMany({
        where: { deletedAt: null, stage: { in: CLOSED_OPPORTUNITY_STAGES } },
        include: OPPORTUNITY_INCLUDE,
        orderBy: { updatedAt: "desc" },
        ...(showingAllClosed ? {} : { take: CLOSED_WINDOW }),
      }),
      // The counts and dollars the collapsed rows show, over the whole table
      // rather than over whatever happened to load.
      prisma.opportunity.groupBy({
        by: ["stage"],
        where: { deletedAt: null, stage: { in: CLOSED_OPPORTUNITY_STAGES } },
        _count: { _all: true },
        _sum: { valueLowCents: true, valueHighCents: true },
      }),
    ]);

    const serialized: CRMOpportunity[] = [...active, ...closed].map(serialize);
    const closedTotals: ClosedStageTotal[] = closedGroups.map((group) => ({
      stage: fromPeOpportunityStage(group.stage),
      count: group._count._all,
      estimatedValueLow: (group._sum.valueLowCents ?? 0) / 100,
      estimatedValueHigh: (group._sum.valueHighCents ?? 0) / 100,
    }));

    return (
      <div className="admin-paper p-4 sm:p-6 space-y-5">
        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
            Pipeline
          </h1>
        </div>
        <KanbanBoard
          opportunities={serialized}
          closedTotals={closedTotals}
          showingAllClosed={showingAllClosed}
        />
      </div>
    );
  });
}
