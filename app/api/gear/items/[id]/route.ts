import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { dollarsToCents } from "@/lib/gear-inventory";
import { zodMessage } from "@/lib/zod-message";

const input = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    category: z.string().trim().max(200).nullable().optional(),
    sku: z.string().trim().max(200).nullable().optional(),
    description: z.string().trim().max(20000).nullable().optional(),
    ownerNotes: z.string().trim().max(20000).nullable().optional(),
    dailyRate: z
      .union([z.number(), z.string()])
      .nullable()
      .optional(),
    replacementValue: z
      .union([z.number(), z.string()])
      .nullable()
      .optional(),
    quantity: z.number().int().positive().optional(),
    active: z.boolean().optional(),
  })
  .strict();

async function GETInner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const item = await prisma.gearItem.findFirst({ where: { id } });
  return item
    ? NextResponse.json({ item })
    : NextResponse.json({ error: "Item not found" }, { status: 404 });
}

async function PATCHInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: zodMessage(parsed.error, "Invalid item") },
      { status: 400 },
    );
  }
  const { id } = await params;
  const existing = await prisma.gearItem.findFirst({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Item not found" }, { status: 404 });
  }
  const data = parsed.data;

  const update: Record<string, unknown> = {};
  if (data.name !== undefined) update.name = data.name;
  if (data.category !== undefined) update.category = data.category || null;
  if (data.sku !== undefined) update.sku = data.sku || null;
  if (data.description !== undefined) update.description = data.description || null;
  if (data.ownerNotes !== undefined) update.ownerNotes = data.ownerNotes || null;
  if (data.dailyRate !== undefined) update.dailyRateCents = dollarsToCents(data.dailyRate);
  if (data.replacementValue !== undefined) {
    update.replacementValueCents = dollarsToCents(data.replacementValue);
  }
  if (data.quantity !== undefined) update.quantity = data.quantity;
  if (data.active !== undefined) update.active = data.active;

  try {
    const item = await prisma.gearItem.update({ where: { id }, data: update });
    return NextResponse.json({ item });
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "That SKU is already in use" },
        { status: 409 },
      );
    }
    throw error;
  }
}

async function DELETEInner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const item = await prisma.gearItem.findFirst({ where: { id }, select: { id: true } });
  if (!item) {
    return NextResponse.json({ error: "Item not found" }, { status: 404 });
  }
  await prisma.gearItem.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}

export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);
