import { withTenantRoute } from "@/lib/route-tenant";
/**
 * Phase 6: Person-level mutation endpoints.
 *
 *   PATCH       update identity/contact fields displayed on the Person
 *               header. Propagates mirrored fields to projection rows
 *               (Contact, CrewMember, CastMember) so the unified surface
 *               and legacy role pages stay in sync.
 *
 *   DELETE      soft-delete (sets Person.deletedAt = now()). Hides
 *               the Person from /admin/people list and all pickers.
 *               Bookings, rate cards, activities, and projection rows
 *               are preserved untouched.
 *
 *   POST { action: "unarchive" }  clear Person.deletedAt. The
 *               complementary recovery path used by the archived-page
 *               render in /admin/people/[id]/page.tsx.
 *
 * Tenant ownership is verified on every operation: the Person must
 * carry the caller's tenantId, otherwise 403.
 *
 * Audit: every change writes an Activity row via the projection FK
 * that exists on the Person (Contact/Crew/Cast preferred order). The
 * `metadata.personId` field carries the Person id for cross-projection
 * audit search.
 */
import { NextResponse } from "next/server";
import { getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { rateCentsField } from "@/lib/money-fields";
import { formatZodError } from "@/lib/validations";

interface UpdateBody {
  displayName?: unknown;
  primaryEmail?: unknown;
  phoneMobile?: unknown;
  phoneOffice?: unknown;
  instagramHandle?: unknown;
  website?: unknown;
  city?: unknown;
  state?: unknown;
  country?: unknown;
  /**
   * Lightweight GLM employee identity tag. Boolean; when true, the contact
   * card renders a GLM pill alongside the projection-derived role badges.
   */
  isOwnStaff?: unknown;
  /**
   * RM Phase 2.D: lightweight vendor-contact flag. Boolean; when true,
   * the contact card renders a Vendor pill alongside the
   * projection-derived role badges.
   */
  isVendor?: unknown;
  /**
   * Producer's "near the top" preference. One of "standard" | "preferred"
   * | "top". Set from the star control in PersonDetailHeader; sorts this
   * Person ahead of others in the contacts list and the production picker.
   */
  preferredTier?: unknown;
  /**
   * Contact.company string. Propagates to every Contact projection row
   * linked to this Person. Ignored when no Contact projection exists
   * (i.e. the person is not a client). String, empty string, or null
   * supported; omit the field entirely to leave it untouched.
   */
  company?: unknown;
  /**
   * Self-reported crew profile facts, mirrored from the public Crew
   * Profile Form (/crew-profile) and editable here so producers can
   * correct them. Money is integer cents (repo money rule): dayRateCents
   * 75000 = $750.00. The client form shows dollars and converts to cents
   * via dollarsToCents before sending; these arrive already in cents and
   * are validated with rateCentsField. gearNotes is free text. Send null
   * to clear a value; omit the field entirely to leave it untouched.
   * Person-level only: these are NOT propagated to projection rows
   * (CrewMember carries its own legacy dayRate/kitFee columns).
   */
  dayRateCents?: unknown;
  kitFeeCents?: unknown;
  gearNotes?: unknown;
  /**
   * Phase 6 follow-up: roles the producer wants to drop on this Person.
   * Soft-deletes every projection row of the named type (sets deletedAt).
   * Recognized keys: "client" | "crew" | "talent" | "vendor". "talent"
   * removes BOTH Talent and CastMember rows (the Cast and Talent
   * projections are merged at the producer-facing level; see Phase 6
   * follow-up notes).
   */
  removeProjections?: unknown;
}

const PREFERRED_TIERS = ["standard", "preferred", "top"] as const;
type PreferredTierValue = (typeof PREFERRED_TIERS)[number];

function parsePreferredTier(raw: unknown): PreferredTierValue | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== "string") return undefined;
  return (PREFERRED_TIERS as readonly string[]).includes(raw)
    ? (raw as PreferredTierValue)
    : undefined;
}

/**
 * Parse an optional integer-cents money field. The client sends cents
 * (dollars are converted via dollarsToCents on submit), so this is the
 * integer-cents parse boundary on the server. Returns:
 *   { value: undefined }  key omitted, leave the column untouched
 *   { value: null }       explicit clear
 *   { value: <cents> }    valid integer-cents amount
 *   { error }             value failed rateCentsField validation
 */
