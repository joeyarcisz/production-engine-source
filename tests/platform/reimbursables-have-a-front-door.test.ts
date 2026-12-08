import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  buildReimbursementLineItems,
  reimbursableBilledCents,
} from "@/lib/invoice-actions";

/**
 * Nothing in this product could record a reimbursable expense.
 *
 * POST /api/production/projects/[id]/reimbursables was written, validated and
 * tenant-scoped, with no caller. `ReimbursableExpense` could only be created
 * by hand in the database.
 *
 * The consequence was visible on the invoicing screen and read as a bug in the
 * invoicing rather than a missing form: `invoiceActionAvailability` offers a
 * "reimbursement" invoice and refused it with "No unbilled reimbursable
 * expenses" on every project that has ever existed, and the financial
 * summary's `unbilledReimbursableCents` could only be zero. Billing a client
 * back for parking, a permit fee or a courier is ordinary production work.
 */

const PANEL = readFileSync(
  "components/admin/finance/ReimbursablesPanel.tsx",
  "utf8",
);
const PAGE = readFileSync(
  "app/app/production/projects/[id]/invoicing/page.tsx",
  "utf8",
);

test("the create route now has a caller on the page that needs it", () => {
  const route = readFileSync(
    "app/api/production/projects/[id]/reimbursables/route.ts",
    "utf8",
  );
  assert.match(route, /export const POST\b/);
  assert.match(PANEL, /method: "POST"/);
  assert.match(
    PANEL,
    /`\/api\/production\/projects\/\$\{projectId\}\/reimbursables`/,
  );
  assert.match(PAGE, /<ReimbursablesPanel/);
});

test("the panel's total and the invoice line agree on what markup does", () => {
  // Two definitions of "billed amount" is how a panel and the invoice it
  // produces end up disagreeing about the same expense.
  assert.equal(reimbursableBilledCents(10_000, null), 10_000);
  assert.equal(reimbursableBilledCents(10_000, 15), 11_500);
  assert.equal(reimbursableBilledCents(3_333, 15), 3_833);

  const { lineItems } = buildReimbursementLineItems([
    { id: "r1", description: "Parking", amountCents: 3_333, markupPercent: 15 },
  ]);
  assert.equal(
    lineItems[0].unitAmountCents,
    reimbursableBilledCents(3_333, 15),
    "the builder and the panel must round the same way",
  );
  assert.match(PANEL, /reimbursableBilledCents\(row\.amountCents, row\.markupPercent\)/);
});

test("the unbilled total counts only what has not been invoiced", () => {
  // ReimbursableExpense.invoicedClientInvoiceId is what marks an expense as
  // billed; counting billed rows would overstate what is still owed.
  assert.match(PANEL, /row\.invoiceNumber === null/);
  assert.match(PAGE, /invoicedClientInvoice: \{ select: \{ number: true \} \}/);
});

test("soft-deleted expenses are not listed", () => {
  assert.match(PAGE, /deletedAt: null/);
});

test("the amount goes over the wire as cents", () => {
  // The route takes amountCents as a positive integer; the repo's money
  // contract is dollars in the input, cents in the request.
  assert.match(PANEL, /dollarsToCents/);
  assert.match(PANEL, /MONEY_INPUT_PROPS/);
  assert.match(PANEL, /amountCents,/);
  assert.match(PANEL, /if \(amountCents <= 0\)/);
});

test("a date-only input is sent the way the route parses it", () => {
  // createSchema wants z.string().datetime({ offset: true }); a bare
  // YYYY-MM-DD comes back as the zod message.
  assert.match(PANEL, /`\$\{incurredAt\}T00:00:00\.000Z`/);
});

test("failures are reported, not swallowed", () => {
  assert.match(PANEL, /failure\.error \?\?/);
  assert.match(PANEL, /role="alert"/);
});

test("fixture money does not reach the unbilled claim", () => {
  // SYNTHETIC_MONEY_RULE: an aggregate is a claim about the producer's
  // business, and the guided example is not their business. Every row on this
  // panel belongs to one project, so it is all or nothing: the total is zero
  // on the example project and the rows stay listed under the tag.
  assert.match(PANEL, /sumRealProjectCents/);
  assert.match(PANEL, /isSyntheticMoneyProject\(project\)/);
  assert.match(PANEL, /EXAMPLE_ROW_LABEL/);
  assert.match(PAGE, /isExample: true/);
});
