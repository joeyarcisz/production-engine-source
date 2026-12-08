import assert from "node:assert/strict";
import test, { after, before } from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";
import {
  ADMIN_PATHS,
  GATED_PATHS,
  SHARED_PATHS,
  decidePathAccess,
  resolveSection,
} from "../../lib/section-permissions";
import { ON_SET_PROJECT_STATUSES, pickOnSetProject } from "../../lib/on-set";

/**
 * The on-set page (app/app/on-set/page.tsx): a phone-first shortcut to snap a
 * receipt and act on vendor invoices waiting for a payment decision.
 *
 * Two things are pinned here. First, lib/on-set.ts's waiting-list query,
 * against a real database: it must exclude paid and voided invoices, an
 * invoice on a deleted or non-active project, and an invoice belonging to a
 * different tenant, and it must report the true overflow count rather than
 * silently truncating. Second, the section-permissions shape the page needed:
 * `/app/on-set` classified `production` (the receipt half is native to that
 * section already), and the one write the invoice list makes into
 * `financials`, advancing a payment, reachable from a `production` grant
 * through SHARED_PATHS rather than a 403.
 */

let db: Awaited<ReturnType<typeof startDatabase>>;
before(async () => {
  db = await startDatabase();
  if (db) {
    process.env.POSTGRES_PRISMA_URL = db.url;
    process.env.POSTGRES_URL_NON_POOLING = db.url;
  }
});
after(async () => {
  await db?.stop();
});

test("on-set: /app/on-set is classified `production`", () => {
  const resolution = resolveSection("/app/on-set");
  assert.equal(resolution.kind, "gated");
  assert.equal(resolution.kind === "gated" && resolution.section, "production");
});

test("on-set: a `production`-only member can open the page and advance a vendor payment", () => {
  const holder = { role: "MEMBER", sections: ["production"] as const };
  assert.equal(decidePathAccess("/app/on-set", holder).allow, true);
  assert.equal(
    decidePathAccess(
      "/api/vendor-invoices/inv_1/payment-status",
      holder,
      "POST",
    ).allow,
    true,
    "the SHARED_PATHS entry beside /api/vendor-invoices/*/payment-status must let a production grant reach it",
  );
});

test("on-set: a member with neither section is refused both", () => {
  const holder = { role: "MEMBER", sections: [] as const };
  assert.equal(decidePathAccess("/app/on-set", holder).allow, false);
  assert.equal(
    decidePathAccess("/api/vendor-invoices/inv_1/payment-status", holder, "POST").allow,
    false,
  );
});

test("on-set: the payment-status SHARED_PATHS entry names its method and reason", () => {
  const entry = SHARED_PATHS.find(
    (row) => row.prefix === "/api/vendor-invoices/*/payment-status",
  );
  assert.ok(entry, "expected a SHARED_PATHS row for the payment-status route");
  assert.deepEqual(entry?.methods, ["POST"]);
  assert.ok(entry && entry.sections.includes("production"));
  assert.ok(entry && entry.reason.trim().length > 10);
});

test("on-set: no ADMIN_PATHS entry claims /app/on-set (it must stay open to a plain member)", () => {
  // The page-fetch scan skips any page ADMIN_PATHS already refuses to a
  // member, which would silently hide a real mismatch here. Pinning that
  // this page carries no such entry is what keeps that skip from applying.
  const claims = ADMIN_PATHS.filter(
    (entry) => entry.prefix === "/app/on-set" || entry.prefix.startsWith("/app/on-set/"),
  );
  assert.equal(claims.length, 0);
});

test("on-set: GATED_PATHS carries exactly one row for /app/on-set", () => {
  const rows = GATED_PATHS.filter((entry) => entry.prefix === "/app/on-set");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].section, "production");
});

