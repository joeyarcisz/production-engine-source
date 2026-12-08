import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { zodMessage } from "@/lib/zod-message";
import type { Prisma } from "@prisma/client";
import type { QCResult, RoundKind } from "@prisma/client";
import {
  listQCPasses,
  TRAFFIC_QC_RESULTS,
  TRAFFIC_ROUND_KINDS,
} from "@/lib/traffic-collection-reads";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
const schema = z.object({
  versionVariantId: z.string().min(1),
  round: z.enum(["assembly", "client_creative", "finish", "release"]),
  checklist: z.record(z.string(), z.unknown()).optional(),
  reviewerName: z.string().optional(),
  notes: z.string().optional(),
});
async function POSTInner(r: Request) {
  const a = await requireAdminUser();
  if (a instanceof NextResponse) return a;
  const p = schema.safeParse(await r.json());
  if (!p.success)
    return NextResponse.json(
      { error: zodMessage(p.error) },
      { status: 400 },
    );
  const version = await prisma.versionVariant.findFirst({
    where: { id: p.data.versionVariantId },
    select: { id: true, projectId: true },
  });
  if (!version)
    return NextResponse.json({ error: "Version not found" }, { status: 404 });

  const closedRefusal = await refuseIfProjectClosed(
    version.projectId,
    "record a QC pass",
  );
  if (closedRefusal) return closedRefusal;

  return NextResponse.json(
    await prisma.qCPass.create({
      data: {
        tenantId: a.tenantId,
        ...p.data,
        checklist: p.data.checklist as Prisma.InputJsonValue | undefined,
        reviewerName: p.data.reviewerName || null,
        notes: p.data.notes || null,
      },
    }),
    { status: 201 },
  );
}
export const POST = withTenantRoute(POSTInner);

async function GETInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const url = new URL(request.url);
  const roundParam = url.searchParams.get("round") ?? undefined;
  const resultParam = url.searchParams.get("result") ?? undefined;
  const round =
    roundParam && TRAFFIC_ROUND_KINDS.includes(roundParam as RoundKind)
      ? (roundParam as RoundKind)
      : undefined;
  const result =
    resultParam && TRAFFIC_QC_RESULTS.includes(resultParam as QCResult)
      ? (resultParam as QCResult)
      : undefined;
  try {
    return NextResponse.json(
      await listQCPasses({
        versionVariantId:
          url.searchParams.get("versionVariantId") ?? undefined,
        round,
        result,
        projectId: url.searchParams.get("projectId") ?? undefined,
        since: url.searchParams.get("since") ?? undefined,
      }),
    );
  } catch (error) {
    console.error("GET /api/traffic/qc-passes", error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
