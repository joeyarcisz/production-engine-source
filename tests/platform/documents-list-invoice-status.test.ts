import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { invoiceDueDateIso } from "../../lib/client-invoice-document-status";
import { deriveInvoiceDisplayStatus } from "../../lib/invoice-display";

/**
 * The documents list renders an invoice badge and an Overdue tile from
 * `invoiceDisplayStatus`. The route never sent one, so every client invoice
 * wore the generic document status instead: one the client had already paid
 * read "Emailed", and one a month past its due date read "Ready".
 *
 * The Overdue tile was worse than stale. It counted documents past `expiresAt`,
 * and a client invoice does not set `expiresAt`, so the tile read 0 with an
 * overdue invoice listed directly underneath it.
 */

const ROUTE = "app/api/documents/route.ts";
const DASHBOARD = "components/documents/DocumentDashboard.tsx";
const stripComments = (path: string) =>
  readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

// No Z: the helper reads the wall clock, so a local literal is 2026-03-15
// everywhere and this does not flip a day on a runner outside UTC.
const MARCH = new Date("2026-03-15T12:00:00");

test("a paid invoice reads paid no matter what the document status says", () => {
  for (const documentStatus of ["DRAFT", "SENT", "VIEWED", "COMPLETED", "CANCELLED"]) {
    assert.equal(
      deriveInvoiceDisplayStatus({ documentStatus, isPaid: true, dueDateIso: "2026-01-01", now: MARCH }),
      "paid",
      documentStatus,
    );
  }
});

test("past its due date and unpaid is overdue, which expiresAt could never see", () => {
  assert.equal(
    deriveInvoiceDisplayStatus({ documentStatus: "SENT", isPaid: false, dueDateIso: "2026-03-14", now: MARCH }),
    "overdue",
  );
  // Due today is not late.
  assert.equal(
    deriveInvoiceDisplayStatus({ documentStatus: "SENT", isPaid: false, dueDateIso: "2026-03-15", now: MARCH }),
    "sent",
  );
  // A draft is never overdue, however old.
  assert.equal(
    deriveInvoiceDisplayStatus({ documentStatus: "DRAFT", isPaid: false, dueDateIso: "2020-01-01", now: MARCH }),
    "draft",
  );
});

