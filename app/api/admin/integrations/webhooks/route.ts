import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { zodMessage } from "@/lib/zod-message";
import { logError } from "@/lib/logger";
import {
  WEBHOOK_EVENTS,
  encryptSigningSecret,
  encryptWebhookUrl,
  newSigningSecret,
  webhookUrlProblem,
} from "@/lib/webhooks";
import { webhookEndpointView, WEBHOOK_ENDPOINT_SELECT } from "@/lib/webhook-view";

const schema = z.object({
  name: z.string().trim().min(1, "Name the destination").max(120),
  kind: z.enum(["webhook", "slack"]),
  url: z.string().trim().min(1, "Paste the destination URL").max(2000),
  events: z.array(z.enum(WEBHOOK_EVENTS)).min(1, "Choose at least one event"),
});

async function GETInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const rows = await prisma.webhookEndpoint.findMany({
    orderBy: { createdAt: "desc" },
    select: WEBHOOK_ENDPOINT_SELECT,
  });
  return NextResponse.json(rows.map(webhookEndpointView));
}

async function POSTInner(request: Request) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  }
  const { name, kind, url, events } = parsed.data;
  const problem = webhookUrlProblem(kind, url);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });

  try {
    const secret = kind === "webhook" ? newSigningSecret() : null;
    const row = await prisma.webhookEndpoint.create({
      data: {
        tenantId: auth.tenantId,
        name,
        kind,
        urlEncrypted: encryptWebhookUrl(url),
        urlHost: new URL(url).host,
        secretEncrypted: secret ? encryptSigningSecret(secret) : null,
        events: [...new Set(events)],
      },
      select: WEBHOOK_ENDPOINT_SELECT,
    });
    // The secret is returned this once and never again; the list only shows that one exists.
    return NextResponse.json({ ...webhookEndpointView(row), signingSecret: secret }, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/admin/integrations/webhooks" }, error);
    return NextResponse.json({ error: "The destination could not be saved" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
export const runtime = "nodejs";
