/**
 * CRM domain (phase 3): Client / Contact / Opportunity.
 *
 * Auth-independent like the rest of the domain layer: tenancy comes from the
 * AsyncLocalStorage context (withTenant / withAppTenant). Every read and write
 * goes through the scoped `prisma` client, so the tenant filter is injected by
 * the extension and a query can never cross tenants. Money (opportunity value)
 * is integer cents only.
 */
import { prisma } from "./prisma";
import { requireTenant } from "./tenant-context";

export const UNASSIGNED_CLIENT_NAME = "Unassigned";

/**
 * Resolve a client id within the current tenant scope, or throw. Guards the
 * write paths so a contact/opportunity can never reference a client the tenant
 * does not own (a crafted form post with a foreign id fails closed here).
 */
async function assertClientInScope(clientId: string): Promise<void> {
  const { tenantId } = requireTenant();
  const found = await prisma.client.findFirst({ where: { id: clientId, tenantId }, select: { id: true } });
  if (!found) throw new Error("Client not found in this workspace.");
}

/** The reserved per-tenant "Unassigned" client, created on demand. Idempotent. */
export async function ensureUnassignedClient(): Promise<{ id: string }> {
  const { tenantId } = requireTenant();
  const existing = await prisma.client.findFirst({
    where: { tenantId, isDefault: true },
    select: { id: true },
  });
  if (existing) return existing;
  return prisma.client.create({
    data: { tenantId, name: UNASSIGNED_CLIENT_NAME, isDefault: true },
    select: { id: true },
  });
}

/**
 * The client an estimate should be filed under, once a contact is linked.
 *
 * A manual estimate is created on the reserved "Unassigned" client because
 * there is no client to name yet. Linking a contact is the moment the client
 * becomes known, and the estimate builder's only client control IS that
 * contact picker, so nothing else was ever going to set it. Underived, the
 * estimate stayed on "Unassigned" and the project that acceptance creates
 * inherited it, which filed a won job under nobody: it did not appear under
 * its client anywhere, and every per-client revenue read missed it.
 *
 * Only the reserved bucket is filled. An estimate a producer has deliberately
 * filed under a real client keeps that client even when the contact they link
 * belongs to a different one, because re-filing someone's work silently is
 * worse than leaving it where they put it.
 *
 * Returns null when nothing should change.
 */
export async function clientIdForLinkedContact(input: {
  contactId: string | null | undefined;
  currentClientId: string;
}): Promise<string | null> {
  if (!input.contactId) return null;
  const { tenantId } = requireTenant();
  const current = await prisma.client.findFirst({
    where: { id: input.currentClientId, tenantId },
    select: { isDefault: true },
  });
  if (!current?.isDefault) return null;
  const contact = await prisma.contact.findFirst({
    where: { id: input.contactId, tenantId },
    select: { clientId: true },
  });
  if (!contact?.clientId || contact.clientId === input.currentClientId) return null;
  return contact.clientId;
}

export async function listClients(opts: { take?: number } = {}) {
  const { tenantId } = requireTenant();
  return prisma.client.findMany({
    where: { tenantId },
    orderBy: [{ isDefault: "desc" }, { name: "asc" }],
    take: opts.take ?? 100,
  });
}

export async function createClient(input: { name: string; notes?: string | null }) {
  const { tenantId } = requireTenant();
  const name = input.name.trim();
  if (!name) throw new Error("Client name is required.");
  return prisma.client.create({
    data: { tenantId, name, notes: input.notes?.trim() || null },
  });
}

export async function listContacts(opts: { clientId?: string; take?: number } = {}) {
  const { tenantId } = requireTenant();
  return prisma.contact.findMany({
    // The People clone added soft-delete to Contact; hide deleted rows.
    where: { tenantId, deletedAt: null, ...(opts.clientId ? { clientId: opts.clientId } : {}) },
    orderBy: { updatedAt: "desc" },
    take: opts.take ?? 100,
  });
}

export async function createContact(input: {
  name: string;
  clientId?: string | null;
  email?: string | null;
  phone?: string | null;
  role?: string | null;
  notes?: string | null;
}) {
  const { tenantId } = requireTenant();
  const name = input.name.trim();
  if (!name) throw new Error("Contact name is required.");
  if (input.clientId) await assertClientInScope(input.clientId);
  return prisma.contact.create({
    data: {
      tenantId,
      name,
      clientId: input.clientId || null,
      email: input.email?.trim() || null,
      phone: input.phone?.trim() || null,
      role: input.role?.trim() || null,
      notes: input.notes?.trim() || null,
    },
  });
}

export async function listOpportunities(opts: { take?: number } = {}) {
  const { tenantId } = requireTenant();
  return prisma.opportunity.findMany({
    where: { tenantId, deletedAt: null },
    orderBy: { updatedAt: "desc" },
    take: opts.take ?? 100,
  });
}

/**
 * Create an opportunity. Value is integer cents (validated non-negative
 * integers). Low must not exceed high when both are present.
 */
export async function createOpportunity(input: {
  title: string;
  clientId?: string | null;
  stage?: "LEAD" | "QUALIFYING" | "PROPOSAL" | "WON" | "LOST";
  valueLowCents?: number | null;
  valueHighCents?: number | null;
  notes?: string | null;
}) {
  const { tenantId } = requireTenant();
  const title = input.title.trim();
  if (!title) throw new Error("Opportunity title is required.");
  const low = normalizeCents(input.valueLowCents, "valueLowCents");
  const high = normalizeCents(input.valueHighCents, "valueHighCents");
  if (low != null && high != null && low > high) {
    throw new Error("Opportunity value low cannot exceed value high.");
  }
  if (input.clientId) await assertClientInScope(input.clientId);
  return prisma.opportunity.create({
    data: {
      tenantId,
      title,
      clientId: input.clientId || null,
      stage: input.stage ?? "LEAD",
      valueLowCents: low,
      valueHighCents: high,
      notes: input.notes?.trim() || null,
    },
  });
}

/** Money guard: cents must be a non-negative safe integer, or null. */
function normalizeCents(value: number | null | undefined, field: string): number | null {
  if (value == null) return null;
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${field} must be a non-negative integer number of cents.`);
  }
  return value;
}
