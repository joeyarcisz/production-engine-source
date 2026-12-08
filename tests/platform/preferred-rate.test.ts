import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { vendorRateCategory } from "@/lib/preferred-rate";
import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";

/**
 * The vendor page's Pricing Memory panel told the producer it was built from
 * "what you actually paid this vendor". It was reading VendorInvoice with no
 * filter on payment at all, so an invoice sitting at `pending`, one under
 * dispute, and one that had been voided outright all appeared as prices this
 * workspace had paid, dated by when the vendor billed rather than when the
 * money moved. PreferredRateHistory, the tenant-scoped cents table indexed for
 * exactly this query, had never had a row written to it by anything.
 */

const ROUTE = "app/api/vendor-invoices/[id]/payment-status/route.ts";
/** Source with comments removed, for assertions about what the code does. */
const code = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");

test("the category a rate is filed under falls back in one order", () => {
  assert.equal(vendorRateCategory({ category: "Grip" }), "Grip");
  assert.equal(
    vendorRateCategory({ category: null, vendorCategory: { name: "Camera" } }),
    "Camera",
  );
  assert.equal(vendorRateCategory({}), "Uncategorized");
  // Free text wins over the relation: it is what the vendor page shows.
  assert.equal(
    vendorRateCategory({
      category: "Grip",
      vendorCategory: { name: "Camera" },
    }),
    "Grip",
  );
});

test("the page and the payment route file rates under the same category", () => {
  // Two coalesces that drift by one fallback put every rate under a label the
  // panel never asks about.
  const page = code("app/app/vendors/[id]/page.tsx");
  assert.match(page, /vendorRateCategory\(rawVendor\)/);
  assert.match(code(ROUTE), /vendorRateCategory\(invoice\.vendor\)/);
});

