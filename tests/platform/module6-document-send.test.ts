import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import {
  DOCUMENT_SHARE_PARKED_MESSAGE,
  documentShareResultMessage,
  documentShareDelivery,
  parkedDocumentDelivery,
  planDocumentShare,
} from "../../lib/document-share";
import { getPublicDocumentAccess } from "../../lib/public-document-access";
import {
  DOCUMENT_CREATE_NULLABLE_FIELDS,
  describeDocumentCreateError,
  documentCreateSchema,
} from "../../lib/document-create-input";
import {
  signerFields,
  signerRequiredFieldErrors,
} from "../../lib/document-signer-fields";
import { DEFAULT_DOCUMENT_TEMPLATES } from "../../lib/document-templates";
import type { FieldSchema } from "../../lib/document-types";

const external = { isExternal: true };

test("sharing a DRAFT document transitions it to SENT (donor parity)", () => {
  const plan = planDocumentShare({
    status: "DRAFT",
    isExternal: true,
    recipientEmail: "signer@example.invalid",
  });
  assert.deepEqual(plan, {
    ok: true,
    recipientEmail: "signer@example.invalid",
    nextStatus: "SENT",
    transitionedToSent: true,
  });
});

test("the SENT status the share produces is publicly readable, DRAFT is not", () => {
  const now = new Date();
  // This pair is the dead end: without the transition above, every non-invoice
  // document stayed DRAFT and /d/[token] 404'd for the signer.
  assert.equal(
    getPublicDocumentAccess({ status: "DRAFT", template: external }, "view", now).allowed,
    false,
  );
  assert.equal(
    getPublicDocumentAccess({ status: "SENT", template: external }, "view", now).allowed,
    true,
  );
  assert.equal(
    getPublicDocumentAccess({ status: "SENT", template: external }, "sign", now).allowed,
    true,
  );
});

test("re-sharing an already sent document does not re-transition", () => {
  for (const status of ["SENT", "VIEWED", "COMPLETED"]) {
    const plan = planDocumentShare({
      status,
      isExternal: true,
      recipientEmail: "signer@example.invalid",
    });
    assert.equal(plan.ok, true);
    if (!plan.ok) return;
    assert.equal(plan.transitionedToSent, false);
    assert.equal(plan.nextStatus, status);
  }
});

test("share gates: internal, cancelled/expired, missing recipient", () => {
  assert.deepEqual(
    planDocumentShare({ status: "DRAFT", isExternal: false, recipientEmail: "a@b.invalid" }),
    { ok: false, httpStatus: 400, error: "Internal documents cannot be shared publicly" },
  );
  for (const status of ["CANCELLED", "EXPIRED"]) {
    assert.deepEqual(
      planDocumentShare({ status, isExternal: true, recipientEmail: "a@b.invalid" }),
      {
        ok: false,
        httpStatus: 409,
        error: "Cancelled or expired documents cannot be shared",
      },
    );
  }
  assert.deepEqual(
    planDocumentShare({ status: "DRAFT", isExternal: true, recipientEmail: "   " }),
    {
      ok: false,
      httpStatus: 400,
      error: "Add a recipient email before sharing this document.",
    },
  );
});

