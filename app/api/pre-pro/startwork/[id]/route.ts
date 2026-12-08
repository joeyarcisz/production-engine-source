import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { zodMessage } from "@/lib/zod-message";

const updateSchema = z.object({
  w9Received: z.boolean().optional(),
  directDepositOnFile: z.boolean().optional(),
  i9Verified: z.boolean().optional(),
  dealMemoOnFile: z.boolean().optional(),
  notes: z.string().nullable().optional(),
});
type Context = { params: Promise<{ id: string }> };

async function PATCHInner(request: Request, { params }: Context) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const parsed = updateSchema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  const packet = await prisma.startworkPacket.findFirst({ where: { id } });
  if (!packet) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const closedRefusal = await refuseIfProjectClosed(packet.projectId, "update start paperwork");
  if (closedRefusal) return closedRefusal;
  const body = parsed.data;
  const now = new Date();
  const updated = await prisma.startworkPacket.update({
    where: { id },
    data: {
      ...(body.w9Received !== undefined ? { w9Received: body.w9Received, w9ReceivedAt: body.w9Received ? packet.w9ReceivedAt ?? now : null } : {}),
      ...(body.directDepositOnFile !== undefined ? { directDepositOnFile: body.directDepositOnFile, directDepositAt: body.directDepositOnFile ? packet.directDepositAt ?? now : null } : {}),
      ...(body.i9Verified !== undefined ? { i9Verified: body.i9Verified, i9VerifiedAt: body.i9Verified ? packet.i9VerifiedAt ?? now : null } : {}),
      ...(body.dealMemoOnFile !== undefined ? { dealMemoOnFile: body.dealMemoOnFile } : {}),
      ...(body.notes !== undefined ? { notes: body.notes } : {}),
    },
  });
  return NextResponse.json(updated);
}

export const PATCH = withTenantRoute(PATCHInner);
