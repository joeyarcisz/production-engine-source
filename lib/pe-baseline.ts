/**
 * The reserved pe_baseline tenant (phase 4 hybrid reference data).
 *
 * One well-known Tenant row owns every BASELINE_SEED reference row. It has no
 * Membership, so nobody can sign in as it. Its id
 * is a single well-known constant here, never a literal scattered through code
 * (contrast the donor's hardcoded owner-tenant constant, a de-GLM target).
 *
 * The id is a fixed cuid-shaped constant so seed + runtime agree without a
 * lookup. The seed (prisma/seed or scripts/seed-pe-baseline.ts) upserts the
 * Tenant row with this exact id.
 */
export const PE_BASELINE_TENANT_ID = "pe_baseline_tenant_0000000000";

export const PE_BASELINE_SLUG = "pe_baseline";

/** True for the reserved baseline tenant, used to keep it out of billing/UX. */
export function isBaselineTenant(tenantId: string): boolean {
  return tenantId === PE_BASELINE_TENANT_ID;
}

/**
 * Prisma `where` fragments that keep the reserved tenant out of anything
 * counting or listing CUSTOMERS. It is a fixture, not a company: it has no
 * membership, nobody signs in as it, and it is seeded ACTIVE on every deploy,
 * so leaving it in makes the owner console overstate active tenants by one and
 * flag it as an active workspace that never onboarded.
 *
 * They live here rather than at each call site so the id stays a single
 * constant, per this module's own rule.
 */
export const EXCLUDING_BASELINE_TENANT = { id: { not: PE_BASELINE_TENANT_ID } } as const;

/** The same exclusion for scoped rows, which key the tenant by `tenantId`. */
export const EXCLUDING_BASELINE_ROWS = { tenantId: { not: PE_BASELINE_TENANT_ID } } as const;
