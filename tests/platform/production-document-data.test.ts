import assert from "node:assert/strict";
import test from "node:test";
import { normalizeProductionDocumentData, productionDocumentRows, validateProductionDocumentData } from "../../lib/production-document-data";
import { buildProductionDocumentHtml } from "../../lib/production-document-export";
import type { ProductionDocumentTemplate } from "../../lib/production-document-library-types";

const template: ProductionDocumentTemplate = {
  slug: "starter-test-budget", name: "Budget", description: "Test form", category: "Budget & Finance", storageCategory: "FINANCIAL", keywords: [], version: 1,
  source: { id: "test", filename: "test.md", sha256: "0".repeat(64) },
  sections: [{ title: "Details", fields: [
    { name: "documentTitle", label: "Document title", type: "text", required: true },
    { name: "email", label: "Email", type: "email" },
    { name: "date", label: "Date", type: "date" },
    { name: "approved", label: "Approved", type: "checkbox" },
    { name: "stage", label: "Stage", type: "select", options: ["Prep", "Shoot"] },
    { name: "items", label: "Budget items", type: "table", required: true, columns: [
      { name: "description", label: "Description", type: "text", required: true },
      { name: "qty", label: "Quantity", type: "number", required: true },
      { name: "rate", label: "Rate", type: "currency", required: true },
      { name: "amount", label: "Amount", type: "currency", calculation: { operation: "multiply", fields: ["qty", "rate"] } },
    ] },
  ] }],
};

test("incomplete drafts save but completion identifies missing fields", () => {
  assert.deepEqual(validateProductionDocumentData(template, {}), {});
  const errors = validateProductionDocumentData(template, {}, true);
  assert.match(errors.documentTitle, /required/i);
  assert.match(errors.items, /required|row/i);
  assert.ok(validateProductionDocumentData(template, { documentTitle: "Test", items: [{}] }, true)["items.0.description"]);
});

test("typed field and row validation rejects malformed data without discarding input", () => {
  for (const value of ["not rows", [{} , null], { description: "wrong shape" }]) {
    assert.ok(validateProductionDocumentData(template, { items: value }).items);
  }
  for (const value of ["1", Infinity, NaN, {}, true]) {
    assert.ok(validateProductionDocumentData(template, { items: [{ qty: value }] })["items.0.qty"]);
  }
  assert.ok(validateProductionDocumentData(template, { email: "invalid" }).email);
  assert.ok(validateProductionDocumentData(template, { date: "2026-02-30" }).date);
  assert.ok(validateProductionDocumentData(template, { approved: "false" }).approved);
  assert.ok(validateProductionDocumentData(template, { stage: "unknown" }).stage);
  assert.ok(validateProductionDocumentData(template, { unexpected: "injected" }).unexpected);
  assert.ok(validateProductionDocumentData(template, { items: [{ injected: "bad" }] })["items.0.injected"]);
});

test("row math is recomputed and roundtrips without trusting client amounts", () => {
  const input = { documentTitle: "Budget", items: [{ description: "Prep", qty: 3, rate: 0.1, amount: 999 }] };
  const normalized = normalizeProductionDocumentData(template, input);
  assert.equal(productionDocumentRows(normalized.items)[0].amount, 0.3);
  assert.equal(input.items[0].amount, 999, "normalization must not mutate editor state");
  assert.deepEqual(JSON.parse(JSON.stringify(normalized)), normalized);
  assert.deepEqual(validateProductionDocumentData(template, normalized, true), {});
  assert.equal(productionDocumentRows(normalizeProductionDocumentData(template, { items: [{ qty: 2, rate: "" }] }).items)[0].amount, "");
});

test("zero and false are values; unsafe URLs and invalid dates are errors", () => {
  assert.deepEqual(validateProductionDocumentData(template, { approved: false, date: "2028-02-29", items: [{ qty: 0, rate: 0 }] }), {});
  const linkTemplate = { ...template, sections: [{ title: "Link", fields: [{ name: "link", label: "Link", type: "url" as const }] }] };
  assert.ok(validateProductionDocumentData(linkTemplate, { link: "javascript:alert(1)" }).link);
  assert.deepEqual(validateProductionDocumentData(linkTemplate, { link: "https://example.com/review" }), {});
});

test("print export includes real rows, truthful status and escaped user content", () => {
  const html = buildProductionDocumentHtml(template, { documentTitle: '<script>alert("x")</script>', items: [{ description: "Lens & case", qty: 2, rate: 50 }] }, { status: "DRAFT", projectName: "<Client>" });
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /Lens &amp; case/);
  assert.match(html, /100\.00/);
  assert.match(html, /Amount total: \$100\.00/);
  assert.doesNotMatch(html, /Rate total/);
  assert.match(html, /Draft/);
  assert.match(html, /&lt;Client&gt;/);
  assert.doesNotMatch(html, /\[object Object\]|signed|sent to/i);
});
