import { withTenantRoute } from "@/lib/route-tenant";
/**
 * Phase 6: add a role projection to an existing Person.
 *
 * Five supported projection types: client (Contact), crew (CrewMember),
 * cast (CastMember), talent (Talent), vendor (VendorContact). The
 * Vendor Contact path requires a vendorId since VendorContact joins
 * Person + Vendor; the others read identity facts from the Person row.
 *
 * Duplicate-projection guards: refuses to create a projection of a
 * type the Person already has (non-soft-deleted). The detail page
 * UI hides the affordance when a projection of that type already
 * exists, so this is a defensive check.
 *
 * Auth: tenant-owned Person only; tenant mismatch → 403.
 */
import { NextResponse } from "next/server";
import { getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import type { ContactStage, UnionStatus } from "@prisma/client";

type Projection = "client" | "crew" | "talent" | "vendor";

interface Body {
  projection?: unknown;
  vendorId?: unknown;
  crewRole?: unknown;
}

function parseProjection(raw: unknown): Projection | null {
  // Phase 6 follow-up: Cast and Talent are merged. Either incoming
  // value resolves to "talent"; the route dual-writes a Talent row
  // and a CastMember row to keep the booking flow working.
  if (
    raw === "client" ||
    raw === "crew" ||
    raw === "talent" ||
    raw === "vendor"
  ) {
    return raw;
  }
  if (raw === "cast") return "talent";
  return null;
}

function trimOrNull(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  return v.length === 0 ? null : v;
}

async function POST_inner(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUserFromRequest();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const projection = parseProjection(body.projection);
  const crewRole = trimOrNull(body.crewRole);
  const vendorId = trimOrNull(body.vendorId);

  if (!projection) {
    return NextResponse.json(
      { ok: false, error: "projection must be one of: client, crew, talent, vendor." },
      { status: 400 },
    );
  }
  if (projection === "crew" && !crewRole) {
    return NextResponse.json(
      { ok: false, error: "crewRole is required for the crew projection." },
      { status: 400 },
    );
  }
  if (projection === "vendor" && !vendorId) {
    return NextResponse.json(
      { ok: false, error: "vendorId is required for the vendor projection." },
      { status: 400 },
    );
  }

  const person = await prisma.person.findFirst({
    where: { id },
    select: {
      id: true,
      tenantId: true,
      displayName: true,
      primaryEmail: true,
      phoneMobile: true,
      deletedAt: true,
      contacts: { where: { deletedAt: null }, select: { id: true } },
      crewMembers: { where: { deletedAt: null }, select: { id: true } },
      castMembers: { where: { deletedAt: null }, select: { id: true } },
      talent: { where: { deletedAt: null }, select: { id: true } },
      vendorContacts: {
        where: { deletedAt: null },
        select: { id: true, vendorId: true },
      },
    },
  });
  if (!person) {
    return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });
  }
  if (person.tenantId !== user.tenantId) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }
  if (person.deletedAt) {
    return NextResponse.json(
      { ok: false, error: "Cannot add a projection to an archived Person. Unarchive first." },
      { status: 400 },
    );
  }

  // Defensive duplicate guards. The UI hides the affordance when a
  // projection already exists, so a producer can only hit this path
  // by editing the request manually.
  if (projection === "client" && person.contacts.length > 0) {
    return NextResponse.json(
      { ok: false, error: "Client projection already exists for this Person." },
      { status: 409 },
    );
  }
  if (projection === "crew" && person.crewMembers.length > 0) {
    return NextResponse.json(
      { ok: false, error: "Crew projection already exists for this Person." },
      { status: 409 },
    );
  }
  if (
    projection === "talent" &&
    (person.talent.length > 0 || person.castMembers.length > 0)
  ) {
    // Cast and Talent are merged at the producer-facing level; existing
    // CastMember rows from the Phase 1 backfill count as having Talent.
    return NextResponse.json(
      { ok: false, error: "Talent projection already exists for this Person." },
      { status: 409 },
    );
  }
  if (
    projection === "vendor" &&
    person.vendorContacts.some((vc) => vc.vendorId === vendorId)
  ) {
    return NextResponse.json(
      { ok: false, error: "This Person is already a contact for that Vendor." },
      { status: 409 },
    );
  }

  try {
    const fk: {
      contactId?: string;
      crewMemberId?: string;
      castMemberId?: string;
    } = {};
    let label: string;

    // Restore-or-create pattern: a producer who removes a projection
    // via Edit (which soft-deletes the row) and later re-adds the
    // same role would otherwise hit a unique-constraint collision on
    // CrewMember.email (the soft-deleted row keeps the email on
    // disk). Look for a soft-deleted projection of the same type on
    // this Person first; if found, restore it (clear deletedAt,
    // refresh mutable fields). Otherwise create a new row.
    if (projection === "client") {
      const existing = await prisma.contact.findFirst({
        where: { personId: person.id, deletedAt: { not: null } },
        select: { id: true },
        orderBy: { updatedAt: "desc" },
      });
      const c = existing
        ? await prisma.contact.update({
            where: { id: existing.id },
            data: {
              deletedAt: null,
              name: person.displayName,
              email: person.primaryEmail,
              phone: person.phoneMobile,
            },
            select: { id: true },
          })
        : await prisma.contact.create({
            data: {
              tenantId: user.tenantId,
              personId: person.id,
              name: person.displayName,
              email: person.primaryEmail,
              phone: person.phoneMobile,
              stage: "lead" satisfies ContactStage,
            },
            select: { id: true },
          });
      fk.contactId = c.id;
      label = "Client";
    } else if (projection === "crew") {
      const existing = await prisma.crewMember.findFirst({
        where: { personId: person.id, deletedAt: { not: null } },
        select: { id: true },
        orderBy: { updatedAt: "desc" },
      });
      const cm = existing
        ? await prisma.crewMember.update({
            where: { id: existing.id },
            data: {
              deletedAt: null,
              name: person.displayName,
              email: person.primaryEmail,
              phone: person.phoneMobile,
              role: crewRole as string,
            },
            select: { id: true },
          })
        : await prisma.crewMember.create({
            data: {
              tenantId: user.tenantId,
              personId: person.id,
              name: person.displayName,
              email: person.primaryEmail,
              phone: person.phoneMobile,
              role: crewRole as string,
            },
            select: { id: true },
          });
      fk.crewMemberId = cm.id;
      label = "Crew";
    } else if (projection === "talent") {
      // Dual-write/restore: Talent + CastMember. The producer-facing
      // UI shows one "Talent" badge regardless of which row exists;
      // the CastMember row is required by the Phase 5 booking flow
      // until the schema-level merger ships (Phase 7).
      const existingTalent = await prisma.talent.findFirst({
        where: { personId: person.id, deletedAt: { not: null } },
        select: { id: true },
        orderBy: { updatedAt: "desc" },
      });
      if (existingTalent) {
        await prisma.talent.update({
          where: { id: existingTalent.id },
          data: {
            deletedAt: null,
            name: person.displayName,
          },
        });
      } else {
        await prisma.talent.create({
          data: {
            tenantId: user.tenantId,
            personId: person.id,
            name: person.displayName,
            region: "us",
            isShared: false,
          },
          select: { id: true },
        });
      }
      const existingCast = await prisma.castMember.findFirst({
        where: { personId: person.id, deletedAt: { not: null } },
        select: { id: true },
        orderBy: { updatedAt: "desc" },
      });
      const cm = existingCast
        ? await prisma.castMember.update({
            where: { id: existingCast.id },
            data: {
              deletedAt: null,
              name: person.displayName,
              email: person.primaryEmail,
              phone: person.phoneMobile,
            },
            select: { id: true },
          })
        : await prisma.castMember.create({
            data: {
              tenantId: user.tenantId,
              personId: person.id,
              name: person.displayName,
              email: person.primaryEmail,
              phone: person.phoneMobile,
              unionStatus: "NON_UNION" satisfies UnionStatus,
            },
            select: { id: true },
          });
      fk.castMemberId = cm.id;
      label = "Talent";
    } else {
      // vendor: verify the Vendor exists. Vendors are not tenant-scoped
      // on this schema (they're a universally-shared resource catalog,
      // same model as CastMember/Location), so no tenantId check.
      const vendor = await prisma.vendor.findFirst({
        where: { id: vendorId as string },
        select: { id: true, name: true },
      });
      if (!vendor) {
        return NextResponse.json(
          { ok: false, error: "Vendor not found." },
          { status: 404 },
        );
      }
      // VendorContact has @@unique([personId, vendorId]) so a
      // soft-deleted prior contact at the same vendor would collide
      // on re-create. Restore-or-create per the same pattern.
      const existingVC = await prisma.vendorContact.findFirst({
        where: {
          personId: person.id,
          vendorId: vendor.id,
          deletedAt: { not: null },
        },
        select: { id: true },
      });
      if (existingVC) {
        await prisma.vendorContact.update({
          where: { id: existingVC.id },
          data: { deletedAt: null },
        });
      } else {
        await prisma.vendorContact.create({
          data: {
            tenantId: user.tenantId,
            personId: person.id,
            vendorId: vendor.id,
          },
          select: { id: true },
        });
      }
      label = `Vendor Contact (${vendor.name})`;
    }

    await logActivity({
      type: "updated",
      description: `Role projection added: ${label} for ${person.displayName}`,
      metadata: {
        personId: person.id,
        action: "projection_added",
        projection,
      },
      tenantId: person.tenantId,
      ...fk,
    });

    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    logError(
      { route: "POST /api/people/[id]/projections" },
      err instanceof Error ? err : new Error(String(err)),
    );
    return NextResponse.json(
      { ok: false, error: "Failed to add projection" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
