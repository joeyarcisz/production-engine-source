import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import {
  getClientCommunicationTemplate,
  renderClientCommunicationTemplate,
} from "@/lib/client-communication-templates";

const schema = z.object({ templateId: z.string().min(1) });

async function POSTInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Template is required" }, { status: 400 });
  }
  const template = getClientCommunicationTemplate(parsed.data.templateId);
  if (!template) {
    return NextResponse.json({ error: "Template not found" }, { status: 404 });
  }
  const { id } = await params;
  const opportunity = await prisma.opportunity.findFirst({
    where: { id },
    include: { contact: true },
  });
  if (!opportunity) {
    return NextResponse.json({ error: "Opportunity not found" }, { status: 404 });
  }
  const recipient = opportunity.contact?.email?.trim();
  if (!recipient) {
    return NextResponse.json({ error: "Contact email is required" }, { status: 409 });
  }
  const config = await prisma.tenantConfig.findFirst({
    select: { resendSenderEmail: true },
  });
  const rendered = renderClientCommunicationTemplate(template, {
    clientName: opportunity.contact?.name,
    projectName: opportunity.title,
    senderName: auth.name,
  });
  const message = await prisma.opportunityMessage.create({
    data: {
      tenantId: auth.tenantId,
      opportunityId: id,
      contactId: opportunity.contactId,
      direction: "outbound",
      status: "draft",
      subject: rendered.subject,
      bodyText: rendered.bodyText,
      fromAddress:
        config?.resendSenderEmail || process.env.PE_MAIL_FROM || auth.email,
      toAddresses: [recipient],
    },
  });
  return NextResponse.json({ message, template: { id: template.id, title: template.title } });
}

export const POST = withTenantRoute(POSTInner);
