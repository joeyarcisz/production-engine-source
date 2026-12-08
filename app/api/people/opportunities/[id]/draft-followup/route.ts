import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { getOpportunityIntelligence } from "@/lib/opportunity-intelligence";
import { fromPeOpportunityStage } from "@/lib/people/opportunity-stage";

async function POSTInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const opportunity = await prisma.opportunity.findFirst({
    where: { id },
    include: {
      contact: true,
      activities: { orderBy: { createdAt: "desc" }, take: 30 },
      estimates: { orderBy: { updatedAt: "desc" }, take: 5 },
      briefs: { orderBy: { updatedAt: "desc" }, take: 5 },
    },
  });
  if (!opportunity) {
    return NextResponse.json({ error: "Opportunity not found" }, { status: 404 });
  }
  const recipient = opportunity.contact?.email?.trim();
  if (!recipient) {
    return NextResponse.json(
      { error: "Add a contact email before drafting a follow-up" },
      { status: 409 },
    );
  }
  const config = await prisma.tenantConfig.findFirst({
    select: { resendSenderEmail: true, companyName: true },
  });
  const input = {
    title: opportunity.title,
    company: opportunity.contact?.company ?? null,
    stage: fromPeOpportunityStage(opportunity.stage),
    estimatedValueLow:
      opportunity.valueLowCents == null ? null : opportunity.valueLowCents / 100,
    estimatedValueHigh:
      opportunity.valueHighCents == null ? null : opportunity.valueHighCents / 100,
    lastTouch: opportunity.lastTouch?.toISOString() ?? null,
    nextAction: opportunity.nextAction,
    priority: null,
    notes: opportunity.notes,
    createdAt: opportunity.createdAt.toISOString(),
    updatedAt: opportunity.updatedAt.toISOString(),
    contact: opportunity.contact
      ? {
          name: opportunity.contact.name,
          company: opportunity.contact.company,
          stage: opportunity.contact.stage,
          lastContact: opportunity.contact.lastContact?.toISOString() ?? null,
          nextAction: opportunity.contact.nextAction,
          notes: opportunity.contact.notes,
        }
      : null,
    activities: opportunity.activities.map((row) => ({
      type: row.type,
      description: row.description,
      createdAt: row.createdAt.toISOString(),
    })),
    estimates: opportunity.estimates.map((row) => ({
      status: row.status,
      total: row.totalCents / 100,
      updatedAt: row.updatedAt.toISOString(),
      clientRespondedAt: row.clientRespondedAt?.toISOString() ?? null,
    })),
    briefs: opportunity.briefs.map((row) => ({
      status: row.status,
      intakeStage: row.intakeStage,
      projectType: row.projectType,
      projectTypeHint: row.projectTypeHint,
      summary: row.summary,
      updatedAt: row.updatedAt.toISOString(),
    })),
  };
  const intelligence = getOpportunityIntelligence(input);
  const contactName = opportunity.contact?.name || "there";
  const subject = `Re: ${opportunity.title}`;
  const bodyText = `Hi ${contactName},\n\nI wanted to follow up on ${opportunity.title}. ${intelligence.recommendedMove}\n\nIf the timing has shifted, send me the current priority and I will adjust the next step.\n\nBest,\n${auth.name}`;
  const fromAddress =
    config?.resendSenderEmail || process.env.PE_MAIL_FROM || auth.email;

  const result = await prisma.$transaction(async (tx) => {
    const run = await tx.opportunityAssistantRun.create({
      data: {
        tenantId: auth.tenantId,
        opportunityId: id,
        decisionMode: "draft_followup",
        inputPacket: input,
        output: { subject, bodyText, recommendedMove: intelligence.recommendedMove },
        model: "production-engine-rules",
      },
    });
    const message = await tx.opportunityMessage.create({
      data: {
        tenantId: auth.tenantId,
        opportunityId: id,
        contactId: opportunity.contactId,
        direction: "outbound",
        status: "draft",
        subject,
        bodyText,
        fromAddress,
        toAddresses: [recipient],
        draftAssistantRunId: run.id,
      },
    });
    return { run, message };
  });

  return NextResponse.json({
    runId: result.run.id,
    message: result.message,
    recipient: { email: recipient },
  });
}

export const POST = withTenantRoute(POSTInner);
