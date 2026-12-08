/**
 * The Founding 100 offer: the first 100 self-serve workspaces created on or
 * after FOUNDING_START get a 90-day Studio trial with no card, unlimited
 * operators while it runs, and 50% off Studio for life once they subscribe.
 *
 * A founder is DERIVED OR GRANTED. Derived: a self-serve workspace (the only
 * path that writes Tenant.trialEndsAt, and nothing ever clears it) created on
 * or after the start date, ranked by createdAt among its peers, the first 100
 * by that ranking. Granted: Tenant.foundingGrantedAt is set by an owner, for a
 * workspace that predates the offer. A grant takes one of the 100 spots, the
 * same as a derived founder. The cap is real because signup reads the same
 * count before it grants the founding terms.
 *
 * Closed to new workspaces (FOUNDING_OPEN in founding-terms.ts): no spot is
 * offered, so signup grants none and every public page drops the offer. The
 * derived set is frozen too, because signup no longer writes trialEndsAt on a
 * new workspace.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { EXCLUDING_BASELINE_TENANT } from "@/lib/pe-baseline";

import {
  decideFoundingExtension,
  FOUNDING_CAP,
  FOUNDING_OPEN,
  FOUNDING_START,
  FOUNDING_TRIAL_DAYS,
} from "./founding-terms";

export * from "./founding-terms";

const derivedFoundingWhere: Prisma.TenantWhereInput = {
  ...EXCLUDING_BASELINE_TENANT,
  trialEndsAt: { not: null },
  createdAt: { gte: FOUNDING_START },
};

const grantedFoundingWhere: Prisma.TenantWhereInput = {
  ...EXCLUDING_BASELINE_TENANT,
  foundingGrantedAt: { not: null },
};

type CountClient = { tenant: { count: (args: { where: Prisma.TenantWhereInput }) => Promise<number> } };

export async function foundingSpotsTaken(client: CountClient = prisma): Promise<number> {
  return client.tenant.count({ where: { OR: [derivedFoundingWhere, grantedFoundingWhere] } });
}

export async function foundingSpotsLeft(client: CountClient = prisma): Promise<number> {
  if (!FOUNDING_OPEN) return 0;
  return Math.max(0, FOUNDING_CAP - (await foundingSpotsTaken(client)));
}

/** True when this workspace holds one of the founding spots. */
export async function isFoundingTenant(
  tenant: { createdAt: Date; trialEndsAt: Date | null; foundingGrantedAt?: Date | null },
  client: CountClient = prisma,
): Promise<boolean> {
  if (tenant.foundingGrantedAt) return true;
  if (!tenant.trialEndsAt || tenant.createdAt < FOUNDING_START) return false;
  const ahead = await client.tenant.count({
    where: {
      OR: [
        { ...derivedFoundingWhere, createdAt: { gte: FOUNDING_START, lt: tenant.createdAt } },
        {
          ...grantedFoundingWhere,
          OR: [{ trialEndsAt: null }, { createdAt: { lt: FOUNDING_START } }],
        },
      ],
    },
  });
  return ahead < FOUNDING_CAP;
}

/** First Ignition: the Stripe discount (50% off Studio, forever) a founder checks out with. */
export function firstIgnitionId(): string | null {
  return process.env.STRIPE_FIRST_IGNITION_ID?.trim() || null;
}

/** The trial a new signup would get right now: 90 days while spots remain. */
export async function offeredTrialDays(standardDays: number): Promise<number> {
  return (await foundingSpotsLeft()) > 0 ? FOUNDING_TRIAL_DAYS : standardDays;
}

/**
 * Whether any client has paid this workspace through a Production Engine
 * invoice. Call inside the tenant's own scope: ClientInvoice is scoped.
 */
export async function clientHasPaidAnInvoice(): Promise<boolean> {
  const paid = await prisma.clientInvoice.count({
    where: { OR: [{ status: "paid" }, { paidAt: { not: null } }] },
  });
  return paid > 0;
}

/**
 * Extend a founding trial when no client has paid yet. Returns the new end
 * date when it moved. The write re-asserts TRIALING, no subscription and the
 * old end date, so a checkout landing mid-sweep is never overwritten.
 */
export async function extendFoundingTrialIfOwed(
  tenant: {
    id: string;
    createdAt: Date;
    trialEndsAt: Date | null;
    stripeSubscriptionId: string | null;
  },
  clientHasPaid: boolean,
  now: Date,
): Promise<Date | null> {
  if (!tenant.trialEndsAt || tenant.stripeSubscriptionId) return null;
  if (!(await isFoundingTenant(tenant))) return null;
  const next = decideFoundingExtension({
    createdAt: tenant.createdAt,
    trialEndsAt: tenant.trialEndsAt,
    clientHasPaid,
    now,
  });
  if (!next) return null;
  const write = await prisma.tenant.updateMany({
    where: {
      id: tenant.id,
      status: "TRIALING",
      stripeSubscriptionId: null,
      trialEndsAt: tenant.trialEndsAt,
    },
    data: { trialEndsAt: next },
  });
  return write.count === 1 ? next : null;
}
