import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { logError } from "@/lib/logger";
import { buildRequest, openEndpoint, sendWebhook } from "@/lib/webhooks";

type Context = { params: Promise<{ id: string }> };

/**
 * Send one `test` event now, outside the queue, and report exactly what the
 * receiver answered. The attempt is logged with the destination's other
 * sends so the settings list shows it too.
 */
async function POSTInner(_request: Request, { params }: Context) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const row = await prisma.webhookEndpoint.findFirst({
    where: { id },
    select: { id: true, name: true, kind: true, urlEncrypted: true, secretEncrypted: true },
  });
  if (!row) return NextResponse.json({ error: "Destination not found" }, { status: 404 });

  const now = new Date();
  const payload = {
    event: "test",
    occurredAt: now.toISOString(),
    summary: `Production Engine test message for "${row.name}". If you can read this, the connection works.`,
    data: {},
  };
  try {
    const endpoint = openEndpoint(row);
    const delivery = await prisma.webhookDelivery.create({
      data: { tenantId: auth.tenantId, endpointId: row.id, event: "test", payload, attempts: 1, nextAttemptAt: now },
      select: { id: true },
    });
    const outcome = await sendWebhook(endpoint.url, buildRequest(endpoint, delivery.id, payload, Math.floor(now.getTime() / 1000)));
    await prisma.webhookDelivery.update({
      where: { id: delivery.id },
      data: outcome.ok
        ? { status: "delivered", deliveredAt: now, lastStatusCode: outcome.statusCode }
        : { status: "failed", lastStatusCode: outcome.statusCode, lastError: outcome.error },
    });
    if (outcome.ok) {
      await prisma.webhookEndpoint.update({ where: { id: row.id }, data: { lastDeliveredAt: now, failingSince: null } });
      return NextResponse.json({ ok: true, statusCode: outcome.statusCode });
    }
    return NextResponse.json({ ok: false, statusCode: outcome.statusCode, error: outcome.error }, { status: 502 });
  } catch (error) {
    logError({ route: "POST /api/admin/integrations/webhooks/[id]/test" }, error);
    return NextResponse.json({ ok: false, error: "The test could not be sent" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POSTInner);
export const runtime = "nodejs";
