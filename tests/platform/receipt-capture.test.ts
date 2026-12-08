import assert from "node:assert/strict";
import test, { after, before } from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";
import {
  clampReceiptDraft,
  extractReceipt,
  type ReceiptBudgetLineOption,
  type RawReceiptExtraction,
} from "../../lib/receipt-extraction";

// One database for the whole file (lib/prisma caches its client on first
// import, so a second startDatabase() here would leave that client pointed
// at a stopped server), the same convention
// tests/platform/vendor-invoice-actualization.test.ts keeps.
type SyncTx = Parameters<
  typeof import("../../lib/receipt-actualization").syncReceiptActualization
>[0];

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

// ── Extraction: schema/clamping with a stubbed model ──

const BUDGET_LINES: ReceiptBudgetLineOption[] = [
  { id: "line-1", category: "Grip", description: "Grip package" },
  { id: "line-2", category: "Post", description: "Editor day rate" },
];

function rawExtraction(overrides: Partial<RawReceiptExtraction> = {}): RawReceiptExtraction {
  return {
    vendorName: "Home Depot",
    totalCents: 8_450,
    date: "2026-09-20",
    description: "Gaff tape and sandbags",
    suggestedBudgetLineItemId: "line-1",
    confidence: 0.9,
    ...overrides,
  };
}

test("clampReceiptDraft nulls a budget line id the model invented", () => {
  const draft = clampReceiptDraft(
    rawExtraction({ suggestedBudgetLineItemId: "line-does-not-exist" }),
    BUDGET_LINES,
  );
  assert.equal(draft.suggestedBudgetLineItemId, null);
});

test("clampReceiptDraft keeps a suggested line that is actually in the allow-list", () => {
  const draft = clampReceiptDraft(rawExtraction(), BUDGET_LINES);
  assert.equal(draft.suggestedBudgetLineItemId, "line-1");
});

test("clampReceiptDraft nulls a malformed date instead of passing it through", () => {
  const draft = clampReceiptDraft(rawExtraction({ date: "September 20th" }), BUDGET_LINES);
  assert.equal(draft.date, null);
});

test("clampReceiptDraft rounds a non-integer cents figure and rejects a negative one", () => {
  const rounded = clampReceiptDraft(rawExtraction({ totalCents: 8_450.6 }), BUDGET_LINES);
  assert.equal(rounded.totalCents, 8_451);

  const negative = clampReceiptDraft(rawExtraction({ totalCents: -100 }), BUDGET_LINES);
  assert.equal(negative.totalCents, null);
});

test("clampReceiptDraft clamps confidence into [0, 1]", () => {
  const draft = clampReceiptDraft(rawExtraction({ confidence: 4 }), BUDGET_LINES);
  assert.equal(draft.confidence, 1);
});

test("extractReceipt: a stubbed generator returning a dollar-string total is validated as cents, not dollars", async () => {
  // The model schema requires totalCents to be an integer; a model that
  // returns "84.50" or a float dollar figure fails validation and the
  // contract's repair loop asks it to correct, exactly like any other
  // off-contract response. This proves the schema boundary holds: a bad
  // shape is rejected rather than silently reinterpreted as cents.
  let calls = 0;
  await assert.rejects(
    () =>
      extractReceipt({
        bytes: new Uint8Array([1, 2, 3]),
        filename: "receipt.jpg",
        mediaType: "image/jpeg",
        budgetLines: BUDGET_LINES,
        model: "test/stub",
        generate: async () => {
          calls += 1;
          return {
            object: {
              vendorName: "Ace Hardware",
              totalCents: 84.5, // dollars typed into the cents field
              date: "2026-09-20",
              description: "Sandbags",
              suggestedBudgetLineItemId: "line-1",
              confidence: 0.9,
            },
          };
        },
      }),
    /Model call/,
  );
  // 1 first attempt + 2 default repair attempts.
  assert.equal(calls, 3);
});

test("extractReceipt: a valid stubbed generator produces a clamped draft with diagnostics", async () => {
  const { draft, diagnostics } = await extractReceipt({
    bytes: new Uint8Array([1, 2, 3]),
    filename: "receipt.jpg",
    mediaType: "image/jpeg",
    budgetLines: BUDGET_LINES,
    model: "test/stub",
    generate: async () => ({ object: rawExtraction() }),
  });
  assert.equal(draft.vendorName, "Home Depot");
  assert.equal(draft.totalCents, 8_450);
  assert.equal(draft.suggestedBudgetLineItemId, "line-1");
  assert.equal(diagnostics.ok, true);
  assert.equal(diagnostics.attempts, 1);
});

