import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { zodMessage } from "@/lib/zod-message";
import { EXAMPLE_ID_PREFIX } from "@/lib/example-project";
const schema = z.object({ name: z.string().trim().min(1).max(100), slug: z.string().trim().min(1).max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), description: z.string().trim().max(1000).nullable().optional() });
// Example categories are offered only when editing an example vendor (?includeExamples=true).
async function GETInner(request: Request) { const auth = await requireAdminUser(); if (auth instanceof NextResponse) return auth; const includeExamples = new URL(request.url).searchParams.get("includeExamples") === "true"; return NextResponse.json(await prisma.vendorCategory.findMany({ where: includeExamples ? {} : { id: { not: { startsWith: EXAMPLE_ID_PREFIX } } }, include: { _count: { select: { vendors: true } } }, orderBy: { name: "asc" } })); }
async function POSTInner(request: Request) { const auth = await requireAdminUser(); if (auth instanceof NextResponse) return auth; const parsed = schema.safeParse(await request.json()); if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 }); try { return NextResponse.json(await prisma.vendorCategory.create({ data: { tenantId: auth.tenantId, ...parsed.data } }), { status: 201 }); } catch { return NextResponse.json({ error: "A category with that slug already exists" }, { status: 409 }); } }
export const GET = withTenantRoute(GETInner); export const POST = withTenantRoute(POSTInner);