test("a rate is recorded on payment and nowhere else", () => {
  const source = code(ROUTE);
  const opens = source.indexOf('if (body.data.state === "paid") {');
  const closes = source.indexOf('if (body.data.state === "voided")');
  assert.ok(
    opens > 0 && closes > opens,
    "the paid branch runs before the ledger branch",
  );
  const paidBranch = source.slice(opens, closes);
  assert.match(
    paidBranch,
    /paidRateInput\s*=\s*\{/,
    "the paid transition captures recordPaidRate's inputs inside the tx",
  );
  // One call site. A second one somewhere else in the route is a second answer
  // to what this vendor was paid.
  assert.equal(source.split("recordPaidRate(").length - 1, 1);
  // recordPaidRate validates the vendor FK through the ambient client, not
  // `tx`, so calling it inside $transaction opens a second connection while
  // the transaction holds one and hangs on a single-connection database.
  const txStart = source.indexOf("prisma.$transaction(async (tx) => {");
  // Balanced-brace scan, since the callback body has its own nested `});`
  // closings (e.g. updateMany) well before the transaction itself ends.
  let depth = 0;
  let txCloses = -1;
  for (let i = txStart; i < source.length; i++) {
    if (source[i] === "{") depth++;
    if (source[i] === "}") {
      depth--;
      if (depth === 0) {
        txCloses = i + 1;
        break;
      }
    }
  }
  assert.ok(txCloses > txStart, "the transaction callback must close");
  const txBody = source.slice(txStart, txCloses);
  assert.doesNotMatch(
    txBody,
    /recordPaidRate\(/,
    "recordPaidRate must run after the transaction commits, not inside it",
  );
  assert.match(
    source.slice(txCloses),
    /await recordPaidRate\(rateInput\)/,
    "recordPaidRate runs after the transaction above has committed",
  );
});

test("the panel no longer reads invoices", () => {
  const lib = code("lib/preferred-rate.ts");
  assert.doesNotMatch(
    lib,
    /vendorInvoice\./,
    "reading VendorInvoice here is the defect: an invoice is not a payment",
  );
  assert.match(lib, /prisma\.preferredRateHistory\.findMany/);
  const panel = code("components/admin/PreferredRatesList.tsx");
  assert.match(panel, /formatCents\(rate\.rateCents/);
});

test("the write is guarded on the state the request read", () => {
  const source = code(ROUTE);
  // Two concurrent PATCHes both pass canTransitionVendorPayment on the same
  // observed state; only one may land.
  assert.match(
    source,
    /updateMany\(\{\s*where: \{ vendorInvoiceId: id, state: current\.state \}/,
  );
  assert.match(source, /if \(transitioned\.count === 0\) return null;/);
  assert.match(source, /status: 409/);
  assert.doesNotMatch(
    source,
    /vendorPaymentStatus\.update\(/,
    "an unguarded update is what let both writers through",
  );
});

test("an already-paid row keeps the date it was paid", () => {
  // `paid` is terminal, and canTransitionVendorPayment admits from === to, so a
  // re-submitted mark-paid used to stamp the payment date with the second click.
  assert.match(code(ROUTE), /const paidAt = current\.paidAt \?\? now;/);
});

test("the invoice is the identity of the payment", () => {
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  const model = schema.slice(
    schema.indexOf("model PreferredRateHistory"),
    schema.indexOf("model PreferredRateHistory") + 900,
  );
  assert.match(model, /@@unique\(\[tenantId, sourceInvoiceId\]\)/);
  assert.match(code("lib/preferred-rate.ts"), /preferredRateHistory\.upsert/);
});

test("the backfill only carries payments that really happened", () => {
  const sql = readFileSync(
    "prisma/migrations/20260825000000_preferred_rate_history/migration.sql",
    "utf8",
  );
  assert.match(sql, /CREATE UNIQUE INDEX/);
  assert.match(sql, /ps\."state" = 'paid'/);
  // A state set without a date is not a date to invent.
  assert.match(sql, /ps\."paidAt" IS NOT NULL/);
  assert.match(sql, /ON CONFLICT \("tenantId", "sourceInvoiceId"\) DO NOTHING/);
  // Same fallback chain as vendorRateCategory().
  assert.match(sql, /COALESCE\(v\."category", vc\."name", 'Uncategorized'\)/);
});

test("paid rates round-trip, dedupe on replay, and stay in their workspace", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip(
      "no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)",
    );
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma } = await import("../../lib/prisma");
    const { recordPaidRate, getPreferredRates } =
      await import("../../lib/preferred-rate");

    const a = await prisma.tenant.create({
      data: { slug: "rate-a", name: "Tenant A" },
    });
    const b = await prisma.tenant.create({
      data: { slug: "rate-b", name: "Tenant B" },
    });
    const asA = <T>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: a.id }, fn);
    const asB = <T>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: b.id }, fn);

    const vendorA = await asA(() =>
      prisma.vendor.create({
        data: { tenantId: a.id, name: "Olympic Grip", category: "Grip" },
      }),
    );
    const vendorB = await asB(() =>
      prisma.vendor.create({
        data: { tenantId: b.id, name: "Olympic Grip", category: "Grip" },
      }),
    );

    const paidAt = new Date("2026-08-01T17:00:00.000Z");
    const rate = {
      vendorId: vendorA.id,
      category: "Grip",
      rateCents: 124_750,
      currency: "USD",
      paidAt,
      sourceInvoiceId: "invoice-1",
    };
    await asA(() => recordPaidRate(rate));

    const first = await asA(() =>
      getPreferredRates({ vendorId: vendorA.id, category: "Grip", limit: 5 }),
    );
    assert.equal(first.length, 1);
    assert.equal(first[0].rateCents, 124_750, "integer cents, not dollars");
    assert.equal(first[0].paidAt.toISOString(), paidAt.toISOString());

    // The replay a double-submitted "mark paid" produces.
    await asA(() => recordPaidRate({ ...rate, paidAt }));
    const replayed = await asA(() =>
      getPreferredRates({ vendorId: vendorA.id, category: "Grip", limit: 5 }),
    );
    assert.equal(
      replayed.length,
      1,
      "one invoice is one paid rate, however many times it is sent",
    );

    // A different invoice for the same vendor is a second rate, newest first.
    await asA(() =>
      recordPaidRate({
        ...rate,
        rateCents: 98_000,
        paidAt: new Date("2026-08-05T17:00:00.000Z"),
        sourceInvoiceId: "invoice-2",
      }),
    );
    const both = await asA(() =>
      getPreferredRates({ vendorId: vendorA.id, category: "Grip", limit: 5 }),
    );
    assert.deepEqual(
      both.map((row) => row.rateCents),
      [98_000, 124_750],
    );

    // Recategorising the vendor must not hide what they were paid. The row keeps
    // the category the work was done under and the panel labels it.
    await asA(() =>
      prisma.vendor.updateMany({
        where: { id: vendorA.id },
        data: { category: "Lighting" },
      }),
    );
    const afterRename = await asA(() =>
      getPreferredRates({
        vendorId: vendorA.id,
        category: "Lighting",
        limit: 5,
      }),
    );
    assert.equal(afterRename.length, 2, "history survives a category rename");
    assert.equal(afterRename[0].category, "Grip");

    // Same invoice id in a neighbouring workspace: its own row, invisible here.
    await asB(() =>
      recordPaidRate({ ...rate, vendorId: vendorB.id, rateCents: 1 }),
    );
    const neighbour = await asB(() =>
      getPreferredRates({ vendorId: vendorB.id, category: "Grip", limit: 5 }),
    );
    assert.deepEqual(
      neighbour.map((row) => row.rateCents),
      [1],
    );
    const stillA = await asA(() =>
      getPreferredRates({
        vendorId: vendorA.id,
        category: "Lighting",
        limit: 5,
      }),
    );
    assert.equal(stillA.length, 2);

    // A vendor id from the neighbouring workspace. The scoping extension stamps
    // this row's tenantId but never looks inside the payload, so without the
    // guard the rate attaches to their Vendor and reads back through any
    // include on it.
    await assert.rejects(
      () =>
        asA(() =>
          recordPaidRate({
            ...rate,
            vendorId: vendorB.id,
            sourceInvoiceId: "invoice-3",
          }),
        ),
      /not found in this workspace/,
    );
    const unchanged = await asA(() =>
      getPreferredRates({
        vendorId: vendorA.id,
        category: "Lighting",
        limit: 5,
      }),
    );
    assert.equal(unchanged.length, 2, "the refused write recorded nothing");
  } finally {
    // The socket server holds the event loop open; without this the file never
    // exits and the suite looks hung rather than failed.
    try {
      const { prismaUnsafe } = await import("../../lib/prisma");
      await prismaUnsafe.$disconnect();
    } catch {
      // failure-honesty: silent because the client never came up. There is
      // nothing to disconnect, and the assertion that already failed is the
      // report; a teardown error on top of it would bury the real one.
    }
    await db.stop();
  }
});
