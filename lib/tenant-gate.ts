/**
 * The tenant gate: role and billing enforcement for an already-resolved
 * tenant context.
 *
 * enterTenantGated(ctx, fn, options) is the shared runner every authenticated
 * request passes through. lib/app-auth.ts verifies the signed pe_session
 * cookie, resolves it to a ResolvedTenantContext, and hands it here; the gates
 * then run inside runWithTenant, before `fn`:
 *
 *  1. minimum role, checked against the Membership ROW read inside the tenant
 *     scope, never against a token claim. A role change takes effect on the
 *     next request, and a caller with no membership row in this tenant fails
 *     closed even when the session itself is valid;
 *  2. the plan/billing write gate (lib/billing/enforcement.ts) on declared
 *     write paths, so SUSPENDED and CANCELED tenants stay readable but throw
 *     TenantNotWritableError (HTTP 402) instead of mutating.
 *
 * This is the gate, not the door: callers enter through withAppTenant in
 * lib/app-auth.ts, which resolves identity first. Nothing here is tied to an
 * identity provider. (Was lib/clerk-tenant.ts until Clerk was replaced by
 * native auth, owner decision 2026-07-09.)
 */
import type { MembershipRole, TenantStatus } from "@prisma/client";
import { prisma } from "./prisma";
import { runWithTenant, type TenantContext } from "./tenant-context";
import { assertWritable } from "./billing/enforcement";

/**
 * `sections` is inherited from TenantContext rather than declared here.
 *
 * It used to live on this interface alone, which made it invisible to anything
 * reading the AMBIENT context (`requireTenant()`) instead of the resolved one.
 * `enterTenantGated` has always passed the whole resolved context to
 * `runWithTenant`, so the grants were already in the store; only the type said
 * otherwise. The native seam in lib/app-auth.ts populates it, contexts built
 * directly (tests, scripts) may omit it, and every consumer treats undefined
 * as "no grants", deny, never allow.
 */
export interface ResolvedTenantContext extends TenantContext {
  status: TenantStatus;
  /**
   * Tenant.trialEndsAt, carried so the shell can say how long a free trial has
   * left without a second query. It rides on the tenant read that already
   * happens on every authenticated request (lib/app-auth.ts), so it is free;
   * null for a workspace that never trialed, and possibly in the PAST for one
   * that did, since nothing moves a tenant off TRIALING when the date passes.
   * Read it through lib/billing/trial's trialDaysLeft, which handles that.
   *
   * Optional for the same reason `sections` is: contexts built directly in
   * tests and scripts do not have one, and nothing gates on it.
   */
  trialEndsAt?: Date | null;
  /** Tenant.createdAt, so the shell can tell a Founding 100 trial apart. */
  tenantCreatedAt?: Date;
}

/** Thrown when the caller's membership role is below a route's requirement. */
export class InsufficientRoleError extends Error {
  readonly httpStatus = 403;
  constructor(required: MembershipRole) {
    super(`This action requires the ${required} role (or higher) in this workspace.`);
    this.name = "InsufficientRoleError";
  }
}

/** OWNER ⊃ ADMIN ⊃ MEMBER ⊃ FIELD_PRODUCER, minimum-role ordering. */
const ROLE_RANK: Record<MembershipRole, number> = {
  OWNER: 4,
  ADMIN: 3,
  MEMBER: 2,
  FIELD_PRODUCER: 1,
};

export interface TenantGateOptions {
  /**
   * Minimum membership role for this call. Enforced against the Membership
   * ROW (DB truth) inside the tenant scope, never a session claim, a claim
   * lags a role change until the token refreshes, while the row changes
   * immediately, so "role changes change capability" holds. A caller with a
   * valid session but no Membership row in this tenant fails closed.
   */
  role?: MembershipRole;
  /**
   * Declare a write path: runs the plan/billing gate (assertWritable) before
   * `fn`. SUSPENDED / CANCELED tenants stay readable but throw
   * TenantNotWritableError (HTTP 402) here.
   */
  write?: boolean;
}

/**
 * Enter the tenant scope with the role + billing gates applied. Gates run
 * before `fn`: role against the Membership ROW inside the scope, then the
 * plan/billing write gate.
 */
export async function enterTenantGated<T>(
  ctx: ResolvedTenantContext,
  fn: (ctx: ResolvedTenantContext) => T | Promise<T>,
  options: TenantGateOptions = {}
): Promise<T> {
  return runWithTenant(ctx, async () => {
    if (options.role) {
      const membership = await prisma.membership.findFirst({
        where: { clerkUserId: ctx.userId },
        select: { role: true },
      });
      if (!membership || ROLE_RANK[membership.role] < ROLE_RANK[options.role]) {
        throw new InsufficientRoleError(options.role);
      }
    }
    if (options.write) assertWritable({ status: ctx.status });
    return await fn(ctx);
  });
}
