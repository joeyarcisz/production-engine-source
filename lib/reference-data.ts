/**
 * Hybrid reference-data resolver (phase 4).
 *
 * The legacy shared baseline is preserved under the pe_baseline tenant for
 * offline review, but it is not available to tenant runtime until that corpus
 * has been curated and productized. Tenants therefore see only their own rows.
 *
 * The shadow merge is retained as an explicit utility for a future curated
 * Production Engine baseline. When enabled for an offline test, the union
 * happens in application code, NOT in one SQL query:
 * lib/tenant-scope AND-s the caller's tenantId into every filtered read, so a
 * `where: { tenantId: { in: [current, baseline] } }` would collapse to
 * current-only. Baseline rows are therefore read inside the baseline tenant's
 * OWN scope (a nested, explicit withTenant(PE_BASELINE_TENANT_ID)), still
 * fail-closed and still through the scoped prisma client, never the unscoped
 * client, never a NULL tenantId.
 *
 * The merge itself (mergeShadowed) is a pure function over its two inputs, so
 * it is unit-testable without a database (mirrors lib/tenant-scope's factoring).
 */
import { prisma } from "./prisma";
import { requireTenant, withTenant } from "./tenant-context";
import { PE_BASELINE_TENANT_ID } from "./pe-baseline";

/** The minimum shape the shadow merge needs: identity + lineage. */
export interface Shadowable {
  id: string;
  baselineKey: string | null;
}

/** Shared donor-derived reference rows are preserved, but unavailable at runtime. */
export const SHARED_REFERENCE_BASELINE_RUNTIME_STATE =
  "disabled_unreviewed_corpus" as const;

/**
 * Merge baseline rows with a tenant's own rows. Tenant rows always survive;
 * a baseline row is dropped when a tenant row shares its baselineKey (the
 * tenant's override shadows it). Tenant rows with a null baselineKey are pure
 * additions. Order: tenant rows first, then surviving baseline rows.
 *
 * Pure and DB-free by construction.
 */
export function mergeShadowed<T extends Shadowable>(tenantRows: T[], baselineRows: T[]): T[] {
  const shadowedKeys = new Set(
    tenantRows.map((r) => r.baselineKey).filter((k): k is string => k != null)
  );
  const survivingBaseline = baselineRows.filter(
    (r) => r.baselineKey == null || !shadowedKeys.has(r.baselineKey)
  );
  return [...tenantRows, ...survivingBaseline];
}

/**
 * Read the caller's own rows for a reference kind, then (unless the tenant has
 * disabled this kind's baseline) the baseline rows in the baseline tenant's own
 * scope, and shadow-merge them. `read` is invoked once per scope; it must issue
 * a scoped query (it runs inside the active tenant context both times).
 */
export async function resolveHybrid<T extends Shadowable>(
  read: () => Promise<T[]>,
  opts: { baselineEnabled: boolean }
): Promise<T[]> {
  const { tenantId } = requireTenant();
  const tenantRows = await read();

  // The baseline tenant itself, or a tenant that disabled this kind, sees only
  // its own rows (no second pass).
  if (!opts.baselineEnabled || tenantId === PE_BASELINE_TENANT_ID) {
    return tenantRows;
  }

  const baselineRows = await withTenant({ tenantId: PE_BASELINE_TENANT_ID }, read);
  return mergeShadowed(tenantRows, baselineRows);
}

/**
 * Shared reference data is fail-closed for every tenant. Keep the kind
 * parameter so existing callers remain source-compatible while the stored
 * tenant preferences and preserved baseline corpus await explicit curation.
 */
export async function baselineEnabledFor(
  kind: "rates" | "vendors" | "locations" | "network"
): Promise<boolean> {
  requireTenant();
  void kind;
  return false;
}

// The read closures do NOT pin a tenantId in `where`: the scoped prisma
// extension injects the ACTIVE context's tenantId, so the same closure reads
// the caller's rows in the caller scope and the baseline's rows inside
// withTenant(PE_BASELINE_TENANT_ID). That is exactly the two-scope union.

/** Vendors visible to the tenant. Shared baseline runtime is currently disabled. */
export async function listVendors() {
  return resolveHybrid(
    () => prisma.vendor.findMany({ orderBy: [{ category: "asc" }, { name: "asc" }] }),
    { baselineEnabled: await baselineEnabledFor("vendors") }
  );
}

export async function listLocations() {
  return resolveHybrid(
    () => prisma.location.findMany({ orderBy: [{ region: "asc" }, { name: "asc" }] }),
    { baselineEnabled: await baselineEnabledFor("locations") }
  );
}

export async function listNetworkResources() {
  return resolveHybrid(
    () => prisma.networkResource.findMany({ orderBy: [{ role: "asc" }, { name: "asc" }] }),
    { baselineEnabled: await baselineEnabledFor("network") }
  );
}