test("both share routes reach the parked wording through one builder", () => {
  // Delivery is no longer parked: TenantConfig.resendSenderEmail exists and
  // both routes send. The parked words survive for the case that is still
  // real, a deployment with no mail backend, and both paths must arrive at
  // them the same way rather than each spelling out its own.
  const delivery = parkedDocumentDelivery();
  assert.equal(delivery.sent, false);
  assert.equal(delivery.mode, "dry-run");
  assert.equal(delivery.message, DOCUMENT_SHARE_PARKED_MESSAGE);
  assert.deepEqual(documentShareDelivery({ deliveryState: "unavailable" }), delivery);
  for (const route of [
    "app/api/documents/[id]/share/route.ts",
    "app/api/library/documents/[id]/share/route.ts",
  ]) {
    assert.match(
      readFileSync(route, "utf8"),
      /documentShareDelivery\(/,
      `${route} must not invent a fourth style`,
    );
  }
});

test("the producer is never told an email went out when delivery.sent is false", () => {
  const message = documentShareResultMessage(
    {
      to: "signer@example.invalid",
      transitionedToSent: true,
      // A signer, so "signing link" is the right noun. The wording follows the
      // template now: an invoice gets "client link", because its recipient
      // cannot sign it.
      requiresSignature: true,
      delivery: parkedDocumentDelivery(),
    },
    null,
  );
  assert.match(message, /No email went out/);
  assert.match(message, /signing link is now live/);
  assert.doesNotMatch(message, /Email (accepted|sent)/);

  const delivered = documentShareResultMessage({
    to: "signer@example.invalid",
    delivery: { sent: true },
  });
  assert.equal(delivered, "Email sent to signer@example.invalid.");
});

test("no document UI claims an email was accepted", () => {
  for (const file of [
    "components/documents/DocumentDetail.tsx",
    "components/documents/DocumentDashboard.tsx",
    "components/documents/DocumentCreator.tsx",
  ]) {
    const source = readFileSync(file, "utf8");
    assert.doesNotMatch(
      source,
      /[Ee]mail accepted for/,
      `${file} still reports a delivery that never happened`,
    );
  }
});

test("the share route performs the DRAFT to SENT write", () => {
  const source = readFileSync("app/api/documents/[id]/share/route.ts", "utf8");
  assert.match(source, /status: "SENT"/);
  assert.match(source, /documentShareDelivery\(sent\)/);
  // A send timestamp only when the provider actually returned an acceptance
  // id. The columns exist; claiming one on a failed send is the bug they used
  // to be left empty to avoid.
  assert.match(source, /lastEmailSentAt: sent\.id \? sharedAt : null/);
});

test("invalid public tokens render readable text, not a blank 404", () => {
  for (const file of ["app/d/[token]/not-found.tsx", "app/w9/[token]/not-found.tsx"]) {
    assert.ok(existsSync(file), `${file} is missing; notFound() renders an empty body`);
    const source = readFileSync(file, "utf8");
    assert.match(source, /Link not found/);
    assert.match(source, /not valid/);
  }
});

test("no document surface links to the nonexistent /doc/[token] route", () => {
  assert.equal(existsSync("app/doc"), false);
  for (const file of [
    "components/documents/DocumentDetail.tsx",
    "components/documents/DocumentDashboard.tsx",
    "app/app/production/projects/[id]/tabs/DocumentsTab.tsx",
  ]) {
    const source = readFileSync(file, "utf8");
    assert.doesNotMatch(
      source,
      /`\/doc\/\$\{/,
      `${file} links completed documents to a route that does not exist`,
    );
  }
});

// ---------------------------------------------------------------------------
// The FIRST half of the producer path: a document has to be creatable at all.
// ---------------------------------------------------------------------------

test("the real form's payload creates a document (crewMemberId: null)", () => {
  // Byte-for-byte the payload DocumentCreator sends for a non-crew template.
  // On unfixed code this failed with "expected string, received null" and no
  // producer could create any document, of any type, ever.
  const parsed = documentCreateSchema.safeParse({
    templateId: "cms8mffa2000j8cw351vxyxch",
    projectId: null,
    personId: null,
    formData: {},
    recipientName: "crawl5 UI Tester",
    recipientEmail: "crawl5-ui@example.invalid",
    crewMemberId: null,
  });
  assert.equal(parsed.success, true, parsed.success ? "" : parsed.error.issues[0]?.message);
});

test("every optional field on the create schema accepts an explicit null", () => {
  // Guards the whole class, not just the one field that broke. A client that
  // sends null for any optional key must not be rejected.
  for (const field of DOCUMENT_CREATE_NULLABLE_FIELDS) {
    const parsed = documentCreateSchema.safeParse({
      templateId: "tpl_1",
      [field]: null,
    });
    assert.equal(
      parsed.success,
      true,
      `${field} rejects an explicit null: ${parsed.success ? "" : parsed.error.issues[0]?.message}`,
    );
  }
});

test("a rejected create names the field instead of leaking raw Zod", () => {
  const parsed = documentCreateSchema.safeParse({
    templateId: "tpl_1",
    recipientEmail: "not-an-email",
  });
  assert.equal(parsed.success, false);
  if (parsed.success) return;
  const message = describeDocumentCreateError(parsed.error);
  assert.match(message, /recipientEmail/);
  assert.doesNotMatch(
    message,
    /^Invalid input: expected/,
    "the producer must not be shown a bare Zod type error",
  );
});

// ---------------------------------------------------------------------------
// The MIDDLE of the producer path: the document must not go out empty.
// ---------------------------------------------------------------------------

const NDA = DEFAULT_DOCUMENT_TEMPLATES.find((t) => t.slug === "nda")!;
const NDA_SCHEMA = NDA.fieldSchema as unknown as FieldSchema;

test("every default template declares fields the SIGNER owns", () => {
  // The admin creator renders only prefilledByAdmin fields
  // (FormRenderer: `if (isAdmin && !field.prefilledByAdmin) return null`).
  // Every default template field is prefilledByAdmin:false, so the public page
  // is the only place they can be collected. If that ever stops being true this
  // test should be revisited, not deleted.
  for (const template of DEFAULT_DOCUMENT_TEMPLATES) {
    const schema = template.fieldSchema as unknown as FieldSchema;
    assert.ok(
      signerFields(schema).length > 0,
      `${template.slug} has no signer-owned fields`,
    );
  }
});

test("an unfilled NDA cannot be signed, and every missing field is named", () => {
  const errors = signerRequiredFieldErrors(NDA_SCHEMA, {});
  assert.deepEqual(Object.keys(errors).sort(), [
    "effectiveDate",
    "receivingPartyName",
    "scope",
  ]);
  assert.equal(errors.receivingPartyName, "Receiving party is required");
});

test("a filled NDA passes the same rule", () => {
  const errors = signerRequiredFieldErrors(NDA_SCHEMA, {
    effectiveDate: "2026-08-15",
    receivingPartyName: "Northfork Post House",
    scope: "Unreleased campaign footage.",
  });
  assert.deepEqual(errors, {});
  // Whitespace is not an answer.
  assert.ok(
    Object.keys(
      signerRequiredFieldErrors(NDA_SCHEMA, {
        effectiveDate: "2026-08-15",
        receivingPartyName: "   ",
        scope: "x",
      }),
    ).includes("receivingPartyName"),
  );
});

test("the public page renders the signer's fields, not a read-only grid", () => {
  const source = readFileSync("app/d/[token]/page.tsx", "utf8");
  assert.match(source, /PublicDocumentForm/);
  assert.doesNotMatch(
    source,
    /<SignatureClickwrap/,
    "the clickwrap-only page could not collect any template field",
  );
  const form = readFileSync("components/documents/PublicDocumentForm.tsx", "utf8");
  assert.match(form, /isAdmin=\{false\}/, "donor parity: the signer form is FormRenderer isAdmin={false}");
});

test("the sign API enforces required fields server-side, not just in the browser", () => {
  const source = readFileSync("app/api/doc/[token]/sign/route.ts", "utf8");
  assert.match(source, /signerRequiredFieldErrors/);
  assert.match(source, /formData: mergedFormData/, "the signer's answers must be persisted");
});

// ---------------------------------------------------------------------------
// A failed load must never render as an empty list.
// ---------------------------------------------------------------------------

test("the documents dashboard does not swallow a failed load", () => {
  const source = readFileSync("components/documents/DocumentDashboard.tsx", "utf8");
  assert.doesNotMatch(source, /\/\/ silently fail/);
  assert.match(source, /loadFailed/);
  assert.match(source, /Your session expired/);
});
