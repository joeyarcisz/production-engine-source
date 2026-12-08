import type { prisma } from "@/lib/prisma";
import {
  normalizeEmail,
  normalizePhone,
  findPersonByNormalizedPhone,
} from "@/lib/contacts-dedup";

// Accept either the extended singleton client from lib/prisma.ts OR a raw
// PrismaClient instance, matching the structural-compat approach in
// lib/contacts-dedup.ts.
type PrismaClient = typeof prisma;

/**
 * Submission logic for the public Crew Profile Form (/crew-profile).
 *
 * Cardinal rules (mirrors lib/contacts-dedup.ts):
 *  - Match an existing Person by Email, then Phone, then Instagram.
 *  - On match, fill ONLY empty fields. Never overwrite producer-curated data.
 *  - Preserve roles, notes, history, relationships, and project links: we
 *    only add a Crew projection if one is missing, never remove anything.
 *  - On no match, create a new Person plus a Crew projection.
 *
 * The route layer (app/api/crew-profile/route.ts) never reveals which of
 * these outcomes happened; the outcome here is for server-side logging only.
 */

export interface CrewProfileInput {
  /** Self-reported full name. Becomes the Person displayName on create. */
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  instagram?: string | null;
  website?: string | null;
  /** Self-reported day rate in integer cents (75000 = $750.00). */
  dayRateCents?: number | null;
  /** Self-reported kit fee in integer cents. */
  kitFeeCents?: number | null;
  gearNotes?: string | null;
}

/**
 * Reduce a free-form Instagram value to a bare lowercase handle. Accepts a
 * raw handle ("@Jane.Doe"), a bare handle ("Jane.Doe"), or a pasted profile
 * URL ("https://instagram.com/jane.doe/"). Returns null when nothing usable
 * remains.
 */
