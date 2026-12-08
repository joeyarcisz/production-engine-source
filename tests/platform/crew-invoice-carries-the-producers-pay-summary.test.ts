import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { DEFAULT_DOCUMENT_TEMPLATES } from "../../lib/document-templates";
import { acceptSignerFields, signerFields } from "../../lib/document-signer-fields";
import { resolveCrewInvoiceCents } from "../../lib/crew-invoice-amount";
import type { FieldSchema } from "../../lib/document-types";

/**
 * A crew invoice carries the pay the producer worked out; the crew member
 * confirms it and says how to be paid.
 *
 * The creator's crew invoice form collects days, day rate, kit fee, overtime,
 * per diem, mileage and reimbursements and computes totalPayment, which is
 * the number every reader of the invoice uses (resolveCrewInvoiceCents: the
 * crew bill, AP aging, the QuickBooks bill). The seeded template declared
 * none of those keys. It declared a signer-owned `lineItems` grid instead,
 * so the crew member opened an empty invoice, typed their own lines, and
 * signed a total that nothing reads. Walked locally on 2026-09-06: the
 * producer entered $1,300, the crew member signed one $950 line, and the
 * bill said $1,300. The donor's crew invoice owns the pay summary on the
 * producer's side and leaves the payment preference to the crew member
 * (gearedlikeamachine lib/document-templates.ts, crew-invoice).
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

const invoice = DEFAULT_DOCUMENT_TEMPLATES.find((t) => t.slug === "crew-invoice")!;
const schema = invoice.fieldSchema as unknown as FieldSchema;
const fields = schema.sections.flatMap((s) => s.fields);

test("the producer owns the pay summary; the crew member owns name, number and payment preference", () => {
  const owner = Object.fromEntries(fields.map((f) => [f.name, f.prefilledByAdmin ? "producer" : "signer"]));
  assert.deepEqual(owner, {
    role: "producer",
    workDates: "producer",
    daysWorked: "producer",
    dayRate: "producer",
    kitFee: "producer",
    overtimeHours: "producer",
    overtimeAmount: "producer",
    perDiemTotal: "producer",
    mileageReimbursement: "producer",
    reimbursements: "producer",
    totalPayment: "producer",
    crewName: "signer",
    invoiceNumber: "signer",
    paymentMethod: "signer",
    paymentDetails: "signer",
  });
  assert.deepEqual(signerFields(schema).map((f) => f.name), ["crewName", "invoiceNumber", "paymentMethod", "paymentDetails"]);
  assert.ok(!fields.some((f) => f.type === "lineItems"), "a crew invoice has no signer-typed line grid");
});

test("the template's pay keys are the ones the creator writes and the amount reader reads", () => {
  const creator = read("components/documents/DocumentCreator.tsx");
  for (const key of ["daysWorked", "dayRate", "kitFee", "overtimeHours", "overtimeAmount", "perDiemTotal", "mileageReimbursement", "reimbursements"]) {
    assert.match(creator, new RegExp(`setField\\("${key}"`), `the crew invoice form writes ${key}`);
  }
  assert.match(read("lib/document-creator-prefill.ts"), /totalPayment: calculateCrewInvoiceTotal\(data\)/);
  const formData = { daysWorked: 1, dayRate: 950, kitFee: 350, totalPayment: 1300 };
  assert.deepEqual(resolveCrewInvoiceCents(formData), { cents: 130000, resolved: true, sourceKey: "totalPayment" });
});

test("a signer cannot rewrite the pay the producer worked out", () => {
  assert.deepEqual(
    acceptSignerFields(schema, { invoiceNumber: "JL-001", paymentMethod: "ACH", totalPayment: 1, dayRate: 1, lineItems: [{ description: "x", amount: 1 }] }),
    { invoiceNumber: "JL-001", paymentMethod: "ACH" },
  );
});
