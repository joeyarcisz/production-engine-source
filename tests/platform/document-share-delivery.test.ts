import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  DOCUMENT_SHARE_PARKED_MESSAGE,
  documentShareDelivery,
  documentShareEmail,
  documentShareResultMessage,
  planDocumentShare,
} from "@/lib/document-share";

/**
 * Sharing a document for signature was the one external thing the product
 * would not do. The CLONE-NOTE gave the reason: outbound tenant email was
 * disabled pending per-tenant sender configuration. That configuration is
 * `TenantConfig.resendSenderEmail` and `TenantConfig.bccEmail`, it had existed
 * for months, and roughly twenty routes were already sending through it:
 * estimates to clients, treatments, equipment lists, call sheets to crew and
 * to talent. A producer could email a client a priced estimate and could not
 * email that same client the agreement.
 *
 * The note is why nobody noticed. A missing feature gets found; a documented
 * reason for its absence reads as settled.
 */

const ROUTE = "app/api/documents/[id]/share/route.ts";
const LIBRARY = "app/api/library/documents/[id]/share/route.ts";
const code = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");

test("only an accepted send is reported as sent", () => {
  assert.deepEqual(documentShareDelivery({ deliveryState: "accepted" }), {
    requested: true,
    sent: true,
    mode: "live",
    message: "",
  });
  for (const state of ["rejected", "unconfirmed", "failed"] as const) {
    const delivery = documentShareDelivery({ deliveryState: state });
    assert.equal(delivery.sent, false, state);
    assert.match(delivery.message, /did not go out/);
    // The link still works, and the producer is told to use it.
    assert.match(delivery.message, /copied and sent by hand/);
  }
});

test("no mail backend keeps the words it always had", () => {
  // This is the only case that was ever true before, and it is still reachable
  // on a deployment with no RESEND_API_KEY. It must not read as a failure.
  const delivery = documentShareDelivery({ deliveryState: "unavailable" });
  assert.deepEqual(delivery, {
    requested: true,
    sent: false,
    mode: "dry-run",
    message: DOCUMENT_SHARE_PARKED_MESSAGE,
  });
});

test("the producer is told what actually happened", () => {
  assert.equal(
    documentShareResultMessage({
      to: "dana@example.com",
      transitionedToSent: true,
      delivery: documentShareDelivery({ deliveryState: "accepted" }),
    }),
    "Email sent to dana@example.com.",
  );
  const failed = documentShareResultMessage({
    to: "dana@example.com",
    transitionedToSent: true,
    requiresSignature: true,
    delivery: documentShareDelivery({ deliveryState: "rejected" }),
  });
  assert.match(failed, /No email went out/);
  assert.match(failed, /signing link is now live/);
});

test("a document nobody signs is not called a signing link", () => {
  // An invoice does not ask the client for a signature, and the page they open
  // says so. The producer was still told a signing link was live.
  const invoice = documentShareResultMessage({
    to: "dana@example.com",
    transitionedToSent: true,
    requiresSignature: false,
    delivery: documentShareDelivery({ deliveryState: "rejected" }),
  });
  assert.match(invoice, /client link is now live/);
  assert.doesNotMatch(invoice, /signing/);

  // A response that predates the field, or one from another share endpoint,
  // must not invent a signature requirement.
  const unknown = documentShareResultMessage({
    to: "dana@example.com",
    transitionedToSent: false,
    delivery: documentShareDelivery({ deliveryState: "rejected" }),
  });
  assert.doesNotMatch(unknown, /signing/);
});

test("the email asks for a signature only when the template does", () => {
  const signable = documentShareEmail({
    companyName: "Beta Walk Films",
    documentTitle: "Crew Deal Memo",
    recipientName: "Dana",
    url: "https://production-engine.com/d/abc",
    requiresSignature: true,
  });
  assert.match(signable.html, /to review and sign\./);
  assert.match(signable.text, /to review and sign\./);

  // The client opening this one reads "This document is available for review
  // and does not require an electronic signature." The email used to tell
  // them to sign it.
  const invoice = documentShareEmail({
    companyName: "Beta Walk Films",
    documentTitle: "Client Invoice",
    recipientName: "Dana",
    url: "https://production-engine.com/d/abc",
    requiresSignature: false,
  });
  assert.match(invoice.html, /to review\./);
  assert.doesNotMatch(invoice.html, /sign/);
  assert.doesNotMatch(invoice.text, /sign/);

  // The company-document share endpoint sends policies and certificates and
  // passes no flag. It must not ask for a signature either.
  const library = documentShareEmail({
    companyName: "Beta Walk Films",
    documentTitle: "Certificate of Insurance",
    recipientName: null,
    url: "https://production-engine.com/cs/abc",
  });
  assert.doesNotMatch(library.html, /sign/);
});

