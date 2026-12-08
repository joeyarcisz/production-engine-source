import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { z } from "zod";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { formatZodError } from "@/lib/validations";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const CreateSchema = z.object({
  projectId: z.string().min(1),
  payrollVendorName: z.string().optional(),
  // Integer cents. Was missing from the schema, so the form's value was
  // stripped by Zod and silently never persisted.
  totalPaidCents: z.number().int().nonnegative().optional(),
  notes: z.string().optional(),
});

async function POSTInner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const body = CreateSchema.parse(await request.json());

    // The client picks the project, so the id is validated inside this
    // workspace's scope before it reaches `project: { connect }` below. The
    // extension stamps tenantId on the new row but never checks the FKs in the
    // payload, so without this a caller could hang a closeout off another
    // workspace's project.
    const foreign = await assertRelationTenant(prisma.project, body.projectId);
    if (foreign) return foreign;

    // Then: is it closed? A different question with a different answer. This
    // route used to fold both into 404, which told a producer holding their
    // own finished job that the job did not exist. The refusal now names the
    // state and the way out of it.
    const closed = await refuseIfProjectClosed(
      body.projectId,
      "record a payroll closeout",
    );
    if (closed) return closed;

    // One PayrollCloseout per project (unique on projectId).
    const existing = await prisma.payrollCloseout.findFirst({
      where: { projectId: body.projectId },
      select: { id: true },
    });
    if (existing) {
      return NextResponse.json(
        { error: "Payroll closeout already exists for this project" },
        { status: 409 },
      );
    }

    const closeout = await prisma.payrollCloseout.create({
      data: {
        tenantId: requireTenant().tenantId,
        project: { connect: { id: body.projectId } },
        payrollVendorName: body.payrollVendorName ?? null,
        totalPaidCents: body.totalPaidCents ?? null,
        notes: body.notes ?? null,
      },
      include: {
        project: { select: { id: true, name: true } },
      },
    });

    try {
      await logActivity({
        type: "created",
        description: "Opened payroll closeout",
        projectId: body.projectId,
        metadata: {
          action: "create_payroll_closeout",
          closeoutId: closeout.id,
        },
      });
    } catch (actErr) {
      logError(
        { route: "POST /api/wrap/payroll-closeouts (activity)" },
        actErr,
      );
    }

    return NextResponse.json(closeout, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "POST /api/wrap/payroll-closeouts" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function GETInner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const url = new URL(request.url);
  const projectId = url.searchParams.get("projectId") ?? undefined;

  try {
    const closeouts = await prisma.payrollCloseout.findMany({
      where: {
        ...(projectId ? { projectId } : { project: { deletedAt: null } }),
      },
      include: {
        project: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return NextResponse.json(closeouts);
  } catch (error) {
    logError({ route: "GET /api/wrap/payroll-closeouts" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
