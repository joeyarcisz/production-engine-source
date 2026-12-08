import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { computeQuote, quoteLineSchema } from "@/lib/vendor-quotes";
import { zodMessage } from "@/lib/zod-message";
const schema = z.object({
  vendorId: z.string().min(1),
  projectId: z.string().min(1).nullable().optional(),
  quoteNumber: z.string().trim().max(100).nullable().optional(),
  status: z
    .enum(["draft", "open", "accepted", "rejected", "expired"])
    .optional(),
  taxCents: z.number().int().nonnegative().default(0),
  currency: z.string().length(3).default("USD"),
  expiresAt: z.string().datetime().nullable().optional(),
  notes: z.string().max(10000).nullable().optional(),
  lineItems: z.array(quoteLineSchema).min(1),
});
async function GETInner(request: Request) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const url = new URL(request.url);
  return NextResponse.json(
    await prisma.vendorQuote.findMany({
      where: {
        ...(url.searchParams.get("vendorId")
          ? { vendorId: url.searchParams.get("vendorId")! }
          : {}),
        ...(url.searchParams.get("projectId")
          ? { projectId: url.searchParams.get("projectId")! }
          : {}),
      },
      include: {
        vendor: true,
        project: { select: { id: true, name: true } },
        lineItems: { orderBy: { sortOrder: "asc" } },
      },
      orderBy: { updatedAt: "desc" },
      take: 200,
    }),
  );
}
async function POSTInner(request: Request) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success)
    return NextResponse.json(
      { error: zodMessage(parsed.error) },
      { status: 400 },
    );
  const [vendor, project] = await Promise.all([
    prisma.vendor.findFirst({
      where: { id: parsed.data.vendorId },
      select: { id: true },
    }),
    parsed.data.projectId
      ? prisma.project.findFirst({
          where: { id: parsed.data.projectId, deletedAt: null },
          select: { id: true },
        })
      : null,
  ]);
  if (!vendor)
    return NextResponse.json({ error: "Vendor not found" }, { status: 404 });
  if (parsed.data.projectId && !project)
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  const { lines, subtotalCents, taxCents, totalCents } = computeQuote(
    parsed.data.lineItems,
    parsed.data.taxCents,
  );
  const quote = await prisma.vendorQuote.create({
    data: {
      tenantId: auth.tenantId,
      vendorId: parsed.data.vendorId,
      projectId: parsed.data.projectId,
      quoteNumber: parsed.data.quoteNumber,
      status: parsed.data.status,
      subtotalCents,
      taxCents,
      totalCents,
      currency: parsed.data.currency.toUpperCase(),
      expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null,
      notes: parsed.data.notes,
      lineItems: {
        create: lines.map((line) => ({ tenantId: auth.tenantId, ...line })),
      },
    },
    include: {
      vendor: true,
      project: { select: { id: true, name: true } },
      lineItems: true,
    },
  });
  return NextResponse.json(quote, { status: 201 });
}
export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
