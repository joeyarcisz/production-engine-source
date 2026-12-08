import type { Prisma } from "@prisma/client";
import type { prisma } from "@/lib/prisma";
import { takeAdvisoryTransactionLock } from "@/lib/sequence-number";

type AppTransactionClient = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0];

export interface EstimateContactIdentity {
  name: string;
  company?: string | null;
  email?: string | null;
  phone?: string | null;
}

interface BriefEstimateContactInput {
  tenantId: string;
  contactId?: string | null;
  clientName?: string | null;
  primaryContactName?: string | null;
  primaryContactEmail?: string | null;
  primaryContactPhone?: string | null;
}

interface SelectedEstimateContactInput {
  tenantId: string;
  contactId?: string | null;
  personId?: string | null;
  newContact?: EstimateContactIdentity | null;
}

export class SelectedEstimateContactNotFoundError extends Error {
  constructor(message = "Selected contact was not found") {
    super(message);
    this.name = "SelectedEstimateContactNotFoundError";
  }
}

function cleaned(value: string | null | undefined): string | null {
  const normalized = value?.trim();
  return normalized ? normalized : null;
}

async function findActiveContact(
  tx: AppTransactionClient,
  tenantId: string,
  contactId: string,
): Promise<string | null> {
  const contact = await tx.contact.findFirst({
    where: { id: contactId, tenantId, deletedAt: null },
    select: { id: true },
  });
  return contact?.id ?? null;
}

