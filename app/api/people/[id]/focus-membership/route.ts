import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { CONTACT_FOCUS_MEMBERSHIP_ACTION } from "@/lib/contact-focus";
import { lockContactFocusPerson } from "@/lib/contact-focus-membership-lock";
import { withTenantRoute } from "@/lib/route-tenant";

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUserFromRequest();
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized" },
      { status: 401 },
    );
  }
  let body: { included?: unknown };
  try {
    body = (await request.json()) as { included?: unknown };
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON body" },
      { status: 400 },
    );
  }
  if (typeof body.included !== "boolean") {
    return NextResponse.json(
      { ok: false, error: "included must be a boolean." },
      { status: 400 },
    );
  }
  const { id } = await params;
  const person = await prisma.person.findFirst({
    where: { id, deletedAt: null },
    select: { id: true },
  });
  if (!person) {
    return NextResponse.json(
      { ok: false, error: "Not found" },
      { status: 404 },
    );
  }
  try {
    const metadata: Prisma.InputJsonObject = {
      personId: id,
      included: body.included,
      source: "manual",
      changedAt: new Date().toISOString(),
    };
    const description = body.included
      ? "Added person to Contact Focus"
      : "Removed person from Contact Focus";
    await prisma.$transaction(async (tx) => {
      await lockContactFocusPerson(tx, user.tenantId, id);
      const existing = await tx.activity.findFirst({
        where: {
          action: CONTACT_FOCUS_MEMBERSHIP_ACTION,
          metadata: { path: ["personId"], equals: id },
        },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      if (existing) {
        await tx.activity.update({
          where: { id: existing.id },
          data: { description, metadata },
        });
      } else {
        await tx.activity.create({
          data: {
            tenantId: user.tenantId,
            type: "note",
            action: CONTACT_FOCUS_MEMBERSHIP_ACTION,
            description,
            metadata,
          },
        });
      }
    });
    return NextResponse.json({ ok: true, included: body.included });
  } catch (error) {
    logError({ route: "PATCH /api/people/[id]/focus-membership" }, error);
    return NextResponse.json(
      { ok: false, error: "Focus membership could not be updated." },
      { status: 500 },
    );
  }
}

export const PATCH = withTenantRoute(PATCH_inner);
