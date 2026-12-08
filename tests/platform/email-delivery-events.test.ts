import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  isProviderMessageId,
  nextDeliveryStatus,
  parseDeliveryEvent,
  readBounceReason,
} from "@/lib/email-delivery-events";

/**
 * CallSheetRecipient and TalentCallSheetRecipient both carry emailStatus,
 * emailDeliveredAt and an index on emailProviderId labelled "for
 * delivery-webhook correlation". There was no webhook. The producer's worklist
 * groups a recipient as not delivered on bounced, complained or failed, and
 * only failed could ever be set: that is Resend refusing the request, not a
 * mailbox rejecting the mail. A real bounce left the one person who never got
 * the call sheet sitting in "sent, not opened" beside everyone who simply had
 * not read it yet.
 */

const EMAIL_ID = "4ef9a417-02e9-4d39-ad75-9611e0fcc33c";

function event(type: string, extra: Record<string, unknown> = {}) {
  return {
    type,
    created_at: "2026-08-13T14:30:00.000Z",
    data: { email_id: EMAIL_ID, to: ["gaffer@example.com"], ...extra },
  };
}

test("the four events that change a row are read", () => {
  const expected = {
    "email.sent": "sent",
    "email.delivered": "delivered",
    "email.bounced": "bounced",
    "email.complained": "complained",
  };
  for (const [type, status] of Object.entries(expected)) {
    const parsed = parseDeliveryEvent(event(type));
    assert.equal(parsed?.status, status, type);
    assert.equal(parsed?.emailId, EMAIL_ID);
    assert.equal(parsed?.at?.toISOString(), "2026-08-13T14:30:00.000Z");
  }
});

test("opens and clicks are read and deliberately record nothing", () => {
  // firstViewedAt comes from an actual request for the call sheet page. Apple
  // Mail Privacy Protection fetches tracking pixels for every recipient, so an
  // open would mark everyone as having looked.
  for (const type of ["email.opened", "email.clicked"]) {
    const parsed = parseDeliveryEvent(event(type));
    assert.equal(parsed?.status, null, type);
    // Parsed, not discarded, so the route can log what it chose to ignore.
    assert.equal(parsed?.type, type);
  }
});

test("a delivery delay is not a failure", () => {
  // The receiving server asked Resend to try again. Marking it undelivered
  // puts a crew member in the red panel ten minutes before it arrives.
  assert.equal(parseDeliveryEvent(event("email.delivery_delayed"))?.status, null);
});

test("a body with no usable email id is not correlated", () => {
  for (const bad of [
    null,
    "nope",
    {},
    { type: "email.delivered" },
    { type: "email.delivered", data: {} },
    { type: "email.delivered", data: { email_id: "not-a-uuid" } },
    { type: "email.delivered", data: { email_id: 42 } },
    { data: { email_id: EMAIL_ID } },
  ]) {
    assert.equal(parseDeliveryEvent(bad), null, JSON.stringify(bad));
  }
});

test("the id is shape-checked before anything queries on it", () => {
  assert.ok(isProviderMessageId(EMAIL_ID));
  assert.ok(isProviderMessageId(EMAIL_ID.toUpperCase()));
  for (const bad of ["", "x", `${EMAIL_ID}x`, "' OR 1=1 --", null, 7, {}]) {
    assert.equal(isProviderMessageId(bad), false, String(bad));
  }
  const resolver = readFileSync("lib/public-tokens.ts", "utf8");
  assert.match(
    resolver,
    /if \(!isProviderMessageId\(providerMessageId\)\) return null;/,
  );
});

test("a missing timestamp is not invented", () => {
  const parsed = parseDeliveryEvent({
    type: "email.delivered",
    data: { email_id: EMAIL_ID },
  });
  assert.equal(parsed?.at, null);
  // The route falls back to arrival time rather than storing a null.
  const route = readFileSync("app/api/webhooks/resend/events/route.ts", "utf8");
  assert.match(route, /event\.at \?\? new Date\(\)/);
});

test("a status only moves forward", () => {
  assert.equal(nextDeliveryStatus("pending", "sent"), "sent");
  assert.equal(nextDeliveryStatus("sent", "delivered"), "delivered");
  assert.equal(nextDeliveryStatus("pending", "delivered"), "delivered");
  // Webhooks arrive out of order; a late "sent" must not undo a delivery.
  assert.equal(nextDeliveryStatus("delivered", "sent"), null);
  assert.equal(nextDeliveryStatus("sent", "sent"), null);
});

test("a bounce is never erased by a later delivered", () => {
  for (const terminal of ["bounced", "complained", "failed"]) {
    assert.equal(nextDeliveryStatus(terminal, "delivered"), null, terminal);
    assert.equal(nextDeliveryStatus(terminal, "sent"), null, terminal);
  }
});

