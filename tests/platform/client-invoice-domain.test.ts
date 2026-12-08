import test from "node:test";
import assert from "node:assert/strict";
import {
  nextInvoiceNumber,
  recomputeInvoiceTotals,
} from "../../lib/client-invoice";
import {
  allocateBillingSchedule,
  parseBillingSchedule,
} from "../../lib/billing-schedule";
import {
  summarizeInvoicePayments,
  toPublicClientInvoicePayment,
} from "../../lib/client-invoice-payment";
import { canTransitionClientInvoice } from "../../lib/client-invoice-lifecycle";
import {
  canTransitionCommitment,
  canTransitionVendorPayment,
} from "../../lib/vendor-commitment-status";

test("invoice totals derive tax only from taxable lines at the workspace rate", () => {
  assert.deepEqual(
    recomputeInvoiceTotals(
      [
        {
          description: "Camera",
          quantity: 2.5,
          unitAmountCents: 12_345,
          taxable: true,
        },
        {
          description: "Producer",
          quantity: 1,
          unitAmountCents: 20_000,
          taxable: false,
        },
      ],
      825,
    ),
    {
      items: [
        {
          description: "Camera",
          quantity: 2.5,
          unitAmountCents: 12_345,
          amountCents: 30_863,
          taxable: true,
          sortOrder: 0,
        },
        {
          description: "Producer",
          quantity: 1,
          unitAmountCents: 20_000,
          amountCents: 20_000,
          taxable: false,
          sortOrder: 1,
        },
      ],
      subtotalCents: 50_863,
      taxableSubtotalCents: 30_863,
      salesTaxBps: 825,
      taxCents: 2_546,
      totalCents: 53_409,
    },
  );
});

test("tenant prefix numbering ignores unrelated prefixes and gaps", () => {
  assert.equal(
    nextInvoiceNumber("ACME-INV", [
      "OTHER-999999",
      "ACME-INV-000002",
      "ACME-INV-000009",
    ]),
    "ACME-INV-000010",
  );
});

test("strict schedule validates exact fields and allocates the remainder last", () => {
  const schedule = {
    version: 1,
    milestones: [
      { key: "deposit", label: "Deposit", percentBps: 3333, dueOffsetDays: 0 },
      { key: "shoot", label: "Shoot", percentBps: 3333, dueOffsetDays: 10 },
      { key: "delivery", label: "Delivery", percentBps: 3334, dueOffsetDays: 30 },
    ],
  };
  assert.deepEqual(parseBillingSchedule(schedule), schedule);
  const allocated = allocateBillingSchedule(schedule, 10_001);
  assert.deepEqual(
    allocated.map((row) => row.amountCents),
    [3_333, 3_333, 3_335],
  );
  assert.equal(
    allocated.reduce((sum, row) => sum + row.amountCents, 0),
    10_001,
  );
  assert.throws(
    () =>
      parseBillingSchedule({
        ...schedule,
        milestones: schedule.milestones.slice(0, 2),
      }),
    /exactly 10000/,
  );
  assert.throws(
    () => parseBillingSchedule({ ...schedule, depositPercent: 50 }),
    /unsupported field/,
  );
});

test("issued milestone terms survive schedule edits even when cents still round the same", async () => {
  const billingSchedule = await import("../../lib/billing-schedule");
  const assertPreserved = (
    billingSchedule as unknown as Record<string, unknown>
  ).assertIssuedBillingMilestonesPreserved;
  assert.equal(
    typeof assertPreserved,
    "function",
    "billing schedule domain must expose the issued-milestone preservation gate",
  );
  const preserve = assertPreserved as (input: {
    storedSchedule: unknown;
    nextSchedule: unknown;
    acceptedBaseCents: number;
    issuedMilestones: Array<{
      billingMilestoneKey: string | null;
      subtotalCents: number;
    }>;
  }) => void;
  const storedSchedule = {
    version: 1,
    milestones: [
      { key: "deposit", label: "Deposit", percentBps: 5000, dueOffsetDays: 0 },
      { key: "balance", label: "Balance", percentBps: 5000, dueOffsetDays: 30 },
    ],
  };
  const issuedMilestones = [
    { billingMilestoneKey: "deposit", subtotalCents: 50 },
  ];

  assert.throws(
    () =>
      preserve({
        storedSchedule,
        nextSchedule: {
          ...storedSchedule,
          milestones: [
            { ...storedSchedule.milestones[0], percentBps: 5001 },
            { ...storedSchedule.milestones[1], percentBps: 4999 },
          ],
        },
        acceptedBaseCents: 100,
        issuedMilestones,
      }),
    /already-invoiced milestone/i,
    "5000/5000 -> 5001/4999 still allocates 50/50 cents and must be rejected",
  );
  assert.throws(
    () =>
      preserve({
        storedSchedule,
        nextSchedule: {
          ...storedSchedule,
          milestones: [
            { ...storedSchedule.milestones[0], label: "Retainer" },
            storedSchedule.milestones[1],
          ],
        },
        acceptedBaseCents: 100,
        issuedMilestones,
      }),
    /already-invoiced milestone/i,
  );
  assert.throws(
    () =>
      preserve({
        storedSchedule,
        nextSchedule: {
          ...storedSchedule,
          milestones: [
            { ...storedSchedule.milestones[0], dueOffsetDays: 7 },
            storedSchedule.milestones[1],
          ],
        },
        acceptedBaseCents: 100,
        issuedMilestones,
      }),
    /already-invoiced milestone/i,
  );
  assert.doesNotThrow(() =>
    preserve({
      storedSchedule,
      nextSchedule: {
        ...storedSchedule,
        milestones: [
          storedSchedule.milestones[0],
          {
            ...storedSchedule.milestones[1],
            label: "Final delivery",
            dueOffsetDays: 45,
          },
        ],
      },
      acceptedBaseCents: 100,
      issuedMilestones,
    }),
  );
});

