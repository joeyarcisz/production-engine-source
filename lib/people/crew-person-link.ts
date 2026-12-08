/**
 * Repair the identity chain a booking or a hold has to walk.
 *
 * Two links in that chain are optional in the schema and were left empty by
 * every bulk path that fills the crew tables:
 *
 *   ProjectCrew.crewMemberId -> CrewMember.personId -> Person
 *
 * `CrewMember.personId` is nullable (prisma/schema.prisma, "Phase 1 People
 * Domain"), and the booking surfaces all reached crew THROUGH Person: the
 * picker queried Person, and the booking POST rejected any body without a
 * `personId`. So a crew row with no Person could be searched, ranked, and
 * recommended in the directory, and then simply was not there in the booking
 * picker, with no message saying why.
 *
 * `ProjectCrew.crewMemberId` is nullable too, and the manual "Add crew" form
 * on the project Crew tab leaves it null. A hold points at a directory row, so
 * a hand-added name had nothing to point at.
 *
 * Both are closed here at the point of use rather than by a bulk migration:
 * the first time a producer books or holds someone, the missing record is
 * resolved or created and the link is written back, so the directory heals one
 * real producer action at a time and stays healed.
 *
 * Matching is deliberately conservative. A crew row joins an existing Person
 * only on an exact normalized email or phone inside the same tenant, using the
 * same helpers as lib/contacts-dedup.ts and lib/crew-profile.ts. Display names
 * are NOT matched: two people share a name often enough that a name join would
 * attach a booking, a rate, and a deal memo to the wrong human.
 *
 * Every function here runs inside an active tenant scope and takes the tenant
 * id explicitly, so the reads are scoped twice: once by the Prisma extension
 * and once in the `where`.
 */
import { prisma } from "@/lib/prisma";
import {
  normalizeEmail,
  normalizePhone,
  findPersonByNormalizedPhone,
} from "@/lib/contacts-dedup";

export interface CrewPersonLink {
  personId: string;
  crewMemberId: string;
  /** How the Person was obtained, for logging and audit metadata. */
  outcome: "already_linked" | "matched_email" | "matched_phone" | "created";
}

export interface ProjectCrewDirectoryLink {
  crewMemberId: string;
  projectCrewId: string;
  /**
   * No "matched_email" here, unlike CrewPersonLink: ProjectCrew has no email
   * column (prisma/schema.prisma), so a hand-added row carries nothing to
   * match a directory entry on but its name and role.
   */
  outcome: "already_linked" | "matched_name_and_role" | "created";
}

/**
 * Return the Person id for this CrewMember, creating and linking one when the
 * crew row has none. Returns null when the crew member does not exist, is
 * soft-deleted, or belongs to another tenant.
 */