function parseRateCents(
  raw: unknown,
): { value: number | null | undefined } | { error: string } {
  if (raw === undefined) return { value: undefined };
  if (raw === null) return { value: null };
  const result = rateCentsField.safeParse(raw);
  if (!result.success) {
    return { error: formatZodError(result.error) };
  }
  return { value: result.data };
}

type RemovableProjection = "client" | "crew" | "talent" | "vendor";

function parseRemoveProjections(raw: unknown): RemovableProjection[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<RemovableProjection>();
  for (const v of raw) {
    if (v === "client" || v === "crew" || v === "talent" || v === "vendor") {
      out.add(v);
    }
  }
  return Array.from(out);
}

interface ActionBody {
  action?: unknown;
}

function trimOrNull(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  return v.length === 0 ? null : v;
}

function normalizeInstagramHandle(raw: unknown): string | null {
  const value = trimOrNull(raw);
  if (!value) return null;
  const withoutProfileUrl = value
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, "")
    .replace(/^@+/, "")
    .replace(/\/+$/, "");
  const handle = withoutProfileUrl.split(/[/?#]/)[0]?.trim() ?? "";
  return handle.length > 0 ? handle : null;
}

async function loadOwnedPerson(personId: string, tenantId: string) {
  const person = await prisma.person.findFirst({
    where: { id: personId },
    select: {
      id: true,
      tenantId: true,
      displayName: true,
      primaryEmail: true,
      phoneMobile: true,
      phoneOffice: true,
      instagramHandle: true,
      website: true,
      city: true,
      state: true,
      country: true,
      dayRateCents: true,
      kitFeeCents: true,
      gearNotes: true,
      isOwnStaff: true,
      isVendor: true,
      preferredTier: true,
      deletedAt: true,
      contacts: {
        where: { deletedAt: null },
        orderBy: { createdAt: "asc" },
        take: 1,
        select: { id: true, company: true },
      },
      crewMembers: {
        where: { deletedAt: null },
        orderBy: { createdAt: "asc" },
        take: 1,
        select: { id: true },
      },
      castMembers: {
        where: { deletedAt: null },
        orderBy: { createdAt: "asc" },
        take: 1,
        select: { id: true },
      },
    },
  });
  if (!person) return { error: "Not found" as const, status: 404 };
  if (person.tenantId !== tenantId)
    return { error: "Forbidden" as const, status: 403 };
  return { person };
}

function projectionFkFor(person: {
  contacts: { id: string }[];
  crewMembers: { id: string }[];
  castMembers: { id: string }[];
}): {
  contactId?: string;
  crewMemberId?: string;
  castMemberId?: string;
} {
  // Prefer Crew, then Cast, then Contact, then nothing. This matches
  // the projection that most likely has the producer's attention.
  if (person.crewMembers[0]) return { crewMemberId: person.crewMembers[0].id };
  if (person.castMembers[0]) return { castMemberId: person.castMembers[0].id };
  if (person.contacts[0]) return { contactId: person.contacts[0].id };
  return {};
}

async function PATCH_inner(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUserFromRequest();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;

  let raw: UpdateBody;
  try {
    raw = (await req.json()) as UpdateBody;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const loaded = await loadOwnedPerson(id, user.tenantId);
  if ("error" in loaded) {
    return NextResponse.json({ ok: false, error: loaded.error }, { status: loaded.status });
  }
  const current = loaded.person;

  const displayName = trimOrNull(raw.displayName);
  const primaryEmail =
    raw.primaryEmail === undefined ? undefined : trimOrNull(raw.primaryEmail);
  const phoneMobile =
    raw.phoneMobile === undefined ? undefined : trimOrNull(raw.phoneMobile);
  const phoneOffice =
    raw.phoneOffice === undefined ? undefined : trimOrNull(raw.phoneOffice);
  const instagramHandle =
    raw.instagramHandle === undefined
      ? undefined
      : normalizeInstagramHandle(raw.instagramHandle);
  const website =
    raw.website === undefined ? undefined : trimOrNull(raw.website);
  const city =
    raw.city === undefined ? undefined : trimOrNull(raw.city);
  const state =
    raw.state === undefined ? undefined : trimOrNull(raw.state);
  const country =
    raw.country === undefined ? undefined : trimOrNull(raw.country);
  const isOwnStaff =
    typeof raw.isOwnStaff === "boolean" ? raw.isOwnStaff : undefined;
  const isVendor =
    typeof raw.isVendor === "boolean" ? raw.isVendor : undefined;
  const preferredTier = parsePreferredTier(raw.preferredTier);
  if (raw.preferredTier !== undefined && preferredTier === undefined) {
    return NextResponse.json(
      {
        ok: false,
        error: "preferredTier must be one of standard, preferred, top.",
      },
      { status: 400 },
    );
  }
  const company =
    raw.company === undefined ? undefined : trimOrNull(raw.company);

  const dayRateParsed = parseRateCents(raw.dayRateCents);
  if ("error" in dayRateParsed) {
    return NextResponse.json(
      { ok: false, error: `Day rate: ${dayRateParsed.error}` },
      { status: 400 },
    );
  }
  const dayRateCents = dayRateParsed.value;
  const kitFeeParsed = parseRateCents(raw.kitFeeCents);
  if ("error" in kitFeeParsed) {
    return NextResponse.json(
      { ok: false, error: `Kit fee: ${kitFeeParsed.error}` },
      { status: 400 },
    );
  }
  const kitFeeCents = kitFeeParsed.value;
  const gearNotes =
    raw.gearNotes === undefined ? undefined : trimOrNull(raw.gearNotes);

  const removeProjections = parseRemoveProjections(raw.removeProjections);

  if (raw.displayName !== undefined && !displayName) {
    return NextResponse.json(
      { ok: false, error: "displayName cannot be blank." },
      { status: 400 },
    );
  }

  const data: {
    displayName?: string;
    primaryEmail?: string | null;
    phoneMobile?: string | null;
    phoneOffice?: string | null;
    instagramHandle?: string | null;
    website?: string | null;
    city?: string | null;
    state?: string | null;
    country?: string | null;
    dayRateCents?: number | null;
    kitFeeCents?: number | null;
    gearNotes?: string | null;
    isOwnStaff?: boolean;
    isVendor?: boolean;
    preferredTier?: PreferredTierValue;
  } = {};
  if (displayName && displayName !== current.displayName) data.displayName = displayName;
  if (primaryEmail !== undefined && primaryEmail !== current.primaryEmail)
    data.primaryEmail = primaryEmail;
  if (phoneMobile !== undefined && phoneMobile !== current.phoneMobile)
    data.phoneMobile = phoneMobile;
  if (phoneOffice !== undefined && phoneOffice !== current.phoneOffice)
    data.phoneOffice = phoneOffice;
  if (
    instagramHandle !== undefined &&
    instagramHandle !== current.instagramHandle
  )
    data.instagramHandle = instagramHandle;
  if (website !== undefined && website !== current.website)
    data.website = website;
  if (city !== undefined && city !== current.city) data.city = city;
  if (state !== undefined && state !== current.state) data.state = state;
  if (country !== undefined && country !== current.country)
    data.country = country;
  if (dayRateCents !== undefined && dayRateCents !== current.dayRateCents)
    data.dayRateCents = dayRateCents;
  if (kitFeeCents !== undefined && kitFeeCents !== current.kitFeeCents)
    data.kitFeeCents = kitFeeCents;
  if (gearNotes !== undefined && gearNotes !== current.gearNotes)
    data.gearNotes = gearNotes;
  if (
    isOwnStaff !== undefined &&
    isOwnStaff !== current.isOwnStaff
  )
    data.isOwnStaff = isOwnStaff;
  if (isVendor !== undefined && isVendor !== current.isVendor)
    data.isVendor = isVendor;
  if (preferredTier !== undefined && preferredTier !== current.preferredTier)
    data.preferredTier = preferredTier;
  const currentCompany = current.contacts[0]?.company ?? null;
  const companyChanged = company !== undefined && company !== currentCompany;

  if (
    Object.keys(data).length === 0 &&
    !companyChanged &&
    removeProjections.length === 0
  ) {
    return NextResponse.json({ ok: true, unchanged: true });
  }

  try {
    await prisma.$transaction(async (tx) => {
      if (Object.keys(data).length > 0) {
        await tx.person.update({
          where: { id },
          data,
        });
      }
      // Propagate display name + contact channels to projection rows
      // that mirror them. Talent and VendorContact are NOT updated:
      // Talent.name comes from the casting roster (KB-imported) and
      // VendorContact has no name column (it inherits from Person via
      // the join). CrewMember/CastMember/Contact carry their own
      // copies for backward compatibility with legacy role pages.
      if (data.displayName !== undefined) {
        await tx.crewMember.updateMany({
          where: { personId: id, deletedAt: null },
          data: { name: data.displayName },
        });
        await tx.castMember.updateMany({
          where: { personId: id, deletedAt: null },
          data: { name: data.displayName },
        });
        await tx.contact.updateMany({
          where: { personId: id, deletedAt: null },
          data: { name: data.displayName },
        });
      }
      if (data.primaryEmail !== undefined) {
        // CrewMember.email is @unique so a propagation could collide;
        // catch and continue if a conflict surfaces.
        try {
          await tx.crewMember.updateMany({
            where: { personId: id, deletedAt: null },
            data: { email: data.primaryEmail },
          });
        } catch {
          // CrewMember.email uniqueness collision; skip silently. The
          // Person row already holds the canonical email.
        }
        await tx.castMember.updateMany({
          where: { personId: id, deletedAt: null },
          data: { email: data.primaryEmail },
        });
        await tx.contact.updateMany({
          where: { personId: id, deletedAt: null },
          data: { email: data.primaryEmail },
        });
      }
      if (data.phoneMobile !== undefined) {
        await tx.crewMember.updateMany({
          where: { personId: id, deletedAt: null },
          data: { phone: data.phoneMobile },
        });
        await tx.castMember.updateMany({
          where: { personId: id, deletedAt: null },
          data: { phone: data.phoneMobile },
        });
        await tx.contact.updateMany({
          where: { personId: id, deletedAt: null },
          data: { phone: data.phoneMobile },
        });
      }
      if (data.instagramHandle !== undefined) {
        await tx.crewMember.updateMany({
          where: { personId: id, deletedAt: null },
          data: { instagram: data.instagramHandle },
        });
        await tx.castMember.updateMany({
          where: { personId: id, deletedAt: null },
          data: { instagramHandle: data.instagramHandle },
        });
        await tx.contact.updateMany({
          where: { personId: id, deletedAt: null },
          data: { instagram: data.instagramHandle },
        });
      }
      if (data.website !== undefined) {
        await tx.crewMember.updateMany({
          where: { personId: id, deletedAt: null },
          data: { website: data.website },
        });
        await tx.castMember.updateMany({
          where: { personId: id, deletedAt: null },
          data: { website: data.website },
        });
      }
      if (data.city !== undefined || data.state !== undefined) {
        const localityData = {
          ...(data.city !== undefined ? { city: data.city } : {}),
          ...(data.state !== undefined ? { state: data.state } : {}),
        };
        await tx.crewMember.updateMany({
          where: { personId: id, deletedAt: null },
          data: localityData,
        });
        await tx.castMember.updateMany({
          where: { personId: id, deletedAt: null },
          data: localityData,
        });
      }

      // Company lives on Contact only. Updates every Contact projection
      // row tied to this Person so the most-recent / canonical company
      // string stays consistent across imports and merges.
      if (companyChanged) {
        await tx.contact.updateMany({
          where: { personId: id, deletedAt: null },
          data: { company },
        });
      }

      // Soft-delete projection rows the producer ticked off in the
      // Edit form. The "talent" key collapses both Talent and
      // CastMember rows since the producer-facing UI treats them as
      // one role. VendorContact removes ALL vendor contact rows for
      // this Person (a Person can be a contact at multiple vendors;
      // bulk-removal is the simplest UX for now).
      const now = new Date();
      if (removeProjections.includes("client")) {
        await tx.contact.updateMany({
          where: { personId: id, deletedAt: null },
          data: { deletedAt: now },
        });
      }
      if (removeProjections.includes("crew")) {
        await tx.crewMember.updateMany({
          where: { personId: id, deletedAt: null },
          data: { deletedAt: now },
        });
      }
      if (removeProjections.includes("talent")) {
        await tx.castMember.updateMany({
          where: { personId: id, deletedAt: null },
          data: { deletedAt: now },
        });
        await tx.talent.updateMany({
          where: { personId: id, deletedAt: null },
          data: { deletedAt: now },
        });
      }
      if (removeProjections.includes("vendor")) {
        await tx.vendorContact.updateMany({
          where: { personId: id, deletedAt: null },
          data: { deletedAt: now },
        });
      }
    });

    const description =
      Object.keys(data).length > 0 && removeProjections.length > 0
        ? `Person updated + roles removed (${removeProjections.join(", ")}): ${data.displayName ?? current.displayName}`
        : removeProjections.length > 0
          ? `Roles removed (${removeProjections.join(", ")}): ${current.displayName}`
          : `Person updated: ${data.displayName ?? current.displayName}`;
    const changedFields = [
      ...Object.keys(data),
      ...(companyChanged ? ["company"] : []),
    ];

    await logActivity({
      type: "updated",
      description,
      metadata: {
        personId: id,
        changedFields,
        removedProjections: removeProjections,
        before: {
          displayName: current.displayName,
          primaryEmail: current.primaryEmail,
          phoneMobile: current.phoneMobile,
          phoneOffice: current.phoneOffice,
          instagramHandle: current.instagramHandle,
          website: current.website,
          city: current.city,
          state: current.state,
          country: current.country,
          dayRateCents: current.dayRateCents,
          kitFeeCents: current.kitFeeCents,
          gearNotes: current.gearNotes,
          isOwnStaff: current.isOwnStaff,
          isVendor: current.isVendor,
          company: currentCompany,
        },
        after: {
          ...data,
          ...(companyChanged ? { company } : {}),
        },
      },
      tenantId: current.tenantId,
      ...projectionFkFor(current),
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    logError(
      { route: "PATCH /api/people/[id]" },
      err instanceof Error ? err : new Error(String(err)),
    );
    return NextResponse.json(
      { ok: false, error: "Failed to update Person" },
      { status: 500 },
    );
  }
}

async function DELETE_inner(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUserFromRequest();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;

  const loaded = await loadOwnedPerson(id, user.tenantId);
  if ("error" in loaded) {
    return NextResponse.json({ ok: false, error: loaded.error }, { status: loaded.status });
  }
  const current = loaded.person;
  if (current.deletedAt) {
    return NextResponse.json({ ok: true, alreadyArchived: true });
  }

  try {
    await prisma.person.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
    await logActivity({
      type: "updated",
      description: `Person archived: ${current.displayName}`,
      metadata: { personId: id, action: "archived" },
      tenantId: current.tenantId,
      ...projectionFkFor(current),
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    logError(
      { route: "DELETE /api/people/[id]" },
      err instanceof Error ? err : new Error(String(err)),
    );
    return NextResponse.json(
      { ok: false, error: "Failed to archive Person" },
      { status: 500 },
    );
  }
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

  let body: ActionBody;
  try {
    body = (await req.json()) as ActionBody;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  if (body.action !== "unarchive") {
    return NextResponse.json(
      { ok: false, error: "action must be 'unarchive'." },
      { status: 400 },
    );
  }

  const loaded = await loadOwnedPerson(id, user.tenantId);
  if ("error" in loaded) {
    return NextResponse.json({ ok: false, error: loaded.error }, { status: loaded.status });
  }
  const current = loaded.person;
  if (!current.deletedAt) {
    return NextResponse.json({ ok: true, alreadyActive: true });
  }

  try {
    await prisma.person.update({
      where: { id },
      data: { deletedAt: null },
    });
    await logActivity({
      type: "updated",
      description: `Person unarchived: ${current.displayName}`,
      metadata: { personId: id, action: "unarchived" },
      tenantId: current.tenantId,
      ...projectionFkFor(current),
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    logError(
      { route: "POST /api/people/[id] (unarchive)" },
      err instanceof Error ? err : new Error(String(err)),
    );
    return NextResponse.json(
      { ok: false, error: "Failed to unarchive Person" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
