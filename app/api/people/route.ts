import { withTenantRoute } from "@/lib/route-tenant";
/**
 * Phase 6: create a new Person plus one initial role projection.
 *
 * One transaction: a Person row is inserted, the role-projection row
 * (Contact | CrewMember | CastMember | Talent) is inserted with the
 * appropriate identity fields copied across and `personId` set. An
 * Activity audit row is appended with the projection FK so the event
 * is queryable from the role-specific timeline. `metadata.personId`
 * carries the Person id for cross-projection audit lookups.
 *
 * Vendor Contact creation is deliberately NOT supported here: it
 * requires a Vendor id and lives in the `/api/people/[id]/projections`
 * surface so the create form can stay simple.
 *
 * Auth: any tenant-scoped admin. The Person identity facts are
 * tenant-stamped from the session's tenantId.
 */
import { NextResponse } from "next/server";
import { getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { createPersonSchema, formatZodError } from "@/lib/validations";
import type { ContactStage, UnionStatus } from "@prisma/client";

type RoleKey = "client" | "crew" | "talent";

async function POST_inner(req: Request) {
  const user = await getSessionUserFromRequest();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  let rawJson: unknown;
  try {
    rawJson = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = createPersonSchema.safeParse(rawJson);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: formatZodError(parsed.error) },
      { status: 400 },
    );
  }
  const body = parsed.data;

  const displayName = body.displayName;
  const primaryEmail = body.primaryEmail ? body.primaryEmail.toString().trim() || null : null;
  const phoneMobile = body.phoneMobile ? body.phoneMobile.toString().trim() || null : null;
  // Phase 6 follow-up: "cast" still arrives from older clients; collapse to
  // talent so the dual-write Talent + CastMember path stays intact.
  const role: RoleKey = body.role === "cast" ? "talent" : body.role;
  const crewRole = body.crewRole ? body.crewRole.trim() : null;

  try {
    const result = await prisma.$transaction(async (tx) => {
      const person = await tx.person.create({
        data: {
          tenantId: user.tenantId,
          displayName,
          primaryEmail,
          phoneMobile,
        },
        select: { id: true, displayName: true, tenantId: true },
      });

      let projectionFk: {
        contactId?: string;
        crewMemberId?: string;
        castMemberId?: string;
      } = {};
      let projectionLabel: string;

      if (role === "client") {
        const contact = await tx.contact.create({
          data: {
            tenantId: user.tenantId,
            personId: person.id,
            name: displayName,
            email: primaryEmail,
            phone: phoneMobile,
            stage: "lead" satisfies ContactStage,
          },
          select: { id: true },
        });
        projectionFk = { contactId: contact.id };
        projectionLabel = "Client";
      } else if (role === "crew") {
        const crewMember = await tx.crewMember.create({
          data: {
            tenantId: user.tenantId,
            personId: person.id,
            name: displayName,
            email: primaryEmail,
            phone: phoneMobile,
            role: crewRole as string,
          },
          select: { id: true },
        });
        projectionFk = { crewMemberId: crewMember.id };
        projectionLabel = "Crew";
      } else {
        // talent: dual-write a Talent row AND a CastMember row. The
        // producer-facing UI treats the two as one role (Phase 6
        // follow-up); the CastMember row keeps the Phase 5 booking
        // flow working without requiring the deeper schema merger.
        await tx.talent.create({
          data: {
            tenantId: user.tenantId,
            personId: person.id,
            name: displayName,
            region: "us",
            isShared: false,
          },
          select: { id: true },
        });
        const castMember = await tx.castMember.create({
          data: {
            tenantId: user.tenantId,
            personId: person.id,
            name: displayName,
            email: primaryEmail,
            phone: phoneMobile,
            unionStatus: "NON_UNION" satisfies UnionStatus,
          },
          select: { id: true },
        });
        projectionFk = { castMemberId: castMember.id };
        projectionLabel = "Talent";
      }

      return { person, projectionFk, projectionLabel };
    });

    await logActivity({
      type: "created",
      description: `Person created: ${result.person.displayName} (${result.projectionLabel} projection)`,
      metadata: { personId: result.person.id, role, source: "phase-6-add-person" },
      tenantId: result.person.tenantId,
      ...result.projectionFk,
    });

    return NextResponse.json(
      { ok: true, person: { id: result.person.id, displayName: result.person.displayName } },
      { status: 201 },
    );
  } catch (err) {
    logError(
      { route: "POST /api/people" },
      err instanceof Error ? err : new Error(String(err)),
    );
    return NextResponse.json(
      { ok: false, error: "Failed to create Person" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
