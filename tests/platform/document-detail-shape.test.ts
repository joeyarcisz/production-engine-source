import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { serializeDocument } from "../../lib/document-detail-shape";

/**
 * The document detail view is a client component that declares its own
 * interface for the payload it fetches. It read `signature`, `crewInvoice` and
 * `invoiceLedgerStatus`; the route sent `signatures`, `crewInvoices` and
 * nothing at all. Both sides type-checked, and three sections of the page
 * silently rendered nothing:
 *
 *   - a fully executed contract showed no signer, no IP, no timestamp
 *   - a crew bill showed no payment status, no paid date, no QuickBooks state
 *   - a client invoice already issued and paid read "Not issued yet"
 *
 * These pin the response shape to what the view reads.
 */

const DETAIL = "components/documents/DocumentDetail.tsx";
const ROUTE = "app/api/documents/[id]/route.ts";
const stripComments = (source: string) =>
  readFileSync(source, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

const signature = { id: "sig_1", signerName: "Dana", signerIP: "1.2.3.4", userAgent: "ua", agreedAt: new Date(0) };
const crewInvoice = { id: "ci_1", status: "SUBMITTED", crewMember: { name: "Ray" } };

test("the one signature becomes the field the view reads", () => {
  const shaped = serializeDocument({ id: "doc_1", signatures: [signature] });
  assert.deepEqual(shaped.signature, signature);
  assert.equal("signatures" in shaped, false, "the array must not ride along under both names");
});

test("no signature yet is null, not missing", () => {
  // The view renders the card on `doc.signature &&`. Missing and null both
  // hide it, but null is what the type promises, and the PATCH merge below
  // depends on the key being present to clear a stale value.
  const shaped = serializeDocument({ id: "doc_1", signatures: [] });
  assert.equal(shaped.signature, null);
  assert.ok("signature" in shaped);
});

test("the one crew invoice becomes the field the view reads", () => {
  const shaped = serializeDocument({ id: "doc_1", crewInvoices: [crewInvoice] });
  assert.deepEqual(shaped.crewInvoice, crewInvoice);
  assert.equal("crewInvoices" in shaped, false);
});

test("a relation the query did not load stays absent", () => {
  // PATCH loads template and signatures only, and the view merges the response
  // over what it already holds. Emitting crewInvoice: null here would blank the
  // crew bill section on every rename of a document.
  const shaped = serializeDocument({ id: "doc_1", signatures: [] });
  assert.equal("crewInvoice" in shaped, false);
  assert.equal("project" in shaped, false);
});

test("the project carries the label under the name the view reads", () => {
  const shaped = serializeDocument({ id: "doc_1", project: { id: "p_1", name: "Kettle Spot" } });
  assert.deepEqual(shaped.project, { id: "p_1", name: "Kettle Spot", title: "Kettle Spot" });
  assert.equal(serializeDocument({ id: "doc_1", project: null }).project, null);
});

test("everything else passes through untouched", () => {
  const shaped = serializeDocument({
    id: "doc_1",
    token: "t",
    status: "COMPLETED",
    formData: { a: 1 },
    signatures: [signature],
  });
  assert.equal(shaped.id, "doc_1");
  assert.equal(shaped.token, "t");
  assert.equal(shaped.status, "COMPLETED");
  assert.deepEqual(shaped.formData, { a: 1 });
});

test("the view reads the column the signature table actually has", () => {
  const detail = stripComments(DETAIL);
  assert.match(detail, /doc\.signature\.agreedAt/);
  // signedAt existed nowhere: not on the model, not in any route, not in any
  // mapper. It rendered Invalid Date under a heading that said Signed Date.
  assert.doesNotMatch(detail, /signedAt/);
});

test("both responses go through the serializer, and neither leaks the arrays", () => {
  const route = stripComments(ROUTE);
  const returns = [...route.matchAll(/return NextResponse\.json\(([\s\S]{0,120}?)\)[;,]/g)].map(
    (match) => match[1],
  );
  // Error bodies mention "documents" in prose, so match the identifier only.
  const documentReturns = returns.filter(
    (body) => !/error:/.test(body) && /(^|[^"\w])document\b|serializeDocument/.test(body),
  );
  assert.ok(documentReturns.length >= 2, "expected the read and the update to return a document");
  for (const body of documentReturns) {
    assert.match(body, /serializeDocument/, `a document leaves this route unshaped: ${body}`);
  }
});

test("billing status is computed on the read, not left for the panel to guess", () => {
  const route = stripComments(ROUTE);
  assert.match(route, /getClientInvoiceLedgerStatus/);
  assert.match(route, /client-invoice/);
  // The panel's fallback is all zeros with no fetch of its own, so an absent
  // status is not a blank slate, it is a wrong answer with buttons on it.
  const panel = stripComments("components/documents/ClientInvoiceLifecyclePanel.tsx");
  assert.match(panel, /initialStatus \?\?/);
  assert.doesNotMatch(panel, /useEffect/);
});

test("the action route and the read answer from the same function", () => {
  const action = stripComments("app/api/documents/[id]/invoice-status/route.ts");
  assert.match(action, /getClientInvoiceLedgerStatus/);
  // A second private copy is how the two panels would start disagreeing again.
  assert.doesNotMatch(action, /lifecycleStage === "invoiced"/);
});

test("the document opens on the document, not on a description of its template", () => {
  const detail = stripComments(DETAIL);
  const article = detail.slice(detail.indexOf("<article"));
  // `template.description` says what KIND of document this is. It held the
  // first band inside the card, so an invoice opened on the line "Project
  // invoice issued to the client." rather than on who owes what. It still
  // renders, above the paper, as a note.
  assert.doesNotMatch(article, /template\.description/);
  assert.match(detail, /template\.description/);
});

test("getting back to the list does not look like emailing a client", () => {
  const detail = stripComments(DETAIL);
  const nav = detail.match(/<nav[\s\S]*?<\/nav>/);
  assert.ok(nav, "the trail back is its own landmark");
  // Every control on this row used to carry `pill`, the bordered button style,
  // so navigation and irreversible actions were indistinguishable.
  assert.doesNotMatch(nav[0], /className=\{pill\}/);
  assert.match(nav[0], /href="\/app\/documents"/);
  assert.match(nav[0], /aria-label="Breadcrumb"/);
});
