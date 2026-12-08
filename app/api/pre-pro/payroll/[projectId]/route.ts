import { NextResponse } from "next/server";
import { z } from "zod";
import { assertProjectTenant, requireAdminUser } from "@/lib/admin-auth";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { formatZodError } from "@/lib/validations";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const upsertSchema = z.object({
  payrollVendor: z.string().nullable().optional(),
  accountNumber: z.string().nullable().optional(),
  timecardsReady: z.boolean().optional(),
  paychexLinked: z.boolean().optional(),
  notes: z.string().nullable().optional(),
});

type Context = { params: Promise<{ projectId: string }> };

async function GETInner(_: Request, { params }: Context) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { projectId } = await params;
  const denied = await assertProjectTenant(projectId, auth.tenantId);
  if (denied) return denied;

  try {
    const packet = await prisma.payrollPacket.findFirst({ where: { projectId } });
    // GLM returns null, not 404, until a project has a payroll packet.
    return NextResponse.json(packet);
  } catch (error) {
    logError({ route: "GET /api/pre-pro/payroll/[projectId]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function PUTInner(request: Request, { params }: Context) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { projectId } = await params;
  const denied = await assertProjectTenant(projectId, auth.tenantId);
  if (denied) return denied;
  const closedRefusal = await refuseIfProjectClosed(projectId, "update the payroll packet");
  if (closedRefusal) return closedRefusal;

  try {
    const body = upsertSchema.parse(await request.json());
    const packet = await prisma.payrollPacket.upsert({
      where: { tenantId_projectId: { tenantId: auth.tenantId, projectId } },
      create: { tenantId: auth.tenantId, projectId, ...body },
      update: body,
    });

    try {
      await logActivity({
        type: "updated",
        description: "Updated payroll packet",
        projectId,
        metadata: { action: "payroll_update", payrollPacketId: packet.id },
      });
    } catch (activityError) {
      logError(
        { route: "PUT /api/pre-pro/payroll/[projectId] (activity)" },
        activityError,
      );
    }

    return NextResponse.json(packet);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: formatZodError(error) }, { status: 400 });
    }
    logError({ route: "PUT /api/pre-pro/payroll/[projectId]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const PUT = withTenantRoute(PUTInner);