export function normalizeInstagramHandle(
  v: string | null | undefined,
): string | null {
  if (!v) return null;
  let t = v.trim();
  if (!t) return null;
  // Pull the handle out of a pasted Instagram profile URL if present.
  const urlMatch = t.match(/instagram\.com\/([^/?#\s]+)/i);
  if (urlMatch) {
    t = urlMatch[1];
  } else if (/^https?:\/\//i.test(t) || /instagram\.com/i.test(t)) {
    // A pasted URL that is NOT an Instagram profile link, or a bare
    // "instagram.com/" with no handle, is not a usable handle. Returning the
    // leading token here would store garbage ("https:", "instagram.com") and,
    // worse, use it as a dedup key that collides every pasted-URL submission.
    return null;
  }
  // Drop leading @ markers, then anything after the first separator.
  t = t.replace(/^@+/, "").split(/[/?#\s]/)[0]?.trim().toLowerCase() ?? "";
  // Instagram handles are letters, digits, periods, and underscores only.
  // Anything else (URL punctuation, a stray ":") is not a usable handle.
  if (!t || !/^[a-z0-9._]+$/.test(t)) return null;
  return t;
}

/**
 * Normalize a website value to a clickable URL. Trims, and prepends https://
 * when the visitor typed a bare domain (so stored values are always valid
 * links). Returns null when empty.
 */
export function normalizeWebsite(v: string | null | undefined): string | null {
  if (!v) return null;
  const t = v.trim();
  if (!t) return null;
  if (/^https?:\/\//i.test(t)) return t;
  // Bare domain only. Free text ("my site is jane") has spaces or lacks a dot
  // and is NOT a URL; drop it rather than store a clickable "https://<garbage>".
  if (/\s/.test(t) || !t.includes(".")) return null;
  return `https://${t}`;
}

export type CrewProfileOutcome = "created" | "updated" | "matched_no_change";

export interface CrewProfileResult {
  personId: string;
  crewMemberId: string;
  outcome: CrewProfileOutcome;
}

interface MatchKeys {
  emailNorm: string | null;
  phoneNorm: string | null;
  instagramNorm: string | null;
}

/**
 * Match order: email > phone (last 10 digits) > normalized Instagram handle.
 * Returns the first hit or null. Tenant-scoped; excludes soft-deleted rows.
 */
async function findExistingCrewPerson(
  client: PrismaClient,
  tenantId: string,
  keys: MatchKeys,
): Promise<{ id: string } | null> {
  if (keys.emailNorm) {
    const byEmail = await client.person.findFirst({
      where: {
        tenantId,
        deletedAt: null,
        primaryEmail: { equals: keys.emailNorm, mode: "insensitive" },
      },
      select: { id: true },
    });
    if (byEmail) return byEmail;
  }
  if (keys.phoneNorm) {
    const byPhone = await findPersonByNormalizedPhone(
      client,
      tenantId,
      keys.phoneNorm,
    );
    if (byPhone) return byPhone;
  }
  if (keys.instagramNorm) {
    const byInstagram = await client.person.findFirst({
      where: {
        tenantId,
        deletedAt: null,
        instagramHandle: { equals: keys.instagramNorm, mode: "insensitive" },
      },
      select: { id: true },
    });
    if (byInstagram) return byInstagram;
  }
  return null;
}

/** Build an identifiable display name from whatever the visitor provided. */
function deriveDisplayName(
  keys: MatchKeys,
  phoneForStorage: string | null,
): string {
  if (keys.instagramNorm) return `@${keys.instagramNorm}`;
  if (keys.emailNorm) return keys.emailNorm.split("@")[0] ?? keys.emailNorm;
  if (phoneForStorage) return phoneForStorage;
  if (keys.phoneNorm) return keys.phoneNorm;
  return "Crew profile submission";
}

/**
 * True when a stored displayName is one we UNAMBIGUOUSLY auto-generated (an
 * instagram handle starting with "@", a raw phone number, or the "Crew profile
 * submission" fallback) rather than a real name a producer or crew member
 * typed. Used to safely upgrade an anonymous earlier row when a later
 * submission supplies a real name, without ever overwriting curated data.
 *
 * The email local-part is deliberately NOT treated as auto-generated: a real
 * curated contact is often a single token equal to its email local-part
 * ("Jane" with jane@studio.com), so matching on it would let an unauthenticated
 * public submission rename a real CRM contact. Only the forms above cannot
 * collide with a real human name.
 */
function looksAutoGenerated(
  displayName: string,
  person: { phoneMobile: string | null },
): boolean {
  const dn = displayName.trim();
  if (!dn || dn === "Crew profile submission") return true;
  if (dn.startsWith("@")) return true;
  const digits = (s: string) => s.replace(/\D/g, "");
  if (
    person.phoneMobile &&
    digits(dn).length >= 7 &&
    digits(dn) === digits(person.phoneMobile)
  ) {
    return true;
  }
  return false;
}

/** True for a Prisma unique-constraint violation (P2002), without importing
 *  the Prisma error class (keeps this module's deps type-only). */
function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { code?: unknown }).code === "P2002"
  );
}

/**
 * Ensure the Person carries an active Crew projection. If one already exists,
 * leave it untouched (preserve roles). Otherwise create one. CrewMember.email
 * is unique, so we drop the email onto the projection only when it is not
 * already claimed by a live crew row in this tenant; the Person still carries
 * the email. A concurrent create that still races the global unique column is
 * recovered idempotently (P2002) rather than throwing.
 */
async function ensureCrewProjection(
  client: PrismaClient,
  tenantId: string,
  personId: string,
  info: { name: string; email: string | null; phone: string | null },
): Promise<string> {
  const existingCrew = await client.crewMember.findFirst({
    where: { personId, deletedAt: null },
    select: { id: true },
  });
  if (existingCrew) return existingCrew.id;

  let emailForCrew = info.email;
  if (emailForCrew) {
    // Only a LIVE crew row in THIS tenant is a real conflict, which now matches
    // the DB exactly (partial unique index on (tenantId, email) WHERE
    // deletedAt IS NULL). A concurrent same-tenant submission can still race
    // between this check and the create, so the P2002 recovery below handles
    // that without 500ing an already-saved Person.
    const emailTaken = await client.crewMember.findFirst({
      where: { tenantId, email: emailForCrew, deletedAt: null },
      select: { id: true },
    });
    if (emailTaken) emailForCrew = null;
  }

  try {
    const created = await client.crewMember.create({
      data: {
        tenantId,
        personId,
        name: info.name,
        email: emailForCrew,
        phone: info.phone,
        role: "Crew",
      },
      select: { id: true },
    });
    return created.id;
  } catch (err) {
    // Concurrency: another request created this projection, or claimed the
    // (globally unique) email, between our checks and this create. Recover
    // idempotently instead of 500ing a submission whose Person already saved.
    if (!isUniqueViolation(err)) throw err;
    const existing = await client.crewMember.findFirst({
      where: { personId, deletedAt: null },
      select: { id: true },
    });
    if (existing) return existing.id;
    // A concurrent same-tenant submission claimed the email between our check
    // and this create. Retry once without it; the Person still carries it.
    const retry = await client.crewMember.create({
      data: {
        tenantId,
        personId,
        name: info.name,
        email: null,
        phone: info.phone,
        role: "Crew",
      },
      select: { id: true },
    });
    return retry.id;
  }
}

/**
 * Match-or-create a crew Person from a public crew-profile submission, then
 * guarantee a Crew projection. Sequential (not transactional) to mirror the
 * canonical public form path in app/api/discovery/route.ts.
 */
export async function submitCrewProfile(
  client: PrismaClient,
  tenantId: string,
  input: CrewProfileInput,
): Promise<CrewProfileResult> {
  const keys: MatchKeys = {
    emailNorm: normalizeEmail(input.email),
    phoneNorm: normalizePhone(input.phone),
    instagramNorm: normalizeInstagramHandle(input.instagram),
  };
  const websiteNorm = normalizeWebsite(input.website);
  const providedName = input.name?.trim() || null;
  const phoneForStorage = input.phone?.trim() || null;
  const gearNotes = input.gearNotes?.trim() || null;
  const dayRateCents = input.dayRateCents ?? null;
  const kitFeeCents = input.kitFeeCents ?? null;

  const existing = await findExistingCrewPerson(client, tenantId, keys);

  if (existing) {
    const current = await client.person.findUnique({
      where: { id: existing.id },
      select: {
        id: true,
        displayName: true,
        primaryEmail: true,
        phoneMobile: true,
        instagramHandle: true,
        website: true,
        dayRateCents: true,
        kitFeeCents: true,
        gearNotes: true,
        preferredTier: true,
      },
    });
    // Defensive: the row was found a moment ago, so this should not be null.
    if (!current) {
      throw new Error(`Crew profile match vanished: ${existing.id}`);
    }

    // Fill only empty fields. Never overwrite producer-curated data.
    const updates: {
      displayName?: string;
      primaryEmail?: string;
      phoneMobile?: string;
      instagramHandle?: string;
      website?: string;
      dayRateCents?: number;
      kitFeeCents?: number;
      gearNotes?: string;
      preferredTier?: "preferred";
      crewIntakeSubmittedAt?: Date;
    } = {};
    // Someone who fills out the intake form is someone Joey personally invited,
    // so default them to a starred (preferred) contact. Only raise from the
    // default `standard`; never downgrade a producer-set `preferred` or `top`.
    if (current.preferredTier === "standard") {
      updates.preferredTier = "preferred";
    }
    // Upgrade an auto-generated placeholder name to a real one. Never
    // overwrite a name that does not look machine-derived.
    if (providedName && looksAutoGenerated(current.displayName, current)) {
      updates.displayName = providedName;
    }
    if (!current.primaryEmail && keys.emailNorm) {
      updates.primaryEmail = keys.emailNorm;
    }
    if (!current.phoneMobile && phoneForStorage) {
      updates.phoneMobile = phoneForStorage;
    }
    if (!current.instagramHandle && keys.instagramNorm) {
      updates.instagramHandle = keys.instagramNorm;
    }
    if (!current.website && websiteNorm) {
      updates.website = websiteNorm;
    }
    if (current.dayRateCents == null && dayRateCents != null) {
      updates.dayRateCents = dayRateCents;
    }
    if (current.kitFeeCents == null && kitFeeCents != null) {
      updates.kitFeeCents = kitFeeCents;
    }
    if (!current.gearNotes && gearNotes) {
      updates.gearNotes = gearNotes;
    }

    // Capture whether real fields changed BEFORE the submission stamp, so
    // the outcome (and its activity/email copy) still reflects data changes.
    const changed = Object.keys(updates).length > 0;

    // Always re-stamp the submission marker so a re-submit re-enters the
    // /admin/people unreviewed queue, even when no field changed. reviewedAt
    // is never written here: "unreviewed" = submittedAt set AND
    // (reviewedAt null OR reviewedAt < submittedAt), so a re-submit by an
    // already-reviewed person re-flags without us clearing the prior review.
    updates.crewIntakeSubmittedAt = new Date();
    await client.person.update({
      where: { id: current.id },
      data: updates,
    });

    const crewMemberId = await ensureCrewProjection(client, tenantId, current.id, {
      name: updates.displayName ?? current.displayName,
      // The projection mirrors the Person's EFFECTIVE email (curated, or the
      // one we just filled), never the raw submission email, which would drift
      // a curated Person's email from its new crew projection.
      email: updates.primaryEmail ?? current.primaryEmail,
      phone: phoneForStorage,
    });

    return {
      personId: current.id,
      crewMemberId,
      outcome: changed ? "updated" : "matched_no_change",
    };
  }

  const displayName = providedName ?? deriveDisplayName(keys, phoneForStorage);
  const person = await client.person.create({
    data: {
      tenantId,
      isShared: false,
      displayName,
      primaryEmail: keys.emailNorm,
      phoneMobile: phoneForStorage,
      instagramHandle: keys.instagramNorm,
      website: websiteNorm,
      dayRateCents,
      kitFeeCents,
      gearNotes,
      // Invited contact -> starred (preferred) by default.
      preferredTier: "preferred",
      crewIntakeSubmittedAt: new Date(),
    },
    select: { id: true },
  });

  const crewMemberId = await ensureCrewProjection(client, tenantId, person.id, {
    name: displayName,
    email: keys.emailNorm,
    phone: phoneForStorage,
  });

  return { personId: person.id, crewMemberId, outcome: "created" };
}
