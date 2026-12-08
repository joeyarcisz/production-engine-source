/**
 * Seed: plan tiers + the founder tenant (tenant-zero).
 *
 * Run with `npm run db:seed` (wired via package.json "prisma".seed).
 *
 * Two launch-plan rules live here:
 *  - Plan limits are SEED DATA: the open Studio active-project-cap decision
 *    (§7.1) is a row edit here, never a code change.
 *  - Founder-tenant identity (GLM market, timezone, tax, numbering) is
 *    TenantConfig DATA: application code must never carry these literals.
 *
 * Uses the raw PrismaClient deliberately: seeding runs outside any tenant
 * scope (prisma/ is on the check:tenancy allowlist).
 */
import { PrismaClient } from "@prisma/client";
import {
  configuredPlanPriceId,
  PLAN_CATALOG,
} from "../lib/billing/catalog";

const prisma = new PrismaClient();

async function main() {
  // ── Plan tiers (pricing ladder, launch plan §7.1) ─────────────────────────
  // Every plan, Free and Solo included, not only the ones the site shows.
  const tiers = Object.values(PLAN_CATALOG).map((plan) => ({
    key: plan.key,
    name: plan.name,
    priceMonthlyCents: plan.monthlyCents,
    priceYearlyCents: plan.yearlyCents,
    seatLimit: plan.includedSeats,
    activeProjectLimit: plan.activeProjectLimit,
    stripePriceIdMonthly: configuredPlanPriceId(plan.key, "monthly") ?? undefined,
    stripePriceIdYearly: configuredPlanPriceId(plan.key, "yearly") ?? undefined,
  }));

  for (const tier of tiers) {
    const { key, ...rest } = tier;
    await prisma.planTier.upsert({
      where: { key },
      create: { key, ...rest },
      update: rest,
    });
  }

  // ── Founder tenant (tenant-zero) ──────────────────────────────────────────
  const slug = process.env.FOUNDER_TENANT_SLUG ?? "geared-like-a-machine";
  const name = process.env.FOUNDER_TENANT_NAME ?? "Geared Like A Machine";

  const tenant = await prisma.tenant.upsert({
    where: { slug },
    create: { slug, name, planTier: "AGENCY", status: "ACTIVE" },
    update: {},
  });

  await prisma.tenantConfig.upsert({
    where: { tenantId: tenant.id },
    create: {
      tenantId: tenant.id,
      companyName: name,
      homeMarket: "DFW",
      marketModifierKey: "dfw",
      ianaTimezone: "America/Chicago",
      salesTaxBps: 825, // 8.25% TX (data, not a code literal)
      documentNumberPrefix: "GLM",
    },
    update: {},
  });

  const email = process.env.FOUNDER_EMAIL ?? "joey@production-engine.com";
  await prisma.membership.upsert({
    where: { tenantId_email: { tenantId: tenant.id, email } },
    create: {
      tenantId: tenant.id,
      // Membership.clerkUserId holds an AuthUser id under native auth; the
      // placeholder stands in until scripts/provision-user.ts writes the real
      // one for this email.
      clerkUserId: process.env.FOUNDER_CLERK_USER_ID ?? "clerk_pending_founder",
      email,
      role: "OWNER",
    },
    update: { role: "OWNER" },
  });

  console.log(`Seeded plan tiers (${tiers.length}) and founder tenant "${slug}" (${tenant.id}).`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
