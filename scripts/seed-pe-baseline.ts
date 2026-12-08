/**
 * Seed the reserved pe_baseline tenant and a starter set of BASELINE_SEED
 * reference rows (phase 4). Idempotent: re-running upserts the tenant and each
 * keyed baseline row, so it is safe to run on every deploy.
 *
 * The baseline tenant has no membership: nobody signs in as
 * it. Its rows are shared to every tenant by lib/reference-data.ts (read inside
 * this tenant's own scope), where a tenant row shadows a baseline row by
 * baselineKey.
 *
 *   tsx scripts/seed-pe-baseline.ts
 */
import { prisma, prismaUnsafe } from "../lib/prisma";
import { withTenant } from "../lib/tenant-context";
import { PE_BASELINE_TENANT_ID, PE_BASELINE_SLUG } from "../lib/pe-baseline";

const BASELINE_VENDORS = [
  { key: "camera-house", name: "Regional Camera House", category: "camera" },
  { key: "grip-electric", name: "Grip & Electric Supply", category: "grip" },
  { key: "post-house", name: "Post & Color House", category: "post" },
];

const BASELINE_NETWORK = [
  { key: "dp", name: "Director of Photography (network)", role: "DP", dayRateCents: 120000 },
  { key: "gaffer", name: "Gaffer (network)", role: "Gaffer", dayRateCents: 85000 },
  { key: "sound-mixer", name: "Sound Mixer (network)", role: "Sound Mixer", dayRateCents: 80000 },
];

/** The declared state of the baseline tenant, minus its id. */
const BASELINE_TENANT = {
  slug: PE_BASELINE_SLUG,
  name: "PE Baseline",
  status: "ACTIVE",
} as const;

/**
 * Every upsert below spreads ONE declared-state object into both branches, so
 * `update` cannot quietly cover fewer fields than `create`. That drift is what
 * made a re-run only half-idempotent: `status`, `name`, and `origin` were set
 * on create alone, so a row that had moved stayed moved and the seed reported
 * success anyway.
 *
 * Forcing these is safe here, unlike a customer workspace, because they are
 * fixed constants for a reserved tenant nobody signs in as.
 */
export async function seedPeBaseline() {
  await prismaUnsafe.tenant.upsert({
    where: { id: PE_BASELINE_TENANT_ID },
    create: { id: PE_BASELINE_TENANT_ID, ...BASELINE_TENANT },
    update: BASELINE_TENANT,
  });

  await withTenant({ tenantId: PE_BASELINE_TENANT_ID }, async () => {
    for (const v of BASELINE_VENDORS) {
      // origin keeps these rows read-only in the reference UI and labelled
      // "Shared baseline" (app/api/production/locations/[id]/route.ts).
      const declared = { name: v.name, category: v.category, origin: "BASELINE_SEED" } as const;
      await prisma.vendor.upsert({
        where: { tenantId_baselineKey: { tenantId: PE_BASELINE_TENANT_ID, baselineKey: v.key } },
        create: { tenantId: PE_BASELINE_TENANT_ID, baselineKey: v.key, ...declared },
        update: declared,
      });
    }
    for (const n of BASELINE_NETWORK) {
      const declared = {
        name: n.name,
        role: n.role,
        dayRateCents: n.dayRateCents,
        origin: "BASELINE_SEED",
      } as const;
      await prisma.networkResource.upsert({
        where: { tenantId_baselineKey: { tenantId: PE_BASELINE_TENANT_ID, baselineKey: n.key } },
        create: { tenantId: PE_BASELINE_TENANT_ID, baselineKey: n.key, ...declared },
        update: declared,
      });
    }
  });

  console.log(
    `Seeded pe_baseline: ${BASELINE_VENDORS.length} vendors, ${BASELINE_NETWORK.length} network resources.`
  );
}

// Only run the seed when this file is the entrypoint, so a test can import
// seedPeBaseline() without executing it (same guard as provision-user.ts).
const invokedDirectly = process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/seed-pe-baseline.ts");
if (invokedDirectly) {
  seedPeBaseline()
    .then(() => prismaUnsafe.$disconnect())
    .catch(async (err) => {
      console.error(err);
      await prismaUnsafe.$disconnect();
      process.exit(1);
    });
}