test("a document title cannot inject a header or markup", () => {
  const mail = documentShareEmail({
    companyName: "Geared Like A Machine",
    documentTitle: "Location\r\nBcc: attacker@example.com",
    recipientName: "Dana <script>alert(1)</script>",
    url: "https://production-engine.com/d/abc123",
  });
  assert.doesNotMatch(mail.subject, /[\r\n]/);
  assert.doesNotMatch(mail.html, /<script>/);
  // The token appears once, in the link, and nowhere a forwarder would find it
  // by accident.
  assert.equal(mail.html.split("abc123").length - 1, 1);
  assert.match(mail.text, /do not forward/i);
});

test("an unnamed recipient still gets a greeting", () => {
  const mail = documentShareEmail({
    companyName: "Geared Like A Machine",
    documentTitle: "Crew Deal Memo",
    recipientName: null,
    url: "https://production-engine.com/d/abc",
  });
  assert.match(mail.html, /<p>Hi,<\/p>/);
  assert.match(mail.subject, /^Crew Deal Memo from Geared Like A Machine$/);
});

test("the link goes live whether or not the mail does", () => {
  // getPublicDocumentAccess rejects DRAFT, so gating the transition on the send
  // would hand a producer a dead link every time Resend hiccuped, on the one
  // path where copying the link is the documented fallback.
  const source = code(ROUTE);
  const transitionAt = source.indexOf('status: "SENT" as const');
  const sendAt = source.indexOf("await sendEmail(");
  assert.ok(
    transitionAt > 0 && sendAt > transitionAt,
    "the status change lands first",
  );
  assert.doesNotMatch(source, /isEmailAccepted[\s\S]*status: "SENT"/);
});

test("both share routes send through the tenant's own identity", () => {
  for (const path of [ROUTE, LIBRARY]) {
    const source = code(path);
    assert.match(source, /resendSenderEmail/, path);
    assert.match(source, /PLATFORM_MAIL_FROM/, path);
    // A tenant opts into its own oversight copy; there is no platform bcc.
    assert.match(
      source,
      /mailConfig\?\.bccEmail \? \{ bcc: mailConfig\.bccEmail \}/,
      path,
    );
    assert.match(source, /RATE_LIMITS\.emailSend/, path);
  }
});

test("a library share with no email requested claims no attempt", () => {
  const source = code(LIBRARY);
  // Creating a share link without ticking the box is not a failed send, and
  // reporting one would be the same class of untruth in reverse.
  assert.match(
    source,
    /parsed\.data\.sendEmail && Boolean\(parsed\.data\.recipientEmail\)/,
  );
  assert.ok(
    source.indexOf("rateLimitGuard(RATE_LIMITS.emailSend)") <
      source.indexOf("companyDocumentShare.create"),
  );
});

test("the share columns that existed for this are written", () => {
  const source = code(ROUTE);
  // Document.lastEmailProviderId has its own index and had never held a value,
  // because nothing sent. It is the handle a delivery webhook correlates on.
  assert.match(source, /lastEmailProviderId: sent\.id/);
  assert.match(source, /lastEmailError: sent\.error/);
  assert.match(source, /lastEmailSentAt: sent\.id \? sharedAt : null/);
});

test("the plan itself is unchanged", () => {
  // Sending is new; who may be sent to is not.
  assert.equal(
    planDocumentShare({
      status: "DRAFT",
      isExternal: false,
      recipientEmail: "a@b.co",
    }).ok,
    false,
  );
  assert.equal(
    planDocumentShare({
      status: "CANCELLED",
      isExternal: true,
      recipientEmail: "a@b.co",
    }).ok,
    false,
  );
  assert.equal(
    planDocumentShare({
      status: "DRAFT",
      isExternal: true,
      recipientEmail: "  ",
    }).ok,
    false,
  );
  const plan = planDocumentShare({
    status: "DRAFT",
    isExternal: true,
    recipientEmail: "dana@example.com",
  });
  assert.deepEqual(plan, {
    ok: true,
    recipientEmail: "dana@example.com",
    nextStatus: "SENT",
    transitionedToSent: true,
  });
});
