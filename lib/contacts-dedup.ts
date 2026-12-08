import type { prisma } from "@/lib/prisma";

// Accept either the extended singleton client from lib/prisma.ts OR a
// raw PrismaClient instance (the import script builds its own). Using
// `typeof prisma` keeps the type in sync with the singleton; structural
// compatibility means raw clients still pass.
type PrismaClient = typeof prisma;

/**
 * Shared dedup primitives for any contact-import path (one-shot vcf,
 * Google People sync, Microsoft Graph sync). Pure normalizers + the
 * findExistingPerson + upsertPersonFromCandidate helpers; no side
 * effects beyond Prisma reads/writes.
 *
 * Extracted from scripts/import-glm-contacts-merged.ts so the live
 * Google People sync route shares the exact same matching rules. The
 * cardinal property is "never overwrite producer-curated data" - we
 * only fill empty fields on existing Persons.
 */

export interface ContactCandidate {
  /** Free-form display name. Required (we can't write a Person without one). */
  displayName: string;
  primaryEmail?: string | null;
  phoneMobile?: string | null;
  phoneOffice?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  instagramHandle?: string | null;
  linkedinUrl?: string | null;
  website?: string | null;
  /** Provider slug (e.g. "google_people"). Tracked for telemetry; not persisted yet. */
  source?: string;
}

/** Lower-cased, trimmed; returns null if not an email-shaped string. */
export function normalizeEmail(v: string | null | undefined): string | null {
  if (!v) return null;
  const t = v.trim().toLowerCase();
  return t.includes("@") ? t : null;
}

/** Last 10 digits (US-style match); returns null if fewer than 7 digits. */
export function normalizePhone(v: string | null | undefined): string | null {
  if (!v) return null;
  const digits = v.replace(/\D/g, "");
  if (digits.length < 7) return null;
  return digits.slice(-10);
}

/** Lower-cased, collapsed whitespace; never null. */
export function normalizeName(v: string): string {
  return v.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Find a Person by normalized phone digits. A Postgres `endsWith` on the raw
 * phoneMobile column never matches a stored FORMATTED number ("(555) 999-8888"
 * does not endsWith "5559998888"), so the entire phone branch of dedup was
 * silently broken for any stored number with spaces/dashes/parens. This strips
 * non-digits in SQL via regexp_replace and matches the last-10-digit key
 * against that. Raw query, so the tenant filter is applied explicitly (the
 * prisma extension does not scope raw SQL). `phoneNorm` must already be
 * normalized via normalizePhone (digits-only, last 10).
 */
export async function findPersonByNormalizedPhone(
  client: PrismaClient,
  tenantId: string,
  phoneNorm: string,
): Promise<{ id: string } | null> {
  const rows = await client.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Person"
    WHERE "tenantId" = ${tenantId}
      AND "deletedAt" IS NULL
      AND regexp_replace(COALESCE("phoneMobile", ''), '[^0-9]', '', 'g')
          LIKE ${"%" + phoneNorm}
    LIMIT 1
  `;
  return rows[0] ? { id: rows[0].id } : null;
}

/**
 * Match order: email > phone (last 10 digits) > normalized displayName.
 * Returns the first hit or null. Scoped to the given tenant; excludes
 * soft-deleted rows.
 */
export async function findExistingPerson(
  prisma: PrismaClient,
  tenantId: string,
  c: ContactCandidate,
): Promise<{ id: string } | null> {
  const emailNorm = normalizeEmail(c.primaryEmail);
  if (emailNorm) {
    const byEmail = await prisma.person.findFirst({
      where: {
        tenantId,
        deletedAt: null,
        primaryEmail: { equals: emailNorm, mode: "insensitive" },
      },
      select: { id: true },
    });
    if (byEmail) return byEmail;
  }
  const phoneNorm = normalizePhone(c.phoneMobile);
  if (phoneNorm) {
    const byPhone = await findPersonByNormalizedPhone(prisma, tenantId, phoneNorm);
    if (byPhone) return byPhone;
  }
  const nameNorm = normalizeName(c.displayName);
  const byName = await prisma.person.findFirst({
    where: {
      tenantId,
      deletedAt: null,
      displayName: { equals: nameNorm, mode: "insensitive" },
    },
    select: { id: true },
  });
  return byName ?? null;
}

export type PersonUpsertOutcome = "created" | "filled" | "unchanged";

export interface UpsertResult {
  personId: string;
  outcome: PersonUpsertOutcome;
}

/**
 * Find-or-create a Person for the candidate. On match, fills any missing
 * scalar identity fields from the candidate; NEVER overwrites populated
 * fields (preserves producer-curated data). On miss, creates a fresh row
 * scoped to the tenant with isShared=false.
 */
export async function upsertPersonFromCandidate(
  prisma: PrismaClient,
  tenantId: string,
  c: ContactCandidate,
): Promise<UpsertResult> {
  const existing = await findExistingPerson(prisma, tenantId, c);
  if (existing) {
    // PE seam (03 port-map findFirst discipline): by-id findUnique bypasses
    // where-injection; findFirst gets the tenant filter AND-ed by the scoped
    // client. existing.id came from a tenant-scoped search above.
    const current = await prisma.person.findFirstOrThrow({
      where: { id: existing.id },
      select: {
        id: true,
        primaryEmail: true,
        phoneMobile: true,
        phoneOffice: true,
        city: true,
        state: true,
        country: true,
        instagramHandle: true,
        linkedinUrl: true,
        website: true,
      },
    });
    const updates: Record<string, string> = {};
    if (!current.primaryEmail && c.primaryEmail) {
      updates.primaryEmail = c.primaryEmail;
    }
    if (!current.phoneMobile && c.phoneMobile) {
      updates.phoneMobile = c.phoneMobile;
    }
    if (!current.phoneOffice && c.phoneOffice) {
      updates.phoneOffice = c.phoneOffice;
    }
    if (!current.city && c.city) updates.city = c.city;
    if (!current.state && c.state) updates.state = c.state;
    if (!current.country && c.country) updates.country = c.country;
    if (!current.instagramHandle && c.instagramHandle) {
      updates.instagramHandle = c.instagramHandle;
    }
    if (!current.linkedinUrl && c.linkedinUrl) {
      updates.linkedinUrl = c.linkedinUrl;
    }
    if (!current.website && c.website) updates.website = c.website;

    if (Object.keys(updates).length > 0) {
      await prisma.person.update({
        where: { id: current.id },
        data: updates,
      });
      return { personId: current.id, outcome: "filled" };
    }
    return { personId: current.id, outcome: "unchanged" };
  }

  const created = await prisma.person.create({
    data: {
      tenantId,
      isShared: false,
      displayName: c.displayName,
      primaryEmail: c.primaryEmail ?? null,
      phoneMobile: c.phoneMobile ?? null,
      phoneOffice: c.phoneOffice ?? null,
      city: c.city ?? null,
      state: c.state ?? null,
      country: c.country ?? null,
      instagramHandle: c.instagramHandle ?? null,
      linkedinUrl: c.linkedinUrl ?? null,
      website: c.website ?? null,
    },
    select: { id: true },
  });
  return { personId: created.id, outcome: "created" };
}
