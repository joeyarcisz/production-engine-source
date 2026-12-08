/**
 * Turning a producer's contact choice into one Contact id at project create.
 *
 * `Project.contactId` points at a Contact row, but the People directory is
 * Person rows and a Person only grows a Contact projection once someone gives
 * them a client role. The New Project form therefore has three entry paths,
 * and all three have to land on a Contact id before the project is written:
 *
 *   contactId       an existing Contact, picked from search
 *   contactPersonId a Person in the directory with no Contact yet
 *   newContact      somebody who is not in the directory at all
 *
 * TENANCY. Every one of those ids is client-supplied and every one is a
 * relation FK headed for a Prisma write. The scoping extension stamps a
 * top-level tenantId but never validates FKs inside `data`, so each lookup
 * here is an explicitly tenant-filtered `findFirst` and a miss throws rather
 * than falling through to a write (`npm run check:tenancy`, rule H5).
 *
 * Runs against the caller's transaction client so the contact, the person,
 * and the project all commit together or not at all.
 */
import type { prisma as scopedPrisma } from "@/lib/prisma";

/** The client or an interactive `tx` taken from it. */
type ProjectContactWriter = Pick<
  Parameters<Parameters<typeof scopedPrisma.$transaction>[0]>[0],
  "person" | "contact"
>;

export class ProjectContactNotFoundError extends Error {
  readonly httpStatus = 400;
  constructor(message = "The selected contact was not found.") {
    super(message);
    this.name = "ProjectContactNotFoundError";
  }
}

export interface ProjectContactInput {
  tenantId: string;
  contactId?: string | null;
  contactPersonId?: string | null;
  newContact?: {
    name: string;
    company?: string | null;
    email?: string | null;
    phone?: string | null;
  } | null;
}

export interface ResolvedProjectContact {
  contactId: string | null;
  createdContact: {
    id: string;
    personId: string;
    name: string;
    /** A whole new person, or a client role added to somebody already here. */
    kind: "new_person" | "client_projection";
  } | null;
}

export async function resolveProjectContactId(
  db: ProjectContactWriter,
  input: ProjectContactInput,
): Promise<ResolvedProjectContact> {
  const { tenantId } = input;

  if (input.contactId) {
    const existing = await db.contact.findFirst({
      where: { id: input.contactId, tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!existing) throw new ProjectContactNotFoundError();
    return { contactId: existing.id, createdContact: null };
  }

  if (input.contactPersonId) {
    const person = await db.person.findFirst({
      where: { id: input.contactPersonId, tenantId, deletedAt: null },
      select: {
        id: true,
        displayName: true,
        primaryEmail: true,
        phoneMobile: true,
        contacts: {
          where: { deletedAt: null },
          orderBy: { createdAt: "asc" },
          take: 1,
          select: { id: true },
        },
      },
    });
    if (!person) throw new ProjectContactNotFoundError();

    const existing = person.contacts[0] ?? null;
    if (existing) return { contactId: existing.id, createdContact: null };

    // The person is in the directory but has never been a client. Give them
    // the projection rather than making the producer leave the form.
    const contact = await db.contact.create({
      data: {
        tenantId,
        personId: person.id,
        name: person.displayName,
        email: person.primaryEmail,
        phone: person.phoneMobile,
      },
      select: { id: true },
    });
    return {
      contactId: contact.id,
      createdContact: {
        id: contact.id,
        personId: person.id,
        name: person.displayName,
        kind: "client_projection",
      },
    };
  }

  if (input.newContact) {
    const name = input.newContact.name.trim();
    const email = input.newContact.email?.trim() || null;
    const phone = input.newContact.phone?.trim() || null;
    const person = await db.person.create({
      data: {
        tenantId,
        displayName: name,
        primaryEmail: email,
        phoneMobile: phone,
      },
      select: { id: true },
    });
    const contact = await db.contact.create({
      data: {
        tenantId,
        personId: person.id,
        name,
        company: input.newContact.company?.trim() || null,
        email,
        phone,
      },
      select: { id: true },
    });
    return {
      contactId: contact.id,
      createdContact: {
        id: contact.id,
        personId: person.id,
        name,
        kind: "new_person",
      },
    };
  }

  return { contactId: null, createdContact: null };
}
