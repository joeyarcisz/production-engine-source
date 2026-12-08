/**
 * Suspension-gate mechanism (plan S5, "billing without enforcement is
 * theater"). Built auth-independent: pure status predicates the tenant gate
 * (lib/tenant-gate.ts) calls once per request; Stripe webhook events
 * drive Tenant.status (lib/billing/stripe-webhook.ts).
 *
 * Semantics (launch plan §7.1, "nothing ever degrades mid-project"):
 *  - ACTIVE and PAST_DUE (Stripe dunning grace) are writable.
 *  - TRIALING (self-serve free trial) is writable: a trial that cannot write
 *    is not a trial. Its AI generation is separately capped in dollars and in
 *    calls by lib/ai/spend-guard.ts: that is the ceiling on what a free
 *    workspace can cost, not this gate.
 *  - FREE (the Free plan a trial or a canceled subscription lands on,
 *    lib/billing/free-plan.ts) is writable within Free's limits: one live
 *    production, its storage and email allowances, and AI only from bought
 *    credits. Those limits, and the cap on how many Free workspaces exist,
 *    bound what it can cost.
 *  - AWAITING_PAYMENT is a new self-serve workspace whose owner has not paid
 *    yet. Every new account is a paid account, so it is read-only until its
 *    first Stripe Checkout completes and the sync makes it ACTIVE.
 *  - SUSPENDED and CANCELED block writes, AI generation, and external sends,
 *    but EVERY status stays readable. Whatever a tenant built keeps working
 *    read-only; churn-and-return is normal in project work.
 */
import type { TenantStatus } from "@prisma/client";

const WRITABLE_STATUSES: ReadonlySet<TenantStatus> = new Set([
  "ACTIVE",
  "PAST_DUE",
  "TRIALING",
  "FREE",
]);

/**
 * How each status reads in a sentence a customer sees. Typed against the enum,
 * so a new status cannot reach the screen as a raw word like SUSPENDED.
 */
export const TENANT_STATUS_LABELS: Record<TenantStatus, string> = {
  ACTIVE: "active",
  PAST_DUE: "past due",
  TRIALING: "on a free trial",
  FREE: "on Free",
  AWAITING_PAYMENT: "waiting for its first payment",
  SUSPENDED: "paused",
  CANCELED: "canceled",
};

export class TenantNotWritableError extends Error {
  readonly httpStatus = 402;
  readonly status: TenantStatus;

  constructor(status: TenantStatus) {
    super(
      `This workspace is ${TENANT_STATUS_LABELS[status]} and read-only. Existing work stays ` +
        `viewable; open Plan & Billing to restore editing, AI generation, and sends.`
    );
    this.name = "TenantNotWritableError";
    this.status = status;
  }
}

/** May this tenant write (edit, generate, send)? */
export function isWritable(status: TenantStatus): boolean {
  return WRITABLE_STATUSES.has(status);
}

/** May this tenant read? Always, the read-only grace guarantee. */
export function isReadable(status: TenantStatus): boolean {
  void status;
  return true;
}

/** Gate for write paths. Throws TenantNotWritableError (HTTP 402) when locked. */
export function assertWritable(tenant: { status: TenantStatus }): void {
  if (!isWritable(tenant.status)) {
    throw new TenantNotWritableError(tenant.status);
  }
}
