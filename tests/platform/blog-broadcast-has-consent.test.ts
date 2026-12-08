import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  blogUnsubscribeToken,
  blogUnsubscribeUrl,
  readBlogUnsubscribeToken,
  usableMailingAddress,
} from "@/lib/blog-subscription";

/**
 * The blog broadcast had consent at neither end.
 *
 * POST /api/blog/notify mails a published post to every Contact carrying
 * `blogSubscriber: true`. That is commercial email. Nothing in the product ever
 * set that flag, nothing ever cleared it, and the message carried no way out:
 * no unsubscribe link and no postal address, neither of which PE could even
 * store. The blog manager showed the subscriber count and the Notify button the
 * whole time, and `RATE_LIMITS.blogSubscribe` had been declared for a route
 * that did not exist.
 *
 * A workspace whose contacts carry the flag from a donor export or a hand-run
 * update pressed Notify and sent mail nobody could stop.
 */

// getSessionSecret enforces 32+ characters, so the fixture has to clear it.
process.env.SESSION_SECRET ??= "test-secret-for-blog-unsubscribe-tokens-0123456789";

const NOTIFY = readFileSync("app/api/blog/notify/route.ts", "utf8");
const SUBSCRIBE = readFileSync(
  "app/api/blog/[tenant]/subscribe/route.ts",
  "utf8",
);
const UNSUBSCRIBE = readFileSync(
  "app/api/blog/[tenant]/unsubscribe/route.ts",
  "utf8",
);
const PAGE = readFileSync("app/unsubscribe/[tenant]/page.tsx", "utf8");
const CONFIRM = readFileSync(
  "app/unsubscribe/[tenant]/UnsubscribeConfirm.tsx",
  "utf8",
);
const SECTIONS = readFileSync("lib/section-permissions.ts", "utf8");

test("a token only verifies for the contact and the workspace it was minted for", () => {
  const token = blogUnsubscribeToken("tenant-a", "contact-1");
  assert.equal(readBlogUnsubscribeToken("tenant-a", token), "contact-1");
  // Another workspace cannot replay it, which is what makes the unsubscribe
  // route's tenant scope a check rather than a lookup.
  assert.equal(readBlogUnsubscribeToken("tenant-b", token), null);
});

test("a token cannot be edited into another contact", () => {
  const token = blogUnsubscribeToken("tenant-a", "contact-1");
  const signature = token.slice(token.lastIndexOf(".") + 1);
  assert.equal(
    readBlogUnsubscribeToken("tenant-a", `contact-2.${signature}`),
    null,
  );
});

test("malformed tokens are refused, not thrown on", () => {
  for (const bad of ["", ".", "no-separator", "contact-1.", ".sig", "contact-1.x"]) {
    assert.equal(readBlogUnsubscribeToken("tenant-a", bad), null, bad);
  }
});

test("the unsubscribe link is absolute and carries the workspace", () => {
  const url = blogUnsubscribeUrl(
    "https://app.example.com/",
    "northline",
    "contact-1.abc",
  );
  // A trailing slash on the configured site URL must not produce a double one.
  assert.equal(
    url,
    "https://app.example.com/unsubscribe/northline?token=contact-1.abc",
  );
});

test("a blank mailing address is not a mailing address", () => {
  assert.equal(usableMailingAddress(null), null);
  assert.equal(usableMailingAddress("   "), null);
  assert.equal(usableMailingAddress(" 1 Trinity St "), "1 Trinity St");
});

test("the broadcast refuses to send without a postal address", () => {
  assert.match(NOTIFY, /usableMailingAddress\(config\?\.mailingAddress\)/);
  assert.match(NOTIFY, /if \(!mailingAddress\) \{/);
  assert.match(NOTIFY, /status: 422/);
  // And the refusal lands before any send, not after some subscribers got mail.
  const refusalAt = NOTIFY.indexOf("if (!mailingAddress)");
  const sendAt = NOTIFY.indexOf("sendEmail(");
  assert.ok(refusalAt > 0 && refusalAt < sendAt);
});

test("every message carries its own recipient's opt-out", () => {
  // One shared link would unsubscribe whoever clicked it first, so the token
  // is minted per contact inside the send loop.
  assert.match(NOTIFY, /blogUnsubscribeToken\(tenantId, subscriber\.id\)/);
  assert.match(NOTIFY, /blogUnsubscribeUrl\(/);
  assert.match(NOTIFY, /\$\{escapeHtml\(mailingAddress\)\}/);
  // The contact id has to be selected for the token to exist at all.
  assert.match(NOTIFY, /select: \{ id: true, email: true \}/);
});

test("unsubscribing is a POST, because scanners follow links", () => {
  assert.match(UNSUBSCRIBE, /export async function POST\(/);
  assert.doesNotMatch(UNSUBSCRIBE, /export async function GET\(/);
  // The page verifies to decide what to render and never writes.
  assert.match(PAGE, /readBlogUnsubscribeToken\(tenant\.id, token\)/);
  assert.doesNotMatch(PAGE, /prisma\./);
  assert.match(CONFIRM, /method: "POST"/);
});

test("clicking twice still reports success", () => {
  // updateMany, so a row already off the list or no longer there is not an
  // error. A recipient who clicks the link in two emails is told both times.
  assert.match(UNSUBSCRIBE, /prisma\.contact\.updateMany\(/);
  assert.match(UNSUBSCRIBE, /data: \{ blogSubscriber: false \}/);
});

test("the public routes are rate limited on the declared limit", () => {
  for (const [name, source] of [
    ["subscribe", SUBSCRIBE],
    ["unsubscribe", UNSUBSCRIBE],
  ] as const) {
    assert.match(source, /rateLimitGuard\(RATE_LIMITS\.blogSubscribe\)/, name);
    assert.match(source, /if \(limited\.blocked\) return limited\.response;/, name);
  }
});

test("a stranger writes an address and nothing else", () => {
  const create = SUBSCRIBE.slice(SUBSCRIBE.indexOf("prisma.contact.create("));
  assert.match(create, /blogSubscriber: true/);
  // Name is derived from the email rather than taken from the form, so the
  // producer's address book never carries free text from the open web.
  assert.match(create, /name: email,/);
  for (const field of ["company", "notes", "phone", "title"]) {
    assert.doesNotMatch(create, new RegExp(`\\b${field}:`), field);
  }
});

test("the subscribe form is not an address-book oracle", () => {
  // One answer for a new subscriber, a returning one, and an address that
  // already belongs to a client of that workspace.
  assert.match(SUBSCRIBE, /const ACCEPTED = \{/);
  const returns = [...SUBSCRIBE.matchAll(/NextResponse\.json\(ACCEPTED\)/g)];
  assert.ok(returns.length >= 2, "the blocked and the saved paths share one answer");
});

test("the reader-facing routes are not gated behind an admin role", () => {
  // The old blanket /api/blog entry declared every POST in the namespace
  // admin-only. An unsubscribe link an admin has to click is not one.
  assert.doesNotMatch(SECTIONS, /prefix: "\/api\/blog",\s*\n\s*methods:/);
  assert.match(SECTIONS, /prefix: "\/api\/blog\/notify"/);
  assert.match(SECTIONS, /prefix: "\/api\/blog\/posts"/);
});
