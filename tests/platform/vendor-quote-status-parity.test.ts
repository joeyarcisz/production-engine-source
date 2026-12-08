import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

const read = (path: string) => readFileSync(path, "utf8");

test("vendor quote status sources expose the exact donor lifecycle", () => {
  const schema = read("prisma/schema.prisma");
  const status = read("app/api/vendor-quotes/[id]/status/route.ts");
  const convert = read("app/api/vendor-quotes/[id]/convert/route.ts");
  const helper = read("lib/vendor-quote-lifecycle.ts");
  const expire = read("app/api/vendor-quotes/[id]/expire/route.ts");
  const actions = read("components/vendors/QuoteActions.tsx");
  const migration = read(
    "prisma/migrations/20260915000000_vendor_quote_status_parity/migration.sql",
  );

  assert.match(
    schema,
    /enum VendorQuoteStatus \{\s+draft\s+open\s+accepted\s+rejected\s+expired\s+converted\s+\}/,
  );
  assert.doesNotMatch(schema, /enum VendorQuoteStatus \{[^}]*\bRECEIVED\b/);
  assert.match(status, /authorizeRequest\(\{ adminOnly: true \}\)/);
  assert.match(status, /z\.enum\(\["open", "accepted", "rejected"\]\)/);
  assert.match(status, /transitionVendorQuote\(id, body\.status\)/);
  assert.match(convert, /convertVendorQuote\(id\)/);
  assert.match(helper, /canTransitionQuote\(quote\.status, "converted"\)/);
  assert.match(helper, /await syncCommitmentSupersession\(/);
  assert.match(expire, /canTransitionQuote\(quote\.status, "expired"\)/);
  assert.match(actions, /\/api\/vendor-quotes\/\$\{quoteId\}\/status/);
  assert.match(migration, /WHEN 'RECEIVED' THEN 'open'/);
});

test("vendor quote status transitions are tenant isolated and terminal", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { convertVendorQuote, transitionVendorQuote } = await import(
      "../../lib/vendor-quote-lifecycle"
    );

    const tenantA = await prismaUnsafe.tenant.create({
      data: { slug: "quote-status-a", name: "Quote Status A" },
    });
    const tenantB = await prismaUnsafe.tenant.create({
      data: { slug: "quote-status-b", name: "Quote Status B" },
    });
    const vendorA = await prismaUnsafe.vendor.create({
      data: { tenantId: tenantA.id, name: "Vendor A", category: "Camera" },
    });
    const vendorB = await prismaUnsafe.vendor.create({
      data: { tenantId: tenantB.id, name: "Vendor B", category: "Grip" },
    });
    const clientA = await prismaUnsafe.client.create({
      data: { tenantId: tenantA.id, name: "Client A" },
    });
    const projectA = await prismaUnsafe.project.create({
      data: { tenantId: tenantA.id, clientId: clientA.id, name: "Project A" },
    });
    const quoteA = await prismaUnsafe.vendorQuote.create({
      data: { tenantId: tenantA.id, vendorId: vendorA.id, status: "draft" },
    });
    const quoteB = await prismaUnsafe.vendorQuote.create({
      data: { tenantId: tenantB.id, vendorId: vendorB.id, status: "draft" },
    });
    const accepted = await prismaUnsafe.vendorQuote.create({
      data: {
        tenantId: tenantA.id,
        vendorId: vendorA.id,
        projectId: projectA.id,
        status: "accepted",
        quoteNumber: "VQ-1",
        totalCents: 225_500,
      },
    });
    const asA = <T>(fn: () => Promise<T>) =>
      withTenant({ tenantId: tenantA.id, writable: true }, fn);

    assert.equal((await asA(() => transitionVendorQuote(quoteB.id, "open"))).outcome, "not_found");
    assert.equal((await asA(() => transitionVendorQuote(quoteA.id, "accepted"))).outcome, "invalid");
    assert.equal((await asA(() => transitionVendorQuote(quoteA.id, "open"))).outcome, "updated");
    assert.equal((await asA(() => transitionVendorQuote(quoteA.id, "accepted"))).outcome, "updated");
    assert.equal((await asA(() => transitionVendorQuote(quoteA.id, "rejected"))).outcome, "invalid");
    const conversion = await asA(() => convertVendorQuote(accepted.id));
    assert.equal(conversion.outcome, "converted");
    assert.equal(conversion.outcome === "converted" && conversion.commitment.rateCents, 225_500);
    assert.equal(
      await prismaUnsafe.commitmentLedgerEntry.count({
        where: {
          tenantId: tenantA.id,
          sourceType: "vendor_commitment",
          sourceId:
            conversion.outcome === "converted" ? conversion.commitment.id : "missing",
          voidedAt: null,
        },
      }),
      1,
    );
    assert.equal((await asA(() => convertVendorQuote(accepted.id))).outcome, "invalid");
    assert.equal(
      (await prismaUnsafe.vendorQuote.findUniqueOrThrow({ where: { id: quoteB.id } })).status,
      "draft",
    );
  } finally {
    await db.stop();
  }
});