test("on-set waiting list: excludes paid, voided, a deleted project, a non-active project, another tenant, and reports the true overflow count", async (t) => {
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }

  const { prismaUnsafe } = await import("../../lib/prisma");
  const { getWaitingOnYouInvoices } = await import("../../lib/on-set");
  // Same shape as tests/platform/vendor-invoice-actualization.test.ts's
  // SyncTx: the raw test client and the app's tenant-extended client are
  // different extension types that are otherwise not assignable to each
  // other, and the function only touches the one delegate both expose.
  type WaitingClient = Parameters<typeof getWaitingOnYouInvoices>[0];
  const client = prismaUnsafe as unknown as WaitingClient;

  const tenantA = await prismaUnsafe.tenant.create({
    data: { slug: "on-set-a", name: "Tenant A" },
  });
  const tenantB = await prismaUnsafe.tenant.create({
    data: { slug: "on-set-b", name: "Tenant B" },
  });

  async function makeInvoice(
    tenantId: string,
    opts: {
      projectStatus?: "ACTIVE" | "COMPLETE" | "production" | "closed";
      projectDeletedAt?: Date | null;
      state?: "pending" | "scheduled" | "paid" | "disputed" | "voided";
      dueDate?: Date | null;
      vendorName?: string;
    } = {},
  ) {
    const suffix = Math.random().toString(36).slice(2, 8);
    const clientRow = await prismaUnsafe.client.create({
      data: { tenantId, name: `${tenantId} client ${suffix}` },
    });
    const project = await prismaUnsafe.project.create({
      data: {
        tenantId,
        clientId: clientRow.id,
        name: `${tenantId} project ${suffix}`,
        status: opts.projectStatus ?? "ACTIVE",
        deletedAt: opts.projectDeletedAt ?? null,
      },
    });
    const vendor = await prismaUnsafe.vendor.create({
      data: { tenantId, name: opts.vendorName ?? "Grip Truck Co" },
    });
    const commitment = await prismaUnsafe.vendorCommitment.create({
      data: { tenantId, vendorId: vendor.id, projectId: project.id, description: "Grip package" },
    });
    const po = await prismaUnsafe.purchaseOrder.create({
      data: {
        tenantId,
        commitmentId: commitment.id,
        projectId: project.id,
        number: `PO-${Math.random().toString(36).slice(2, 8)}`,
        amountCents: 100_000,
      },
    });
    const invoice = await prismaUnsafe.vendorInvoice.create({
      data: {
        tenantId,
        purchaseOrderId: po.id,
        vendorId: vendor.id,
        invoiceNumber: `INV-${Math.random().toString(36).slice(2, 8)}`,
        invoiceDate: new Date("2026-09-01"),
        dueDate: opts.dueDate ?? null,
        amountCents: 50_000,
      },
    });
    await prismaUnsafe.vendorPaymentStatus.create({
      data: { tenantId, vendorInvoiceId: invoice.id, state: opts.state ?? "pending" },
    });
    return { invoice, project, vendor };
  }

  // Waiting: pending, no due date, on a job that is shooting.
  const waiting1 = await makeInvoice(tenantA.id, { vendorName: "No Due Date Co", projectStatus: "production" });
  // Waiting: scheduled, due soon (more urgent than waiting1).
  const waiting2 = await makeInvoice(tenantA.id, {
    state: "scheduled",
    dueDate: new Date(Date.now() + 2 * 86_400_000),
    vendorName: "Due Soon Co",
  });
  // Waiting: disputed, due later than waiting2.
  const waiting3 = await makeInvoice(tenantA.id, {
    state: "disputed",
    dueDate: new Date(Date.now() + 10 * 86_400_000),
    vendorName: "Due Later Co",
  });
  // Excluded: paid.
  await makeInvoice(tenantA.id, { state: "paid" });
  // Excluded: voided.
  await makeInvoice(tenantA.id, { state: "voided" });
  // Excluded: project soft-deleted.
  await makeInvoice(tenantA.id, { projectDeletedAt: new Date() });
  // Excluded: project finished, in either vocabulary.
  await makeInvoice(tenantA.id, { projectStatus: "COMPLETE" });
  await makeInvoice(tenantA.id, { projectStatus: "closed" });
  // Excluded: another tenant entirely.
  await makeInvoice(tenantB.id);

  const result = await getWaitingOnYouInvoices(client, tenantA.id, 2);

  assert.equal(result.count, 3, "three invoices on tenant A are actually waiting");
  assert.equal(result.invoices.length, 2, "the window is capped at 2");
  // Soonest due first: waiting2 (2 days out) before waiting3 (10 days out).
  // waiting1 has no due date and sorts last, so it is the one left off the
  // capped window.
  assert.deepEqual(
    result.invoices.map((row) => row.id),
    [waiting2.invoice.id, waiting3.invoice.id],
  );
  assert.ok(!result.invoices.some((row) => row.id === waiting1.invoice.id));

  const uncapped = await getWaitingOnYouInvoices(client, tenantA.id, 20);
  assert.equal(uncapped.invoices.length, 3);
  assert.equal(uncapped.count, 3, "count must not just be the length of the capped read");

  const tenantBResult = await getWaitingOnYouInvoices(client, tenantB.id, 20);
  assert.equal(
    tenantBResult.count,
    1,
    "tenant B's own invoice is unpaid and pending, so it counts for B, and never leaked into A's count of 3 above",
  );
});

test("on-set: opens on the job asked for, else the one shooting today, else the most recent", () => {
  const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
  const now = day("2026-09-24");
  const prep = { id: "prep", status: "pre_production" as const, startDate: day("2026-09-20"), endDate: day("2026-09-30") };
  const shoot = { id: "shoot", status: "production" as const, startDate: day("2026-09-23"), endDate: day("2026-09-25") };
  const later = { id: "later", status: "production" as const, startDate: day("2026-10-10"), endDate: day("2026-10-12") };
  const undated = { id: "undated", status: "ACTIVE" as const, startDate: null, endDate: null };

  assert.equal(pickOnSetProject([undated, prep, shoot], "prep", now)?.id, "prep", "the job asked for wins");
  assert.equal(pickOnSetProject([undated, prep, shoot], "gone", now)?.id, "shoot", "an unknown id falls through");
  assert.equal(pickOnSetProject([undated, prep, shoot], undefined, now)?.id, "shoot", "shooting today beats prepping today");
  assert.equal(pickOnSetProject([undated, prep], undefined, now)?.id, "prep", "any job dated today beats an undated one");
  assert.equal(pickOnSetProject([undated, later], undefined, now)?.id, "later", "a job in production beats one that is not");
  assert.equal(pickOnSetProject([undated], undefined, now)?.id, "undated");
  assert.equal(pickOnSetProject([], undefined, now), null);
  assert.deepEqual([...ON_SET_PROJECT_STATUSES].sort(), ["ACTIVE", "post_production", "pre_production", "production", "wrap"]);
});
