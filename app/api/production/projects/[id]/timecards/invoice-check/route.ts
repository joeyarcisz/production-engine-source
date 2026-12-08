import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { listInvoiceTimecardChecks } from "@/lib/timecard-invoice-check";

type Context = { params: Promise<{ id: string }> };

/** Each crew invoice on the job checked against its line's approved timecards. */
async function GETInner(_request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const project = await prisma.project.findFirst({ where: { id }, select: { id: true } });
  if (!project) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ checks: await listInvoiceTimecardChecks(id) });
}

export const GET = withTenantRoute(GETInner);
