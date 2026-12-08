import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireTenant } from "@/lib/tenant-context";
import { zodMessage } from "@/lib/zod-message";
import { setRepaid } from "@/lib/crew-owed";

/**
 * Records that the job paid a crew member back for receipts they paid out of
 * pocket (lib/crew-owed.ts), or undoes that. Same section as the receipts
 * themselves; it moves no money and books nothing, it only says the debt to
 * the crew member is settled.
 */
const schema = z.object({
  receiptIds: z.array(z.string().trim().min(1).max(200)).min(1, "Pick at least one receipt").max(200),
  paidBack: z.boolean(),
  note: z.string().trim().max(500).nullable().optional(),
});

async function POST_inner(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await authorizeRequest();
  if (denied) return denied;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  try {
    const { id: projectId } = await params;
    const project = await prisma.project.findFirst({ where: { id: projectId, deletedAt: null }, select: { id: true } });
    if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });
    const updated = await setRepaid({
      projectId: project.id,
      receiptIds: parsed.data.receiptIds,
      paidBack: parsed.data.paidBack,
      note: parsed.data.note ?? null,
      userId: requireTenant().userId ?? null,
    });
    if (updated === 0) {
      return NextResponse.json({ error: "Those receipts are not owed to anyone on this job." }, { status: 404 });
    }
    return NextResponse.json({ updated });
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/reimbursables/paid-back" }, error);
    return NextResponse.json({ error: "That could not be saved." }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);
export const runtime = "nodejs";