test("the due date is read from the field the invoice template actually has", () => {
  assert.equal(invoiceDueDateIso({ dueDate: "2026-03-14" }), "2026-03-14");
  assert.equal(invoiceDueDateIso({ dueDate: "2026-03-14T00:00:00.000Z" }), "2026-03-14");
  for (const junk of [null, undefined, {}, [], "2026-03-14", { dueDate: "" }, { dueDate: "next friday" }, { dueDate: 20260314 }]) {
    assert.equal(invoiceDueDateIso(junk), null, JSON.stringify(junk));
  }
  // The template names the field dueDate. If that is ever renamed, every
  // invoice quietly stops going overdue, so pin the name to the template.
  assert.match(
    readFileSync("lib/document-templates.ts", "utf8"),
    /slug: "client-invoice"[\s\S]{0,300}?field\("dueDate"/,
  );
});

test("only client invoices get an invoice status", () => {
  const status = stripComments("lib/client-invoice-document-status.ts");
  assert.match(status, /template\.slug === "client-invoice"/);
  // Paid is the revenue ledger's non-voided paid row, the same signal the
  // project money cards read, so the badge and the money cards agree.
  assert.match(status, /lifecycleStage: "paid"/);
  assert.match(status, /voidedAt: null/);
});

test("the route sends the field the list has always read", () => {
  const route = stripComments(ROUTE);
  assert.match(route, /invoiceDisplayStatus: invoiceStatuses\.get\(document\.id\) \?\? null/);
  const dashboard = stripComments(DASHBOARD);
  assert.match(dashboard, /invoiceDisplayStatus: InvoiceDisplayStatus \| null/);
});

test("the tiles count what the badges beside them say", () => {
  const route = stripComments(ROUTE);
  // Each tile is two halves that must not overlap or leave a gap: the SQL
  // count over everything that is not a client invoice, plus the derived
  // lifecycle over the invoices. If either half stopped excluding the other's
  // documents, a document would be counted twice or not at all.
  assert.match(
    route,
    /const notInvoice = \{ template: \{ is: \{ slug: \{ not: "client-invoice" \} \} \} \}/,
    "the SQL half must exclude invoices, whose standing is not in a column",
  );
  assert.match(
    route,
    /const isInvoice = \{ template: \{ is: \{ slug: "client-invoice" \} \} \}/,
    "the derived half must cover exactly the documents the SQL half skipped",
  );

  // Awaiting: document statuses on one side, invoice lifecycle on the other.
  assert.match(route, /AWAITING_STATUSES = \["DRAFT", "SENT", "VIEWED"\]/);
  assert.match(route, /AWAITING_INVOICE_STATUSES = \["draft", "sent", "viewed", "overdue"\]/);
  assert.match(
    route,
    /awaiting:\s*awaitingPlain \+[\s\S]{0,160}AWAITING_INVOICE_STATUSES\.includes\(state\)/,
  );

  // Overdue: expiry on one side, the invoice's own due date on the other.
  assert.match(
    route,
    /overduePlain[\s\S]{0,120}state === "overdue"/,
  );
  const overduePlain = route.slice(route.indexOf("prisma.document.count({\n        where: {\n          AND: ["));
  assert.match(overduePlain, /expiresAt: \{ lt: now \}/);
  assert.match(overduePlain, /status: \{ notIn: \["COMPLETED", "CANCELLED"\] \}/);
});

test("the four counts are read over every document the filter matched", () => {
  const route = stripComments(ROUTE);

  // The defect this replaced: one capped findMany used twice, once for the
  // list and once for the numbers above it. Past five hundred documents the
  // counts described a window and called it a total, and Overdue read 0 with a
  // lapsed contract sitting outside it.
  //
  // The four numbers are now one line of prose rather than four tiles, which
  // changes nothing here: the presentation moved, the reads did not, and a
  // sentence that says "0 overdue" over a lapsed contract is exactly as wrong
  // as a tile that did.
  assert.match(
    route,
    /const DOCUMENT_LIST_WINDOW = \d+;/,
    "the list size must be named, so it is obvious it is not an answer",
  );
  assert.match(route, /take: DOCUMENT_LIST_WINDOW,/);
  assert.doesNotMatch(
    route,
    /(total|awaiting|completedToday|overdue):\s*rows\b/,
    "no count may be taken from the rows that happened to be listed",
  );
  assert.doesNotMatch(
    route,
    /rows\.filter\(/,
    "the windowed array is for the list only",
  );

  // Every stat read carries the caller's own filter. Overwriting `status`
  // instead of ANDing it would make the tiles answer a different question than
  // the list below them.
  const stats = [...route.matchAll(/prisma\.document\.count\(\{\s*where:([\s\S]{0,60})/g)];
  assert.equal(stats.length, 3, "three counted stats; total is its own read");
  assert.match(route, /prisma\.document\.count\(\{ where \}\)/, "total counts the same filter");
  for (const [, opening] of stats) {
    const flat = opening.replace(/\s+/g, " ").trim();
    assert.match(
      flat,
      /^\{ AND: \[ ?where\b/,
      `a stat read dropped the caller's filter: ${flat}`,
    );
  }
});

test("the badge vocabulary the route emits is the one the list can label", () => {
  const dashboard = readFileSync(DASHBOARD, "utf8");
  const labels = dashboard.match(/INVOICE_STATUS_LABELS: Record<InvoiceDisplayStatus, string> = \{([\s\S]*?)\}/)?.[1];
  assert.ok(labels, "the list no longer labels invoice statuses");
  for (const status of ["draft", "sent", "viewed", "overdue", "paid", "cancelled"]) {
    assert.match(labels, new RegExp(`^\\s*${status}:`, "m"), status);
  }
});