test("extractReceipt: no budget lines means suggestedBudgetLineItemId can only clamp to null", async () => {
  const { draft } = await extractReceipt({
    bytes: new Uint8Array([1, 2, 3]),
    filename: "receipt.jpg",
    mediaType: "image/jpeg",
    budgetLines: [],
    model: "test/stub",
    generate: async () => ({ object: rawExtraction({ suggestedBudgetLineItemId: "line-1" }) }),
  });
  assert.equal(draft.suggestedBudgetLineItemId, null);
});

// ── Actualization sync: coded/recode/uncode/delete/tenant-scoped ──

test("receipt actualization: coding, recoding, uncoding and deleting a receipt keeps exactly the right entries", async (t) => {
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }

  const { prismaUnsafe } = await import("../../lib/prisma");
  const { syncReceiptActualization } = await import("../../lib/receipt-actualization");

  const tenantA = await prismaUnsafe.tenant.create({
    data: { slug: "receipt-actualization-a", name: "Tenant A" },
  });
  const tenantB = await prismaUnsafe.tenant.create({
    data: { slug: "receipt-actualization-b", name: "Tenant B" },
  });
  const clientA = await prismaUnsafe.client.create({
    data: { tenantId: tenantA.id, name: "Client A" },
  });
  const projectA = await prismaUnsafe.project.create({
    data: { tenantId: tenantA.id, clientId: clientA.id, name: "Project A" },
  });
  const budgetA = await prismaUnsafe.projectBudget.create({
    data: { tenantId: tenantA.id, projectId: projectA.id },
  });
  const lineA1 = await prismaUnsafe.budgetLineItem.create({
    data: { tenantId: tenantA.id, budgetId: budgetA.id, category: "Grip", description: "Grip package" },
  });
  const lineA2 = await prismaUnsafe.budgetLineItem.create({
    data: { tenantId: tenantA.id, budgetId: budgetA.id, category: "Post", description: "Editor day rate" },
  });

  const receipt = await prismaUnsafe.reimbursableExpense.create({
    data: {
      tenantId: tenantA.id,
      projectId: projectA.id,
      description: "Gaff tape",
      amountCents: 4_200,
      vendorName: "Home Depot",
      budgetLineItemId: lineA1.id,
    },
  });

  // 1. Coded receipt creates exactly one entry.
  await prismaUnsafe.$transaction((tx) =>
    syncReceiptActualization(tx as unknown as SyncTx, {
      tenantId: tenantA.id,
      reimbursableExpenseId: receipt.id,
    }),
  );
  let entries = await prismaUnsafe.actualizationEntry.findMany({
    where: { reimbursableExpenseId: receipt.id },
  });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].tenantId, tenantA.id);
  assert.equal(entries[0].projectId, projectA.id);
  assert.equal(entries[0].budgetLineItemId, lineA1.id);
  assert.equal(entries[0].department, "Grip");
  assert.equal(entries[0].label, "Receipt Home Depot");
  assert.equal(entries[0].actualCents, 4_200);
  assert.equal(entries[0].estimateCents, 0);
  assert.equal(entries[0].varianceCents, 4_200);

  // 2. Calling twice still leaves exactly one entry (idempotent upsert on
  // the unique reimbursableExpenseId key).
  await prismaUnsafe.$transaction((tx) =>
    syncReceiptActualization(tx as unknown as SyncTx, {
      tenantId: tenantA.id,
      reimbursableExpenseId: receipt.id,
    }),
  );
  entries = await prismaUnsafe.actualizationEntry.findMany({
    where: { reimbursableExpenseId: receipt.id },
  });
  assert.equal(entries.length, 1);

  // 3. Recoding to a different line moves the entry rather than duplicating it.
  await prismaUnsafe.reimbursableExpense.update({
    where: { id: receipt.id },
    data: { budgetLineItemId: lineA2.id },
  });
  await prismaUnsafe.$transaction((tx) =>
    syncReceiptActualization(tx as unknown as SyncTx, {
      tenantId: tenantA.id,
      reimbursableExpenseId: receipt.id,
    }),
  );
  entries = await prismaUnsafe.actualizationEntry.findMany({
    where: { reimbursableExpenseId: receipt.id },
  });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].budgetLineItemId, lineA2.id);
  assert.equal(entries[0].department, "Post");

  // 4. Uncoding (budgetLineItemId cleared) removes the entry.
  await prismaUnsafe.reimbursableExpense.update({
    where: { id: receipt.id },
    data: { budgetLineItemId: null },
  });
  await prismaUnsafe.$transaction((tx) =>
    syncReceiptActualization(tx as unknown as SyncTx, {
      tenantId: tenantA.id,
      reimbursableExpenseId: receipt.id,
    }),
  );
  entries = await prismaUnsafe.actualizationEntry.findMany({
    where: { reimbursableExpenseId: receipt.id },
  });
  assert.equal(entries.length, 0);

  // 5. Coding it again, then soft-deleting the receipt, removes the entry.
  await prismaUnsafe.reimbursableExpense.update({
    where: { id: receipt.id },
    data: { budgetLineItemId: lineA1.id },
  });
  await prismaUnsafe.$transaction((tx) =>
    syncReceiptActualization(tx as unknown as SyncTx, {
      tenantId: tenantA.id,
      reimbursableExpenseId: receipt.id,
    }),
  );
  entries = await prismaUnsafe.actualizationEntry.findMany({
    where: { reimbursableExpenseId: receipt.id },
  });
  assert.equal(entries.length, 1);

  await prismaUnsafe.reimbursableExpense.update({
    where: { id: receipt.id },
    data: { deletedAt: new Date() },
  });
  await prismaUnsafe.$transaction((tx) =>
    syncReceiptActualization(tx as unknown as SyncTx, {
      tenantId: tenantA.id,
      reimbursableExpenseId: receipt.id,
    }),
  );
  entries = await prismaUnsafe.actualizationEntry.findMany({
    where: { reimbursableExpenseId: receipt.id },
  });
  assert.equal(entries.length, 0);

  // 6. Another tenant's receipt id, called under tenant A, is not touched:
  // no entry is created, and tenant B's own data is unaffected.
  const clientB = await prismaUnsafe.client.create({
    data: { tenantId: tenantB.id, name: "Client B" },
  });
  const projectB = await prismaUnsafe.project.create({
    data: { tenantId: tenantB.id, clientId: clientB.id, name: "Project B" },
  });
  const budgetB = await prismaUnsafe.projectBudget.create({
    data: { tenantId: tenantB.id, projectId: projectB.id },
  });
  const lineB = await prismaUnsafe.budgetLineItem.create({
    data: { tenantId: tenantB.id, budgetId: budgetB.id, category: "Grip", description: "Grip package" },
  });
  const receiptB = await prismaUnsafe.reimbursableExpense.create({
    data: {
      tenantId: tenantB.id,
      projectId: projectB.id,
      description: "Parking",
      amountCents: 1_500,
      budgetLineItemId: lineB.id,
    },
  });

  const result = await prismaUnsafe.$transaction((tx) =>
    syncReceiptActualization(tx as unknown as SyncTx, {
      tenantId: tenantA.id,
      reimbursableExpenseId: receiptB.id,
    }),
  );
  assert.equal(result.outcome, "skipped");
  entries = await prismaUnsafe.actualizationEntry.findMany({
    where: { reimbursableExpenseId: receiptB.id },
  });
  assert.equal(entries.length, 0);

  // Tenant B's own sync still works normally.
  await prismaUnsafe.$transaction((tx) =>
    syncReceiptActualization(tx as unknown as SyncTx, {
      tenantId: tenantB.id,
      reimbursableExpenseId: receiptB.id,
    }),
  );
  entries = await prismaUnsafe.actualizationEntry.findMany({
    where: { reimbursableExpenseId: receiptB.id },
  });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].tenantId, tenantB.id);
});

