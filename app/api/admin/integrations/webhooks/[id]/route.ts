import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { zodMessage } from "@/lib/zod-message";
import { logError } from "@/lib/logger";
import { WEBHOOK_EVENTS } from "@/lib/webhooks";
import { isApiSubscribableEvent } from "@/lib/webhook-events";
import { webhookEndpointView, WEBHOOK_ENDPOINT_SELECT } from "@/lib/webhook-view";

type Context = { params: Promise<{ id: string }> };

const schema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    enabled: z.boolean().optional(),
    events: z.array(z.enum(WEBHOOK_EVENTS)).min(1, "Choose at least one event").optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: "No updates supplied" });

async function PATCHInner(request: Request, { params }: Context) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  }
  const { id } = await params;
  try {
    const existing = await prisma.webhookEndpoint.findFirst({ where: { id }, select: { id: true, createdVia: true } });
    if (!existing) return NextResponse.json({ error: "Destination not found" }, { status: 404 });
    const { name, enabled, events } = parsed.data;
    // An endpoint a token or partner app registered carries only the REST
    // API's events (spec FR-014, FR-022); Settings cannot widen it.
    if (existing.createdVia !== "app" && events !== undefined && !events.every(isApiSubscribableEvent)) {
      return NextResponse.json(
        { error: "This destination was added through the API and can only receive project, deliverable, review and shoot day events" },
        { status: 400 },
      );
    }
    const row = await prisma.webhookEndpoint.update({
      where: { id },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(events !== undefined ? { events: [...new Set(events)] } : {}),
        // Turning a failing destination back on starts it with a clean slate.
        ...(enabled !== undefined ? { enabled, ...(enabled ? { failingSince: null } : {}) } : {}),
      },
      select: WEBHOOK_ENDPOINT_SELECT,
    });
    return NextResponse.json(webhookEndpointView(row));
  } catch (error) {
    logError({ route: "PATCH /api/admin/integrations/webhooks/[id]" }, error);
    return NextResponse.json({ error: "The destination could not be updated" }, { status: 500 });
  }
}

async function DELETEInner(_request: Request, { params }: Context) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  try {
    const removed = await prisma.webhookEndpoint.deleteMany({ where: { id } });
    if (removed.count === 0) return NextResponse.json({ error: "Destination not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/admin/integrations/webhooks/[id]" }, error);
    return NextResponse.json({ error: "The destination could not be removed" }, { status: 500 });
  }
}

export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);
export const runtime = "nodejs";
