import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { computeQuote, quoteLineSchema } from "@/lib/vendor-quotes";
import { zodMessage } from "@/lib/zod-message";
const schema = z
  .object({
    quoteNumber: z.string().trim().max(100).nullable().optional(),
    status: z
      .enum(["draft", "open", "accepted", "rejected", "expired"])
      .optional(),
    taxCents: z.number().int().nonnegative().optional(),
    currency: z.string().length(3).optional(),
    expiresAt: z.string().datetime().nullable().optional(),
    notes: z.string().max(10000).nullable().optional(),
    lineItems: z.array(quoteLineSchema).min(1).optional(),
  })
  .strict();
async function GETInner(
  _r: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const row = await prisma.vendorQuote.findFirst({
    where: { id },
    include: {
      vendor: true,
      project: { select: { id: true, name: true } },
      lineItems: { orderBy: { sortOrder: "asc" } },
      commitments: true,
    },
  });
  return row
    ? NextResponse.json(row)
    : NextResponse.json({ error: "Quote not found" }, { status: 404 });
}
async function PATCHInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success)
    return NextResponse.json(
      { error: zodMessage(parsed.error) },
      { status: 400 },
    );
  const { id } = await params;
  const current = await prisma.vendorQuote.findFirst({
    where: { id },
    include: { lineItems: true },
  });
  if (!current)
    return NextResponse.json({ error: "Quote not found" }, { status: 404 });
  if (current.status === "converted")
    return NextResponse.json(
      { error: "Converted quotes cannot be edited" },
      { status: 409 },
    );
  const sourceLines =
    parsed.data.lineItems ??
    current.lineItems.map((line) => ({
      description: line.description,
      quantity: Number(line.quantity),
      unitRateCents: line.unitRateCents,
      sortOrder: line.sortOrder,
    }));
  const totals = computeQuote(
    sourceLines,
    parsed.data.taxCents ?? current.taxCents,
  );
  const row = await prisma.$transaction(async (tx) => {
    if (parsed.data.lineItems) {
      await tx.vendorQuoteLineItem.deleteMany({ where: { quoteId: id } });
      await tx.vendorQuoteLineItem.createMany({
        data: totals.lines.map((line) => ({
          tenantId: auth.tenantId,
          quoteId: id,
          ...line,
        })),
      });
    }
    return tx.vendorQuote.update({
      where: { id },
      data: {
        quoteNumber: parsed.data.quoteNumber,
        status: parsed.data.status,
        currency: parsed.data.currency?.toUpperCase(),
        expiresAt:
          parsed.data.expiresAt === undefined
            ? undefined
            : parsed.data.expiresAt
              ? new Date(parsed.data.expiresAt)
              : null,
        notes: parsed.data.notes,
        subtotalCents: totals.subtotalCents,
        taxCents: totals.taxCents,
        totalCents: totals.totalCents,
      },
      include: {
        vendor: true,
        project: { select: { id: true, name: true } },
        lineItems: { orderBy: { sortOrder: "asc" } },
      },
    });
  });
  return NextResponse.json(row);
}
async function DELETEInner(
  _r: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const row = await prisma.vendorQuote.findFirst({
    where: { id },
    select: { id: true, status: true },
  });
  if (!row)
    return NextResponse.json({ error: "Quote not found" }, { status: 404 });
  if (row.status === "converted")
    return NextResponse.json(
      { error: "Converted quotes cannot be deleted" },
      { status: 409 },
    );
  await prisma.vendorQuote.delete({ where: { id } });
  return new NextResponse(null, { status: 204 });
}
export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);
