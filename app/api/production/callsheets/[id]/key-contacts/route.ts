/**
 * Call Sheet Key Contacts: GET (list) + POST (create).
 * Phase 2 Call Sheet Editor PR C.
 *
 * If the underlying table doesn't exist yet (P2021), GET returns []
 * so the UI degrades gracefully until the migration is applied.
 */

import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";
import { emptyIfPlaceholder } from "@/components/shared/PrintDocShell";
import {
  pickKeyContacts,
  unionCrewRows,
  type CallSheetCrewRow,
} from "@/lib/call-sheet-key-contacts";

/**
 * "Sync from crew": write CallSheetKeyContact rows from the same crew scan
 * the printed sheet falls back to (director, producer, DP, 1st AD,
 * coordinator), so the editor and the sheet name the same people. Roles the
 * producer already has a row for are left alone, so re-sync never
 * duplicates or overwrites a hand-written contact. The client sends no body
 * with this call; parsing one is what used to 500 here.
 */
async function seedKeyContactsFromCrew(callSheetId: string) {
  const callSheet = await prisma.callSheet.findFirst({
    where: { id: callSheetId },
    include: {
      keyContacts: { select: { role: true } },
      crewCalls: { include: { crewMember: { select: { phone: true, email: true } } } },
      scheduleDay: {
        include: { crewAssignments: { include: { crewMember: { select: { phone: true, email: true } } } } },
      },
      project: {
        select: {
          director: true,
          producer: true,
          projectCrew: { include: { crewMember: { select: { phone: true, email: true } } } },
        },
      },
    },
  });
  if (!callSheet) return null;
  const row = (
    id: string,
    c: { crewMemberId: string | null; name: string; role: string; crewMember: { phone: string | null; email: string | null } | null },
    callTime: string | null,
  ): CallSheetCrewRow => ({
    id,
    crewMemberId: c.crewMemberId ?? null,
    name: c.name,
    role: c.role,
    callTime,
    phone: c.crewMember?.phone ?? null,
    email: c.crewMember?.email ?? null,
    notes: null,
  });
  const crew = unionCrewRows([
    callSheet.crewCalls.map((c) => row(`cc:${c.id}`, c, c.callTime)),
    (callSheet.scheduleDay?.crewAssignments ?? []).map((c) => row(`sca:${c.id}`, c, c.callTime)),
    callSheet.project.projectCrew.map((c) => row(`pc:${c.id}`, c, null)),
  ]);
  const picked = pickKeyContacts(crew, {
    director: emptyIfPlaceholder(callSheet.project.director),
    producer: emptyIfPlaceholder(callSheet.project.producer),
  });
  const have = new Set(callSheet.keyContacts.map((k) => k.role.trim().toLowerCase()));
  const toCreate = picked.filter((c) => c.name && !have.has(c.role.toLowerCase()));
  const tenantId = requireTenant().tenantId;
  let sortOrder = callSheet.keyContacts.length;
  for (const c of toCreate) {
    await prisma.callSheetKeyContact.create({
      data: { tenantId, callSheetId, role: c.role, name: c.name!, phone: c.phone, email: c.email, sortOrder: sortOrder++ },
    });
  }
  return { created: toCreate.length, skipped: picked.length - toCreate.length };
}

async function GET_inner(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id } = await params;
  try {
    const items = await prisma.callSheetKeyContact.findMany({
      where: { callSheetId: id },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
    return NextResponse.json(items);
  } catch (error) {
    if ((error as { code?: string }).code === "P2021") return NextResponse.json([]);
    logError({ route: "GET /api/production/callsheets/[id]/key-contacts" }, error);
    return NextResponse.json({ error: "Failed to load key contacts" }, { status: 500 });
  }
}

async function POST_inner(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id } = await params;
  const owned = await prisma.callSheet.findFirst({ where: { id }, select: { id: true } });
  if (!owned) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (new URL(req.url).searchParams.get("seedFromCrew") === "1") {
    try {
      const seeded = await seedKeyContactsFromCrew(id);
      if (!seeded) return NextResponse.json({ error: "Not found" }, { status: 404 });
      return NextResponse.json(seeded, { status: 201 });
    } catch (error) {
      logError({ route: "POST /api/production/callsheets/[id]/key-contacts?seedFromCrew=1" }, error);
      return NextResponse.json({ error: "Failed to sync key contacts from the crew" }, { status: 500 });
    }
  }
  try {
    const body = await req.json();
    const role = String(body?.role ?? "").trim();
    const name = String(body?.name ?? "").trim();
    if (!role || !name) {
      return NextResponse.json({ error: "role and name are required" }, { status: 400 });
    }
    const created = await prisma.callSheetKeyContact.create({
      data: {
        tenantId: requireTenant().tenantId,
        callSheetId: id,
        role,
        name,
        phone: body?.phone ? String(body.phone).trim() : null,
        email: body?.email ? String(body.email).trim() : null,
        sortOrder: typeof body?.sortOrder === "number" ? body.sortOrder : 0,
      },
    });
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/callsheets/[id]/key-contacts" }, error);
    return NextResponse.json({ error: "Failed to create key contact" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
