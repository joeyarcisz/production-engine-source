import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { zodMessage } from "@/lib/zod-message";

const schema = z.object({
  subject: z.string().trim().min(1),
  bodyText: z.string().trim().min(1),
  toAddresses: z.array(z.string().email()).min(1),
});

async function PATCHInner(
  request: Request,
  { params }: { params: Promise<{ id: string; messageId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id, messageId } = await params;
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: zodMessage(parsed.error) },
      { status: 400 },
    );
  }
  const message = await prisma.opportunityMessage.findFirst({
    where: { id: messageId, opportunityId: id },
  });
  if (!message) {
    return NextResponse.json({ error: "Message not found" }, { status: 404 });
  }
  if (message.status !== "draft") {
    return NextResponse.json({ error: "Sent messages are immutable" }, { status: 409 });
  }
  return NextResponse.json(
    await prisma.opportunityMessage.update({
      where: { id: messageId },
      data: parsed.data,
    }),
  );
}

async function DELETEInner(
  _: Request,
  { params }: { params: Promise<{ id: string; messageId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id, messageId } = await params;
  const message = await prisma.opportunityMessage.findFirst({
    where: { id: messageId, opportunityId: id },
  });
  if (!message) {
    return NextResponse.json({ error: "Message not found" }, { status: 404 });
  }
  if (message.status !== "draft") {
    return NextResponse.json({ error: "Sent messages are immutable" }, { status: 409 });
  }
  await prisma.opportunityMessage.delete({ where: { id: messageId } });
  return NextResponse.json({ ok: true });
}

export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);
