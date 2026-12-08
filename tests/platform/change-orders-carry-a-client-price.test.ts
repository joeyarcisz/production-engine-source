/**
 * A change order carries the price the client pays, and an approved one can
 * be billed.
 *
 * Walked 2026-09-06 on a $24,000 job: CO-001 was raised, submitted and
 * approved from the product, and the project value stayed $24,000, the
 * unbilled change-order pool stayed empty, and the wrap packet listed the
 * order as an approved extra with no amount. Nothing in either tree wrote
 * `ChangeOrder.clientPriceDeltaCents`, which is the only number approved
 * revenue, the unbilled pool and the invoice builder read. The billing
 * action that bills one (`change_order`) had a builder and a label but no
 * route arm, so the money could not be recovered from any screen.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { startDatabase } from "./helpers/ephemeral-db";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("the form, the create route and the edit route all carry the client price", () => {
  const wizard = read("components/admin/ChangeOrderWizard.tsx");
  assert.match(wizard, /clientPriceDeltaCents: clientPrice\.trim\(\)\s*\? Math\.round\(Number\(clientPrice\) \* 100\)\s*: undefined/);
  assert.match(wizard, /aria-label="Client price in dollars"/);
  const create = read("app/api/change-orders/route.ts");
  assert.match(create, /clientPriceDeltaCents: z\s*\.number\(\)\s*\.int\(\)/);
  assert.match(create, /clientPriceDeltaCents: body\.clientPriceDeltaCents \?\? null/);
  const edit = read("app/api/change-orders/[id]/route.ts");
  assert.match(edit, /clientPriceDeltaCents: z\s*\.number\(\)\s*\.int\(\)[\s\S]*?\.nullable\(\)\s*\.optional\(\)/);
});

test("the detail page shows the price and offers to bill an approved, unbilled order", () => {
  const page = read("app/app/production/projects/[id]/change-orders/[coId]/page.tsx");
  assert.match(page, /const canBill = data\.status === "approved" && priced && billing === "unbilled"/);
  assert.match(page, /<BillChangeOrderButton[\s\S]*?changeOrderId=\{data\.id\}/);
  const button = read("components/admin/BillChangeOrderButton.tsx");
  assert.match(button, /JSON\.stringify\(\{ action: "change_order", changeOrderId \}\)/);
  assert.match(button, /router\.push\(`\/app\/production\/projects\/\$\{projectId\}\/invoicing\/\$\{invoice\.id\}`\)/, "lands on the project invoice, not the documents page");
});

test("the billing route accepts change_order and links the order inside the invoice transaction", () => {
  const route = read("app/api/production/projects/[id]/invoices/from-action/route.ts");
  assert.match(route, /action: z\.literal\("change_order"\),\s*changeOrderId: z\.string\(\)\.trim\(\)\.min\(1\)/);
  assert.match(route, /const built = buildChangeOrderLineItems\(order\)/);
  assert.match(route, /tx\.changeOrder\.updateMany\(\{\s*where: \{\s*id: action\.changeOrderId,\s*projectId: id,\s*status: "approved",\s*OR: \[\s*\{ invoicedClientInvoiceId: null \},\s*\{ invoicedClientInvoice: \{ is: \{ status: "void" \} \} \},\s*\],\s*\},\s*data: \{ invoicedClientInvoiceId: created\.id \}/);
  assert.match(route, /if \(linked\.count === 0\) \{\s*throw new BillingActionError\(\s*"already_billed"/);
});

test("a priced, approved change order raises the project value and sits in the unbilled pool until billed", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) throw new Error("the change order price proof could not start a database; do not skip it in CI.");
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { getProjectFinancials } = await import("../../lib/project-financials");
    const { buildChangeOrderLineItems } = await import("../../lib/invoice-actions");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "co-price", name: "CO Price" } });
    const asTenant = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenant.id }, fn);
    const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: "Bluebonnet Outfitters" } });
    const contact = await prismaUnsafe.contact.create({ data: { tenantId: tenant.id, name: "Dana Ruiz" } });
    const project = await prismaUnsafe.project.create({
      data: { tenantId: tenant.id, name: "Bluebonnet Brand Film", status: "ACTIVE", clientId: client.id },
    });
    await prismaUnsafe.projectBudget.create({
      data: { tenantId: tenant.id, projectId: project.id, contractedBaseCents: 2_400_000 },
    });
    const order = await prismaUnsafe.changeOrder.create({
      data: {
        tenantId: tenant.id,
        projectId: project.id,
        number: "CO-001",
        title: "Add a 15s vertical cutdown",
        status: "draft",
        clientPriceDeltaCents: 185_000,
      },
    });

    // Draft: priced but not approved, so the project value is untouched.
    let fin = await asTenant(() => getProjectFinancials(project.id));
    assert.equal(fin.approvedRevenueCents, 2_400_000);
    assert.equal(fin.pendingRevenueCents, 0);
    assert.equal(fin.unbilledChangeOrderCount, 0);

    await prismaUnsafe.changeOrder.update({ where: { id: order.id }, data: { status: "submitted", submittedAt: new Date() } });
    fin = await asTenant(() => getProjectFinancials(project.id));
    assert.equal(fin.approvedRevenueCents, 2_400_000);
    assert.equal(fin.pendingRevenueCents, 185_000, "a submitted order is pending revenue");

    await prismaUnsafe.changeOrder.update({ where: { id: order.id }, data: { status: "approved", approvedAt: new Date() } });
    fin = await asTenant(() => getProjectFinancials(project.id));
    assert.equal(fin.approvedRevenueCents, 2_585_000, "this stayed $24,000 before");
    assert.equal(fin.unbilledChangeOrderCount, 1);
    assert.equal(fin.unbilledChangeOrderCents, 185_000);

    // The invoice builder bills exactly the client price, once.
    const approved = await prismaUnsafe.changeOrder.findUniqueOrThrow({ where: { id: order.id } });
    const built = buildChangeOrderLineItems(approved);
    assert.deepEqual(built.lineItems, [
      { description: "Change order CO-001: Add a 15s vertical cutdown", quantity: 1, unitAmountCents: 185_000 },
    ]);

    // Linking the order to a live invoice empties the pool; a voided invoice puts it back.
    const invoice = await prismaUnsafe.clientInvoice.create({
      data: { tenantId: tenant.id, number: "INV-1", projectId: project.id, contactId: contact.id, currency: "USD", subtotalCents: 185_000, taxCents: 0, totalCents: 185_000 },
    });
    await prismaUnsafe.changeOrder.update({ where: { id: order.id }, data: { invoicedClientInvoiceId: invoice.id } });
    fin = await asTenant(() => getProjectFinancials(project.id));
    assert.equal(fin.unbilledChangeOrderCount, 0);
    assert.equal(fin.approvedRevenueCents, 2_585_000, "billing does not change the project value");
    await prismaUnsafe.clientInvoice.update({ where: { id: invoice.id }, data: { status: "void", voidedAt: new Date() } });
    fin = await asTenant(() => getProjectFinancials(project.id));
    assert.equal(fin.unbilledChangeOrderCount, 1, "a voided invoice releases the order for rebilling");

    // An unpriced order is the old behaviour: approved, but worth nothing and unbillable.
    const unpriced = await prismaUnsafe.changeOrder.create({
      data: { tenantId: tenant.id, projectId: project.id, number: "CO-002", title: "No-charge swap", status: "approved", approvedAt: new Date() },
    });
    fin = await asTenant(() => getProjectFinancials(project.id));
    assert.equal(fin.approvedRevenueCents, 2_585_000);
    assert.throws(() => buildChangeOrderLineItems(unpriced), /non-positive client price delta/);
  } finally {
    await db.stop();
  }
});