test("a failure beats anything the row already says", () => {
  assert.equal(nextDeliveryStatus("delivered", "bounced"), "bounced");
  assert.equal(nextDeliveryStatus("sent", "complained"), "complained");
});

test("the producer gets the reason, bounded", () => {
  assert.equal(
    readBounceReason(event("email.bounced", { bounce: { message: "Mailbox does not exist" } })),
    "Mailbox does not exist",
  );
  // Resend does not always send a message; the subtype still names the cause.
  assert.equal(
    readBounceReason(event("email.bounced", { bounce: { subType: "SuppressedRecipient" } })),
    "SuppressedRecipient",
  );
  assert.equal(readBounceReason(event("email.bounced")), null);
  const long = readBounceReason(
    event("email.bounced", { bounce: { message: "x".repeat(2000) } }),
  );
  assert.equal(long?.length, 500);
});

test("the signature is checked before the body is parsed", () => {
  const route = readFileSync("app/api/webhooks/resend/events/route.ts", "utf8");
  const body = route.slice(route.indexOf("export async function POST"));
  const verifyAt = body.indexOf("verifyResendSignature");
  const parseAt = body.indexOf("JSON.parse");
  assert.ok(verifyAt > 0 && parseAt > verifyAt, "unsigned bytes never reach a parser");
  assert.match(body, /status: 401/);
  // Same secret and same verifier as the inbound reply webhook, which fails
  // closed when the secret is absent.
  assert.match(body, /RESEND_WEBHOOK_SIGNING_SECRET/);
});

test("the unscoped lookup stays in the one sanctioned module", () => {
  const route = readFileSync("app/api/webhooks/resend/events/route.ts", "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(route, /prismaUnsafe/);
  assert.match(route, /resolveDeliveryRecipient/);
  const resolver = readFileSync("lib/public-tokens.ts", "utf8");
  assert.match(resolver, /export async function resolveDeliveryRecipient/);
  // Exact equality on the indexed column, never a list or a filterless read.
  assert.match(resolver, /where: \{ emailProviderId: providerMessageId \}/);
});

test("both recipient tables are covered", () => {
  const resolver = readFileSync("lib/public-tokens.ts", "utf8");
  assert.match(resolver, /prismaUnsafe\.callSheetRecipient\.findFirst/);
  assert.match(resolver, /prismaUnsafe\.talentCallSheetRecipient\.findFirst/);
  const route = readFileSync("app/api/webhooks/resend/events/route.ts", "utf8");
  assert.match(route, /prisma\.callSheetRecipient\.updateMany/);
  assert.match(route, /prisma\.talentCallSheetRecipient\.updateMany/);
});

test("the write runs inside the workspace it belongs to", () => {
  const route = readFileSync("app/api/webhooks/resend/events/route.ts", "utf8");
  assert.match(route, /withTenant\(\{ tenantId: recipient\.tenantId \}/);
  // A suspended workspace's rows are not written, and the webhook does not
  // announce that to an outside party either.
  assert.match(route, /if \(!isWritable\(recipient\.tenantStatus\)\) return ACCEPTED;/);
});

test("a delivery we cannot file is accepted, not retried forever", () => {
  const route = readFileSync("app/api/webhooks/resend/events/route.ts", "utf8");
  // Unknown id, ignored type, unparseable signed body, a status that would
  // move backwards, a suspended workspace: all 200.
  const statuses = [...route.matchAll(/status: (\d{3})/g)].map((m) => m[1]);
  assert.deepEqual(
    [...new Set(statuses)].sort(),
    ["401", "500"],
    "the only non-200 answers are a bad signature and our own failure",
  );
  // Only our own failure asks Resend to try again.
  assert.match(route, /logError\(\{ route: ROUTE \}, error\);\s*\n\s*return NextResponse\.json\(\{ error: "Server error" \}, \{ status: 500 \}\);/);
});

test("the send route's promise is now kept", () => {
  const send = readFileSync(
    "app/api/production/callsheets/[id]/send/route.ts",
    "utf8",
  );
  // The comment that described a webhook that did not exist.
  assert.match(send, /Webhook events later upgrade `sent` to `delivered`/);
  assert.match(send, /emailProviderId: result\.id/);
});

test("the worklist's failure statuses are now reachable", () => {
  const list = readFileSync(
    "app/api/production/callsheets/[id]/recipients/route.ts",
    "utf8",
  );
  // These three are what put a recipient in the red panel, and two of them had
  // no writer anywhere in the codebase.
  assert.match(list, /r\.emailStatus === "bounced"/);
  assert.match(list, /r\.emailStatus === "complained"/);
  const events = readFileSync("lib/email-delivery-events.ts", "utf8");
  assert.match(events, /if \(type === "email\.bounced"\) return "bounced";/);
  assert.match(events, /if \(type === "email\.complained"\) return "complained";/);
});
