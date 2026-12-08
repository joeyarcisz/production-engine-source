import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { MilestoneLinkError, setMilestoneDeliverables } from "@/lib/billing-milestone-release";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { zodMessage } from "@/lib/zod-message";

/**
 * Change which deliverables a scheduled milestone waits on. The Invoicing page
 * reads the board on the server, so this route only writes.
 */

const putSchema = z.object({
  milestoneKey: z.string().trim().min(1).max(64),
  deliverableIds: z.array(z.string().trim().min(1)).max(50),
});

async function PUTInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const project = await prisma.project.findFirst({
    where: { id, deletedAt: null },
    select: { id: true },
  });
  if (!project) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }
  const body = putSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return NextResponse.json(
      { error: zodMessage(body.error, "Invalid request") },
      { status: 400 },
    );
  }
  try {
    await setMilestoneDeliverables({
      projectId: id,
      milestoneKey: body.data.milestoneKey,
      deliverableIds: body.data.deliverableIds,
      userId: auth.id,
    });
  } catch (error) {
    if (error instanceof MilestoneLinkError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status },
      );
    }
    throw error;
  }
  return NextResponse.json({ ok: true });
}

export const PUT = withTenantRoute(PUTInner);