test("issued milestone edits fail closed when stored terms cannot prove the invoice", async () => {
  const billingSchedule = await import("../../lib/billing-schedule");
  const assertPreserved = (
    billingSchedule as unknown as Record<string, unknown>
  ).assertIssuedBillingMilestonesPreserved as (input: {
    storedSchedule: unknown;
    nextSchedule: unknown;
    acceptedBaseCents: number;
    issuedMilestones: Array<{
      billingMilestoneKey: string | null;
      subtotalCents: number;
    }>;
  }) => void;
  const schedule = {
    version: 1,
    milestones: [
      { key: "deposit", label: "Deposit", percentBps: 5000, dueOffsetDays: 0 },
      { key: "balance", label: "Balance", percentBps: 5000, dueOffsetDays: 30 },
    ],
  };

  assert.throws(
    () =>
      assertPreserved({
        storedSchedule: null,
        nextSchedule: schedule,
        acceptedBaseCents: 100,
        issuedMilestones: [
          { billingMilestoneKey: "deposit", subtotalCents: 50 },
        ],
      }),
    /cannot prove/i,
  );
  assert.throws(
    () =>
      assertPreserved({
        storedSchedule: schedule,
        nextSchedule: schedule,
        acceptedBaseCents: 100,
        issuedMilestones: [
          { billingMilestoneKey: "deposit", subtotalCents: 49 },
        ],
      }),
    /cannot prove/i,
  );
});

test("append-only reversal removes exactly one original receipt from cash", () => {
  const first = new Date("2026-08-01T12:00:00.000Z");
  const second = new Date("2026-08-02T12:00:00.000Z");
  const summary = summarizeInvoicePayments(10_000, [
    {
      id: "p1",
      kind: "RECEIPT",
      amountCents: 4_000,
      receivedAt: first,
      reversalOfPaymentId: null,
    },
    {
      id: "p2",
      kind: "RECEIPT",
      amountCents: 6_000,
      receivedAt: second,
      reversalOfPaymentId: null,
    },
    {
      id: "r1",
      kind: "REVERSAL",
      amountCents: 4_000,
      receivedAt: new Date("2026-08-03T12:00:00.000Z"),
      reversalOfPaymentId: "p1",
    },
  ]);
  assert.deepEqual(summary, {
    receivedCents: 6_000,
    balanceCents: 4_000,
    latestActiveReceiptAt: second,
    activeReceiptCount: 1,
  });
});

test("public payment serialization omits replay and tenant internals", () => {
  const stored = {
    id: "receipt-1",
    tenantId: "tenant-secret",
    invoiceId: "invoice-1",
    kind: "RECEIPT" as const,
    amountCents: 4_000,
    receivedAt: new Date("2026-07-10T15:00:00.000Z"),
    method: "ACH" as const,
    reference: "bank-001",
    note: null,
    idempotencyKey: "never-return-this",
    payloadHash: "never-return-this-either",
    reversalOfPaymentId: null,
    createdByUserId: "user-secret",
    createdAt: new Date("2026-07-10T15:00:01.000Z"),
  };
  const publicRow = toPublicClientInvoicePayment(stored);
  assert.deepEqual(Object.keys(publicRow).sort(), [
    "amountCents",
    "createdAt",
    "id",
    "kind",
    "method",
    "note",
    "receivedAt",
    "reference",
    "reversalOfPaymentId",
  ]);
  assert.ok(!("idempotencyKey" in publicRow));
  assert.ok(!("payloadHash" in publicRow));
  assert.ok(!("tenantId" in publicRow));
  assert.ok(!("createdByUserId" in publicRow));
});

test("final invoice and payable states cannot be manually reopened", () => {
  assert.equal(canTransitionClientInvoice("paid", "sent"), false);
  assert.equal(canTransitionCommitment("fulfilled", "active"), false);
  assert.equal(canTransitionVendorPayment("paid", "pending"), false);
});

test("invoice terms are editable only on unscheduled drafts with no payment evidence", async () => {
  const lifecycle = await import("../../lib/client-invoice-lifecycle");
  const canEditTerms = (
    lifecycle as unknown as Record<string, unknown>
  ).canEditClientInvoiceTerms;
  assert.equal(
    typeof canEditTerms,
    "function",
    "invoice lifecycle domain must expose the commercial-term edit gate",
  );
  const canEdit = canEditTerms as (input: {
    status: "draft" | "sent" | "overdue" | "paid" | "void";
    billingMilestoneKey: string | null;
    paymentCount: number;
  }) => boolean;

  assert.equal(
    canEdit({ status: "draft", billingMilestoneKey: null, paymentCount: 0 }),
    true,
  );
  assert.equal(
    canEdit({ status: "draft", billingMilestoneKey: "deposit", paymentCount: 0 }),
    false,
  );
  assert.equal(
    canEdit({ status: "draft", billingMilestoneKey: null, paymentCount: 1 }),
    false,
  );
  for (const status of ["sent", "overdue", "paid", "void"] as const) {
    assert.equal(
      canEdit({ status, billingMilestoneKey: null, paymentCount: 0 }),
      false,
      `${status} invoice terms must stay frozen`,
    );
  }
});