async function ensurePersonContactProjection(
  tx: AppTransactionClient,
  {
    tenantId,
    person,
    company,
    email,
    phone,
  }: {
    tenantId: string;
    person: {
      id: string;
      displayName: string;
      primaryEmail: string | null;
      phoneMobile: string | null;
      contacts: Array<{ id: string }>;
    };
    company?: string | null;
    email?: string | null;
    phone?: string | null;
  },
): Promise<string> {
  const existing = person.contacts[0];
  if (existing) return existing.id;

  await takeAdvisoryTransactionLock(
    tx,
    `estimate_contact_projection:${tenantId}:${person.id}`,
  );
  const projectionCreatedWhileWaiting = await tx.contact.findFirst({
    where: { tenantId, personId: person.id, deletedAt: null },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (projectionCreatedWhileWaiting) return projectionCreatedWhileWaiting.id;

  const contact = await tx.contact.create({
    data: {
      tenantId,
      personId: person.id,
      name: person.displayName,
      company: cleaned(company),
      email: cleaned(email) ?? person.primaryEmail,
      phone: cleaned(phone) ?? person.phoneMobile,
    },
    select: { id: true },
  });
  return contact.id;
}

async function findPersonByIdentity(
  tx: AppTransactionClient,
  {
    tenantId,
    name,
    email,
    phone,
  }: {
    tenantId: string;
    name: string | null;
    email: string | null;
    phone: string | null;
  },
) {
  const identityMatches: Prisma.PersonWhereInput[] = [];
  if (email) {
    identityMatches.push({
      OR: [
        { primaryEmail: { equals: email, mode: "insensitive" } },
        {
          contacts: {
            some: {
              tenantId,
              deletedAt: null,
              email: { equals: email, mode: "insensitive" },
            },
          },
        },
      ],
    });
  }
  if (phone) {
    identityMatches.push({
      OR: [
        { phoneMobile: phone },
        {
          contacts: {
            some: { tenantId, deletedAt: null, phone },
          },
        },
      ],
    });
  }
  if (identityMatches.length === 0 && name) {
    identityMatches.push({
      displayName: { equals: name, mode: "insensitive" },
    });
  }
  if (identityMatches.length === 0) return null;

  for (const identityMatch of identityMatches) {
    const person = await tx.person.findFirst({
      where: {
        tenantId,
        deletedAt: null,
        ...identityMatch,
      },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        displayName: true,
        primaryEmail: true,
        phoneMobile: true,
        contacts: {
          where: { tenantId, deletedAt: null },
          orderBy: { createdAt: "asc" },
          take: 1,
          select: { id: true },
        },
      },
    });
    if (person) return person;
  }

  return null;
}

async function createPersonAndContact(
  tx: AppTransactionClient,
  {
    tenantId,
    identity,
  }: {
    tenantId: string;
    identity: EstimateContactIdentity;
  },
): Promise<string> {
  const name = identity.name.trim();
  const email = cleaned(identity.email);
  const phone = cleaned(identity.phone);
  const person = await tx.person.create({
    data: {
      tenantId,
      displayName: name,
      primaryEmail: email,
      phoneMobile: phone,
    },
    select: { id: true },
  });
  const contact = await tx.contact.create({
    data: {
      tenantId,
      personId: person.id,
      name,
      company: cleaned(identity.company),
      email,
      phone,
    },
    select: { id: true },
  });
  return contact.id;
}

export async function resolveSelectedEstimateContact(
  tx: AppTransactionClient,
  input: SelectedEstimateContactInput,
): Promise<string | null> {
  if (input.contactId) {
    const contactId = await findActiveContact(
      tx,
      input.tenantId,
      input.contactId,
    );
    if (!contactId) throw new SelectedEstimateContactNotFoundError();
    return contactId;
  }

  if (input.personId) {
    const person = await tx.person.findFirst({
      where: {
        id: input.personId,
        tenantId: input.tenantId,
        deletedAt: null,
      },
      select: {
        id: true,
        displayName: true,
        primaryEmail: true,
        phoneMobile: true,
        contacts: {
          where: { tenantId: input.tenantId, deletedAt: null },
          orderBy: { createdAt: "asc" },
          take: 1,
          select: { id: true },
        },
      },
    });
    if (!person) throw new SelectedEstimateContactNotFoundError();
    return ensurePersonContactProjection(tx, {
      tenantId: input.tenantId,
      person,
    });
  }

  if (input.newContact?.name.trim()) {
    return createPersonAndContact(tx, {
      tenantId: input.tenantId,
      identity: input.newContact,
    });
  }

  return null;
}

export async function resolveBriefEstimateContact(
  tx: AppTransactionClient,
  input: BriefEstimateContactInput,
): Promise<string | null> {
  if (input.contactId) {
    const activeContactId = await findActiveContact(
      tx,
      input.tenantId,
      input.contactId,
    );
    if (activeContactId) return activeContactId;
  }

  const name = cleaned(input.primaryContactName);
  const email = cleaned(input.primaryContactEmail);
  const phone = cleaned(input.primaryContactPhone);
  if (!name && !email && !phone) return null;

  const person = await findPersonByIdentity(tx, {
    tenantId: input.tenantId,
    name,
    email,
    phone,
  });
  if (person) {
    return ensurePersonContactProjection(tx, {
      tenantId: input.tenantId,
      person,
      company: input.clientName,
      email,
      phone,
    });
  }

  const strongLegacyMatches: Prisma.ContactWhereInput[] = [
    ...(email
      ? [{ email: { equals: email, mode: "insensitive" as const } }]
      : []),
    ...(phone ? [{ phone }] : []),
  ];
  const legacyMatches: Prisma.ContactWhereInput[] =
    strongLegacyMatches.length > 0
      ? strongLegacyMatches
      : name
        ? [{ name: { equals: name, mode: "insensitive" as const } }]
        : [];
  for (const legacyMatch of legacyMatches) {
    const legacyContact = await tx.contact.findFirst({
      where: {
        tenantId: input.tenantId,
        deletedAt: null,
        ...legacyMatch,
      },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    if (legacyContact) return legacyContact.id;
  }

  const displayName = name ?? email ?? phone;
  if (!displayName) return null;
  return createPersonAndContact(tx, {
    tenantId: input.tenantId,
    identity: {
      name: displayName,
      company: input.clientName,
      email,
      phone,
    },
  });
}
