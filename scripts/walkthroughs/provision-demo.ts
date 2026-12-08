/**
 * Local-only: provisions the demo workspace the walkthrough videos are
 * recorded in, seeds the Northstar example job into it, and writes a session
 * token for the recorder. Refuses to run against anything but localhost.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { provisionUser } from "../provision-user";
import { prisma } from "../../lib/prisma";
import { withTenant } from "../../lib/tenant-context";
import { issueSession } from "../../lib/session-registry";
import { PLAN_CATALOG } from "../../lib/billing/catalog";
import {
  seedExampleCalendarHoldsForTenant,
  seedExampleProjectForTenant,
} from "../../lib/example-project-seed";

/*
 * A small, obviously fictional rate catalog so the rate catalog walkthrough
 * has something to show. Round numbers on purpose: these are not anyone's
 * real rates and must never be. Re-runs replace the same rows.
 */
const DEMO_RATE_SOURCE = "Walkthrough demo";
const DEMO_RATES = [
  // Named exactly as the starter catalog names them, so each one counts as
  // priced and drops off the "Not priced yet" list.
  { name: "Directing", department: "Above the Line", category: "ABOVE_THE_LINE", rateType: "DAY", rate: 2500 },
  { name: "Producing", department: "Above the Line", category: "ABOVE_THE_LINE", rateType: "DAY", rate: 900 },
  { name: "Director of Photography (DP)", department: "Camera", category: "CREW", rateType: "DAY", rate: 1500 },
  { name: "1st Assistant Camera", department: "Camera", category: "CREW", rateType: "DAY", rate: 650 },
  { name: "Gaffer", department: "Electric", category: "CREW", rateType: "DAY", rate: 700 },
  { name: "Key Grip", department: "Grip", category: "CREW", rateType: "DAY", rate: 650 },
  { name: "Camera Package", department: "Camera", category: "GEAR", rateType: "DAY", rate: 1200 },
  { name: "Lighting Package", department: "Electric", category: "GEAR", rateType: "DAY", rate: 900 },
  { name: "Editing", department: "Post", category: "EDITORIAL", rateType: "HOUR", rate: 95 },
] as const;

async function seedDemoRates(tenantId: string) {
  await withTenant({ tenantId }, async () => {
    await prisma.catalogItem.deleteMany({ where: { tenantId, source: DEMO_RATE_SOURCE } });
    await prisma.catalogItem.createMany({
      data: DEMO_RATES.map((r, i) => ({
        tenantId,
        name: r.name,
        department: r.department,
        category: r.category,
        rateType: r.rateType,
        baseRateCents: r.rate * 100,
        billRateCents: r.rate * 100,
        sortOrder: i,
        source: DEMO_RATE_SOURCE,
      })),
    });
  });
}

/*
 * Walkthroughs create real records (the Money one bills the Northstar job and
 * records the payment), and the final-balance invoice can only be made once.
 * Clearing what earlier takes created lets every take start from the seed.
 */
async function clearEarlierTakes(tenantId: string) {
  await withTenant({ tenantId }, async () => {
    const invoices = await prisma.clientInvoice.findMany({
      where: { tenantId, number: { not: "DEMO-INV-001" } },
      select: { id: true },
    });
    const ids = invoices.map((i) => i.id);
    if (ids.length === 0) return;
    // Reversals point at the receipt they undo, so they go first.
    await prisma.clientInvoicePayment.deleteMany({
      where: { tenantId, invoiceId: { in: ids }, kind: { not: "RECEIPT" } },
    });
    await prisma.clientInvoicePayment.deleteMany({ where: { tenantId, invoiceId: { in: ids } } });
    await prisma.revenueLedgerEntry.deleteMany({
      where: { tenantId, sourceType: "client_invoice", sourceId: { in: ids } },
    });
    await prisma.clientInvoice.deleteMany({ where: { tenantId, id: { in: ids } } });
    console.log(`cleared ${ids.length} invoice(s) from earlier takes`);
  });
}

async function main() {
  const url = process.env.POSTGRES_PRISMA_URL ?? "";
  if (!/@(127\.0\.0\.1|localhost)[:/]/.test(url)) {
    throw new Error("Refusing: POSTGRES_PRISMA_URL must be a local database.");
  }
  // Each walkthrough can record in its own fresh copy of the workspace
  // (pass a slug), so nothing one take creates shows up in the next.
  const tenantSlug = process.argv[2] ?? "northstar-pictures";
  // The Studio plan's five seats leave room to invite someone on camera; a
  // fresh local database has no plan rows, which would cap it at one seat.
  for (const plan of Object.values(PLAN_CATALOG)) {
    const row = {
      name: plan.name,
      priceMonthlyCents: plan.monthlyCents,
      priceYearlyCents: plan.yearlyCents,
      seatLimit: plan.includedSeats,
      activeProjectLimit: plan.activeProjectLimit,
    };
    await prisma.planTier.upsert({ where: { key: plan.key }, create: { key: plan.key, ...row }, update: row });
  }
  const user = await provisionUser({
    email: "demo@northstar-pictures.test",
    tenantSlug,
    tenantName: "Northstar Pictures",
    name: "Sam Rivera",
    role: "OWNER",
    billingStatus: "ACTIVE",
    planTier: "PRODUCTION",
  });
  // Signup derives the estimate and invoice prefix from the slug, which here
  // carries a take id; show a short prefix like a real studio's instead. Set
  // the time zone the way a Dallas studio would in workspace settings, or
  // times recorded on screen read back in UTC.
  await withTenant({ tenantId: user.tenantId }, () =>
    prisma.tenantConfig.update({
      where: { tenantId: user.tenantId },
      data: { documentNumberPrefix: "NSP", ianaTimezone: "America/Chicago" },
    }),
  );
  await clearEarlierTakes(user.tenantId);
  await seedExampleProjectForTenant(user.tenantId);
  await seedExampleCalendarHoldsForTenant(user.tenantId);
  await seedDemoRates(user.tenantId);
  const auth = await prisma.authUser.findFirstOrThrow({
    where: { email: user.email },
    select: { tokenVersion: true },
  });
  const { token } = await issueSession({
    tenantId: user.tenantId,
    userId: user.userId,
    email: user.email,
    tokenVersion: auth.tokenVersion,
    headers: null,
  });
  mkdirSync(".e2e", { recursive: true });
  writeFileSync(".e2e/walk-session.json", JSON.stringify({ token, ...user, password: undefined }, null, 2));
  console.log("demo workspace ready:", user.tenantSlug);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