export async function resolvePersonForCrewMember(
  crewMemberId: string,
  tenantId: string,
): Promise<CrewPersonLink | null> {
  if (!crewMemberId) return null;

  const crew = await prisma.crewMember.findFirst({
    where: { id: crewMemberId, deletedAt: null, tenantId },
    select: {
      id: true,
      tenantId: true,
      personId: true,
      name: true,
      email: true,
      phone: true,
      city: true,
      state: true,
      website: true,
      instagram: true,
      dayRateCents: true,
      kitFeeCents: true,
      person: { select: { id: true, deletedAt: true } },
    },
  });
  if (!crew) return null;

  // Already linked to a live Person: nothing to do.
  if (crew.person && crew.person.deletedAt == null) {
    return {
      personId: crew.person.id,
      crewMemberId: crew.id,
      outcome: "already_linked",
    };
  }

  const emailNorm = normalizeEmail(crew.email);
  if (emailNorm) {
    const byEmail = await prisma.person.findFirst({
      where: {
        tenantId,
        deletedAt: null,
        primaryEmail: { equals: emailNorm, mode: "insensitive" },
      },
      select: { id: true },
      // Deterministic pick when the directory already holds duplicates:
      // prefer the tenant's own row, then the oldest.
      orderBy: [{ isShared: "asc" }, { createdAt: "asc" }],
    });
    if (byEmail) {
      await prisma.crewMember.update({
        where: { id: crew.id },
        data: { personId: byEmail.id },
      });
      return { personId: byEmail.id, crewMemberId: crew.id, outcome: "matched_email" };
    }
  }

  const phoneNorm = normalizePhone(crew.phone);
  if (phoneNorm) {
    const byPhone = await findPersonByNormalizedPhone(prisma, tenantId, phoneNorm);
    if (byPhone) {
      await prisma.crewMember.update({
        where: { id: crew.id },
        data: { personId: byPhone.id },
      });
      return { personId: byPhone.id, crewMemberId: crew.id, outcome: "matched_phone" };
    }
  }

  // No contact-info match: mint the identity from the crew row itself.
  // isShared stays false whatever the crew row says, because a Person that
  // exists to carry a booking is this workspace's own operational record and
  // belongs in its Contacts directory.
  const created = await prisma.$transaction(async (tx) => {
    const person = await tx.person.create({
      data: {
        tenantId,
        isShared: false,
        displayName: crew.name,
        primaryEmail: emailNorm,
        phoneMobile: crew.phone,
        city: crew.city,
        state: crew.state,
        website: crew.website,
        instagramHandle: crew.instagram,
        dayRateCents: crew.dayRateCents,
        kitFeeCents: crew.kitFeeCents,
      },
      select: { id: true },
    });
    await tx.crewMember.update({
      where: { id: crew.id },
      data: { personId: person.id },
    });
    return person;
  });

  return { personId: created.id, crewMemberId: crew.id, outcome: "created" };
}

/**
 * Return the directory CrewMember id behind a ProjectCrew row, creating and
 * linking one when the row was typed in by hand. Returns null when the
 * ProjectCrew row does not exist or belongs to another tenant.
 *
 * Matching is on the exact name-and-role pair only. There is no email step
 * here: ProjectCrew stores a name, a role and two rate columns, and no contact
 * details at all, so unlike resolvePersonForCrewMember above there is nothing
 * to match on. Name alone is not enough to merge two humans, but a hand-typed
 * row that repeats both the name AND the role of an existing directory entry
 * is the same person being re-entered, which is the case this exists to stop
 * multiplying.
 */
export async function resolveCrewMemberForProjectCrew(
  projectCrewId: string,
  tenantId: string,
): Promise<ProjectCrewDirectoryLink | null> {
  if (!projectCrewId) return null;

  const row = await prisma.projectCrew.findFirst({
    where: { id: projectCrewId, tenantId },
    select: {
      id: true,
      crewMemberId: true,
      name: true,
      role: true,
      dayRateCents: true,
      kitFeeCents: true,
      crewMember: { select: { id: true, deletedAt: true } },
    },
  });
  if (!row) return null;

  if (row.crewMember && row.crewMember.deletedAt == null) {
    return {
      crewMemberId: row.crewMember.id,
      projectCrewId: row.id,
      outcome: "already_linked",
    };
  }

  const name = row.name.trim();
  const role = row.role.trim();

  const byNameAndRole = await prisma.crewMember.findFirst({
    where: {
      tenantId,
      deletedAt: null,
      name: { equals: name, mode: "insensitive" },
      role: { equals: role, mode: "insensitive" },
    },
    select: { id: true },
    orderBy: [{ isShared: "asc" }, { createdAt: "asc" }],
  });
  if (byNameAndRole) {
    await prisma.projectCrew.update({
      where: { id: row.id },
      data: { crewMemberId: byNameAndRole.id },
    });
    return {
      crewMemberId: byNameAndRole.id,
      projectCrewId: row.id,
      outcome: "matched_name_and_role",
    };
  }

  const created = await prisma.$transaction(async (tx) => {
    const crewMember = await tx.crewMember.create({
      data: {
        tenantId,
        name,
        role,
        dayRateCents: row.dayRateCents,
        kitFeeCents: row.kitFeeCents,
      },
      select: { id: true },
    });
    await tx.projectCrew.update({
      where: { id: row.id },
      data: { crewMemberId: crewMember.id },
    });
    return crewMember;
  });

  return { crewMemberId: created.id, projectCrewId: row.id, outcome: "created" };
}
