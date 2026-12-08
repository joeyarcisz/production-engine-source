import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getPageTenant } from "@/lib/app-auth";
import { withTenant } from "@/lib/tenant-context";
import { fromPeOpportunityStage } from "@/lib/people/opportunity-stage";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import OpportunityForm from "@/components/admin/OpportunityForm";
import SoftDeleteBanner from "@/components/admin/SoftDeleteBanner";
import OpportunityWorkspace from "@/components/admin/OpportunityWorkspace";
import type { PanelStrategy } from "@/components/admin/OpportunityIntelligencePanel";
import { latestOpportunityStrategy } from "@/lib/opportunity-ai";
import type { ThreadMessage } from "@/components/admin/OpportunityMessageThread";
import {
  getOpportunityIntelligence,
  type OpportunityIntelligenceInput,
} from "@/lib/opportunity-intelligence";
import type { CRMContact, CRMOpportunity } from "@/lib/crm-types";

export const metadata = { title: "Deal · Production Engine" };

export default async function EditOpportunityPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const page = await getPageTenant();
  if (!page) redirect("/sign-in");
  const { id } = await params;
  return withTenant(page.ctx, async () => {
    const [opportunity, contacts] = await Promise.all([
      prisma.opportunity.findFirst({
        where: { id },
        include: {
          contact: true,
          activities: { orderBy: { createdAt: "desc" }, take: 30 },
          estimates: { orderBy: { updatedAt: "desc" }, take: 5 },
          briefs: { orderBy: { updatedAt: "desc" }, take: 5 },
          messages: { orderBy: { createdAt: "asc" }, take: 100 },
        },
      }),
      prisma.contact.findMany({
        where: { deletedAt: null },
        select: { id: true, name: true, company: true },
        orderBy: { name: "asc" },
      }),
    ]);
    if (!opportunity) notFound();
    const stage = fromPeOpportunityStage(opportunity.stage);
    const contact = opportunity.contact
      ? ({
          ...opportunity.contact,
          lastContact: opportunity.contact.lastContact?.toISOString() ?? null,
          createdAt: opportunity.contact.createdAt.toISOString(),
          updatedAt: opportunity.contact.updatedAt.toISOString(),
          deletedAt: opportunity.contact.deletedAt?.toISOString() ?? null,
        } as CRMContact)
      : null;
    const serialized: CRMOpportunity = {
      id: opportunity.id,
      title: opportunity.title,
      company: opportunity.company,
      stage,
      estimatedValueLow:
        opportunity.valueLowCents == null
          ? null
          : opportunity.valueLowCents / 100,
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
      contact,
      createdAt: opportunity.createdAt.toISOString(),
      updatedAt: opportunity.updatedAt.toISOString(),
      deletedAt: opportunity.deletedAt?.toISOString() ?? null,
    };
    const intelligenceInput: OpportunityIntelligenceInput = {
      ...serialized,
      activities: opportunity.activities.map((activity) => ({
        type: activity.type,
        description: activity.description,
        createdAt: activity.createdAt.toISOString(),
      })),
      estimates: opportunity.estimates.map((estimate) => ({
        status: estimate.status,
        total: estimate.totalCents / 100,
        updatedAt: estimate.updatedAt.toISOString(),
        clientRespondedAt: estimate.clientRespondedAt?.toISOString() ?? null,
      })),
      briefs: opportunity.briefs.map((brief) => ({
        status: brief.status,
        intakeStage: brief.intakeStage,
        projectType: brief.projectType,
        projectTypeHint: brief.projectTypeHint,
        summary: brief.summary,
        updatedAt: brief.updatedAt.toISOString(),
      })),
    };
    const baseline = getOpportunityIntelligence(intelligenceInput);
    // The last strategy the producer asked for, if any. Null renders nothing
    // rather than an empty panel, so the card stays quiet until it has
    // something a producer actually requested to say.
    const latest = await latestOpportunityStrategy(opportunity.id);
    const strategy: PanelStrategy | null = latest
      ? { ...latest, createdAt: latest.createdAt.toISOString() }
      : null;
    const messages: ThreadMessage[] = opportunity.messages.map((message) => ({
      id: message.id,
      direction: message.direction as "outbound" | "inbound",
      status: message.status,
      subject: message.subject,
      bodyText: message.bodyText,
      fromAddress: message.fromAddress,
      toAddresses: message.toAddresses,
      sentAt: message.sentAt?.toISOString() ?? null,
      receivedAt: message.receivedAt?.toISOString() ?? null,
      createdAt: message.createdAt.toISOString(),
    }));
    return (
      <AdminPaperPage width="wide">
        {serialized.deletedAt ? (
          <SoftDeleteBanner
            kind="opportunity"
            id={id}
            deletedAt={serialized.deletedAt}
          />
        ) : null}
        <OpportunityWorkspace
          opportunityId={opportunity.id}
          baseline={baseline}
          strategy={strategy}
          messages={messages}
        />
        <OpportunityForm opportunity={serialized} contacts={contacts} />
      </AdminPaperPage>
    );
  });
}
