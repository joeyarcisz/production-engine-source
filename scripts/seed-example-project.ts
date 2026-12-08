/**
 * CLI for the guided example project. The fixture itself lives in
 * lib/example-project-seed.ts, so the seeding code runs under the same tenant
 * scoping and the same `npm run check:tenancy` rules as the application path
 * that calls it during self-serve signup.
 *
 * Usage:
 *   npm run seed:example-project -- --tenant pe-demo
 *   npm run seed:example-project -- --tenant pe-demo --calendar-only
 *
 * Idempotent: it upserts deterministic, tenant-namespaced `pe-example-*`
 * records, never guesses a tenant, and never removes existing data. It is also
 * the REPAIR command, if the follow-on seed in lib/signup/service.ts fails,
 * running this against the workspace's slug finishes the job.
 *
 * `--calendar-only` refreshes just lib/example-calendar-seed.ts's Calendar
 * holds, dated relative to when it runs, without touching the rest of the
 * walkthrough. That is how a workspace's Calendar gets re-dated later without
 * re-running the whole fixture. Useful on a workspace that never held the
 * Northstar walkthrough at all, such as the production demo tenant.
 */
import { PrismaClient } from "@prisma/client";

import {
  seedExampleCalendarHoldsForTenant,
  seedExampleProjectForTenant,
} from "../lib/example-project-seed";

function tenantSlugFromArgs(): string {
  const index = process.argv.indexOf("--tenant");
  const slug = index >= 0 ? process.argv[index + 1] : process.env.EXAMPLE_PROJECT_TENANT_SLUG;
  if (!slug?.trim()) {
    throw new Error("Missing exact target tenant. Pass --tenant <slug> or set EXAMPLE_PROJECT_TENANT_SLUG.");
  }
  return slug.trim();
}

function calendarOnlyFromArgs(): boolean {
  return process.argv.includes("--calendar-only");
}

/** Resolve a tenant SLUG to its id. `Tenant` is a root model with no
 * tenantId, so this lookup needs no scope; everything after it runs inside
 * the tenant's scope. */
async function resolveTenantId(tenantSlug: string, prisma: PrismaClient): Promise<string> {
  const tenant = await prisma.tenant.findUnique({
    where: { slug: tenantSlug },
    select: { id: true },
  });
  if (!tenant) throw new Error(`Tenant not found: ${tenantSlug}`);
  return tenant.id;
}

/**
 * Seed by tenant SLUG, which is what a human at a terminal knows.
 */
export async function seedExampleProject(
  tenantSlug: string,
  prisma: PrismaClient = new PrismaClient(),
): Promise<string> {
  const tenantId = await resolveTenantId(tenantSlug, prisma);
  return seedExampleProjectForTenant(tenantId);
}

/** `--calendar-only`: refresh just the Calendar's example holds. */
export async function seedExampleCalendarOnly(
  tenantSlug: string,
  prisma: PrismaClient = new PrismaClient(),
): Promise<void> {
  const tenantId = await resolveTenantId(tenantSlug, prisma);
  await seedExampleCalendarHoldsForTenant(tenantId);
}

if (process.argv[1]?.endsWith("scripts/seed-example-project.ts")) {
  const client = new PrismaClient();
  const slug = tenantSlugFromArgs();
  const run = calendarOnlyFromArgs()
    ? seedExampleCalendarOnly(slug, client).then(() => {
        console.log(`Refreshed example Calendar holds for tenant "${slug}".`);
      })
    : seedExampleProject(slug, client).then((projectId) => {
        console.log(`Seeded guided example project for tenant "${slug}".`);
        console.log(`/app/production/projects/${projectId}/guide`);
      });
  run
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(() => client.$disconnect());
}