// ── Route: rejects a budget line from another project ──

test("POST reimbursables: a budget line that belongs to a different project is rejected", async (t) => {
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }

  const { prismaUnsafe } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");

  const tenant = await prismaUnsafe.tenant.create({
    data: { slug: "receipt-capture-cross-project", name: "Tenant" },
  });
  const client = await prismaUnsafe.client.create({
    data: { tenantId: tenant.id, name: "Client" },
  });
  const projectOne = await prismaUnsafe.project.create({
    data: { tenantId: tenant.id, clientId: client.id, name: "Project One" },
  });
  const projectTwo = await prismaUnsafe.project.create({
    data: { tenantId: tenant.id, clientId: client.id, name: "Project Two" },
  });
  const budgetTwo = await prismaUnsafe.projectBudget.create({
    data: { tenantId: tenant.id, projectId: projectTwo.id },
  });
  const lineOnProjectTwo = await prismaUnsafe.budgetLineItem.create({
    data: {
      tenantId: tenant.id,
      budgetId: budgetTwo.id,
      category: "Grip",
      description: "Grip package",
    },
  });

  // Exercise the same tenant-scoped query the route itself runs (a
  // project-scoped findFirst on the line id), rather than driving the whole
  // Next.js route handler: the route has no test harness for a live request
  // in this suite, but the guard it relies on is this exact query.
  await withTenant({ tenantId: tenant.id }, async () => {
    const { prisma } = await import("../../lib/prisma");
    const foundAgainstWrongProject = await prisma.budgetLineItem.findFirst({
      where: { id: lineOnProjectTwo.id, budget: { projectId: projectOne.id } },
      select: { id: true },
    });
    assert.equal(foundAgainstWrongProject, null);

    const foundAgainstRightProject = await prisma.budgetLineItem.findFirst({
      where: { id: lineOnProjectTwo.id, budget: { projectId: projectTwo.id } },
      select: { id: true },
    });
    assert.equal(foundAgainstRightProject?.id, lineOnProjectTwo.id);
  });
});
