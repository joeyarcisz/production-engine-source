import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

const schema = z.object({ action: z.enum(["accepted", "edited", "rejected"]) });

async function POSTInner(
  request: Request,
  { params }: { params: Promise<{ id: string; runId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid feedback" }, { status: 400 });
  }
  const { id, runId } = await params;
  const run = await prisma.opportunityAssistantRun.findFirst({
    where: { id: runId, opportunityId: id },
  });
  if (!run) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }
  return NextResponse.json(
    await prisma.opportunityAssistantRun.update({
      where: { id: runId },
      data: { producerAction: parsed.data.action, producerActionAt: new Date() },
    }),
  );
}

export const POST = withTenantRoute(POSTInner);
