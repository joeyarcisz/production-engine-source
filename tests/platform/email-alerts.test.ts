/**
 * lib/email-alerts.ts: the bounce/complaint alert and the morning digest
 * built on top of lib/email-ledger.ts's status tracking.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { afterEach, test } from "node:test";

import {
  ALERT_ROUTE,
  buildBounceAlert,
  buildDigest,
  maybeSendBounceAlert,
  runEmailDigest,
  type DigestRow,
} from "../../lib/email-alerts";
import { PLATFORM_REPLY_TO_EMAIL } from "../../lib/platform/mail";
import { startDatabase } from "./helpers/ephemeral-db";

const EM_DASH = "\u2014";
const originalResendApiKey = process.env.RESEND_API_KEY;
const originalFetch = globalThis.fetch;

afterEach(() => {
  if (originalResendApiKey === undefined) {
    delete process.env.RESEND_API_KEY;
  } else {
    process.env.RESEND_API_KEY = originalResendApiKey;
  }
  globalThis.fetch = originalFetch;
});

function assertNoEmDash(...values: string[]) {
  for (const value of values) {
    assert.equal(value.includes(EM_DASH), false, `unexpected em dash in: ${value}`);
  }
}

// ─── buildBounceAlert ───────────────────────────────────────────────────────

test("buildBounceAlert: bounced subject names the address", () => {
  const built = buildBounceAlert({
    kind: "bounced",
    toEmail: "gone@nowhere.example",
    subject: "Your invoice",
    reason: "Mailbox does not exist",
    sentAt: new Date("2026-09-23T10:00:00.000Z"),
    workspaceName: "Acme Films",
  });
  assert.equal(built.subject, "Email bounced: gone@nowhere.example");
  assertNoEmDash(built.subject, built.html, built.text);
});

test("buildBounceAlert: complained subject says marked as spam", () => {
  const built = buildBounceAlert({
    kind: "complained",
    toEmail: "annoyed@example.com",
    subject: "Your invoice",
    reason: null,
    sentAt: new Date("2026-09-23T10:00:00.000Z"),
    workspaceName: null,
  });
  assert.match(built.subject, /marked as spam/);
  assertNoEmDash(built.subject, built.html, built.text);
});

test("buildBounceAlert: html escapes a hostile subject", () => {
  const built = buildBounceAlert({
    kind: "bounced",
    toEmail: "a@b.com",
    subject: "<script>alert(1)</script>",
    reason: null,
    sentAt: new Date("2026-09-23T10:00:00.000Z"),
    workspaceName: null,
  });
  assert.equal(built.html.includes("<script>alert(1)</script>"), false);
  assert.match(built.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test("buildBounceAlert: text carries To/Email/Sent lines", () => {
  const sentAt = new Date("2026-09-23T10:00:00.000Z");
  const built = buildBounceAlert({
    kind: "bounced",
    toEmail: "gone@nowhere.example",
    subject: "Your invoice",
    reason: "Mailbox does not exist",
    sentAt,
    workspaceName: null,
  });
  assert.match(built.text, /^To: gone@nowhere\.example$/m);
  assert.match(built.text, /^Email: Your invoice$/m);
  assert.match(built.text, /^Sent: /m);
  assertNoEmDash(built.text);
});

// ─── buildDigest ────────────────────────────────────────────────────────────

function digestRows(): DigestRow[] {
  const base = { subject: "Update", failReason: null };
  return [
    {
      ...base,
      toEmail: "bounced@example.com",
      sentAt: new Date("2026-09-22T09:00:00.000Z"),
      status: "bounced",
      openedAt: null,
      openCount: 0,
      clickedAt: null,
      clickCount: 0,
      failReason: "Mailbox does not exist",
    },
    {
      ...base,
      toEmail: "delivered@example.com",
      sentAt: new Date("2026-09-22T10:00:00.000Z"),
      status: "delivered",
      openedAt: null,
      openCount: 0,
      clickedAt: null,
      clickCount: 0,
    },
    {
      ...base,
      toEmail: "opened@example.com",
      sentAt: new Date("2026-09-22T11:00:00.000Z"),
      status: "delivered",
      openedAt: new Date("2026-09-22T11:30:00.000Z"),
      openCount: 3,
      clickedAt: null,
      clickCount: 0,
    },
    {
      ...base,
      toEmail: "sent-only@example.com",
      sentAt: new Date("2026-09-22T12:00:00.000Z"),
      status: "sent",
      openedAt: null,
      openCount: 0,
      clickedAt: null,
      clickCount: 0,
    },
  ];
}

test("buildDigest: needs-attention rows come first in html and text", () => {
  const built = buildDigest({ rows: digestRows(), workspaceName: "Acme Films", day: "Tue, Sep 22" });
  const needsAt = built.html.indexOf("Needs attention");
  const bouncedAt = built.html.indexOf("bounced@example.com");
  const everythingElseAt = built.html.indexOf("Everything else");
  const deliveredAt = built.html.indexOf("delivered@example.com");
  assert.ok(needsAt >= 0 && needsAt < bouncedAt);
  assert.ok(bouncedAt < everythingElseAt);
  assert.ok(everythingElseAt < deliveredAt);

  const textBouncedAt = built.text.indexOf("bounced@example.com");
  const textDeliveredAt = built.text.indexOf("delivered@example.com");
  assert.ok(textBouncedAt >= 0 && textBouncedAt < textDeliveredAt);
  assertNoEmDash(built.subject, built.html, built.text);
});

test("buildDigest: subject says needs attention when any row bounced", () => {
  const built = buildDigest({ rows: digestRows(), workspaceName: null, day: "Tue, Sep 22" });
  assert.match(built.subject, /needs attention/);
});

test("buildDigest: subject is a sent/opened count with no bad rows", () => {
  const rows = digestRows().filter((r) => r.status !== "bounced");
  const built = buildDigest({ rows, workspaceName: null, day: "Tue, Sep 22" });
  assert.equal(built.subject, "Email report Tue, Sep 22: 3 sent, 1 opened");
});

test("buildDigest: counts line matches the fixture", () => {
  const built = buildDigest({ rows: digestRows(), workspaceName: null, day: "Tue, Sep 22" });
  // 4 sent, delivered counts "delivered" status OR any opened row: 2 (delivered + opened),
  // 1 opened, 0 clicked, 1 bounced or spam.
  assert.match(built.text, /4 sent · 2 delivered · 1 opened · 0 clicked · 1 bounced or spam/);
});

test("buildDigest: an openCount above 1 shows the opens count", () => {
  const built = buildDigest({ rows: digestRows(), workspaceName: null, day: "Tue, Sep 22" });
  assert.match(built.html, /3 opens/);
  assert.match(built.text, /3 opens/);
});

test("buildDigest: never an em dash", () => {
  const built = buildDigest({ rows: digestRows(), workspaceName: "Acme Films", day: "Tue, Sep 22" });
  assertNoEmDash(built.subject, built.html, built.text);
});

// ─── maybeSendBounceAlert ───────────────────────────────────────────────────

function noSendFetch(): typeof fetch {
  return (() => {
    throw new Error("maybeSendBounceAlert must not reach the network here");
  }) as typeof fetch;
}

test("maybeSendBounceAlert: no send when the status is not bounced or complained", async () => {
  process.env.RESEND_API_KEY = "test_dummy_key";
  globalThis.fetch = noSendFetch();
  await maybeSendBounceAlert({
    route: "test:route",
    tenantId: null,
    refKind: null,
    refId: null,
    status: "delivered",
    previousStatus: "sent",
    toEmail: "a@b.com",
    subject: "s",
    sentAt: new Date(),
    failReason: null,
  });
});

test("maybeSendBounceAlert: no send when previousStatus already equals status", async () => {
  process.env.RESEND_API_KEY = "test_dummy_key";
  globalThis.fetch = noSendFetch();
  await maybeSendBounceAlert({
    route: "test:route",
    tenantId: null,
    refKind: null,
    refId: null,
    status: "bounced",
    previousStatus: "bounced",
    toEmail: "a@b.com",
    subject: "s",
    sentAt: new Date(),
    failReason: "already bounced",
  });
});

test("maybeSendBounceAlert: no send when the route is itself an alert route", async () => {
  process.env.RESEND_API_KEY = "test_dummy_key";
  globalThis.fetch = noSendFetch();
  await maybeSendBounceAlert({
    route: `${ALERT_ROUTE}/digest`,
    tenantId: null,
    refKind: null,
    refId: null,
    status: "bounced",
    previousStatus: "sent",
    toEmail: "a@b.com",
    subject: "s",
    sentAt: new Date(),
    failReason: "bad address",
  });
});

test("maybeSendBounceAlert: platform mail sends once, to PLATFORM_REPLY_TO_EMAIL", async () => {
  process.env.RESEND_API_KEY = "test_dummy_key";
  const calls: Array<{ body: string }> = [];
  globalThis.fetch = (async (_url: unknown, options: RequestInit) => {
    calls.push({ body: String(options.body) });
    return new Response(
      JSON.stringify({ name: "validation_error", statusCode: 400, message: "stubbed, not a real send" }),
      { status: 400, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;

  await maybeSendBounceAlert({
    route: "test:route",
    tenantId: null,
    refKind: null,
    refId: null,
    status: "bounced",
    previousStatus: "sent",
    toEmail: "gone@nowhere.example",
    subject: "Your invoice",
    sentAt: new Date(),
    failReason: "Mailbox does not exist",
  });

  assert.equal(calls.length, 1);
  const payload = JSON.parse(calls[0].body);
  const recipients: string[] = Array.isArray(payload.to) ? payload.to : [payload.to];
  assert.ok(
    recipients.some((r) => r.toLowerCase().includes(PLATFORM_REPLY_TO_EMAIL.toLowerCase())),
    `expected ${PLATFORM_REPLY_TO_EMAIL} among recipients: ${JSON.stringify(recipients)}`,
  );
});

// ─── runEmailDigest (DB-backed) ─────────────────────────────────────────────

test("runEmailDigest (DB-backed)", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  // No RESEND_API_KEY: sendEmail short-circuits to "unavailable" without
  // reaching the network, so this exercises grouping and the audience gate
  // without ever sending real mail.
  delete process.env.RESEND_API_KEY;
  globalThis.fetch = noSendFetch();

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { recordEmailSend } = await import("../../lib/email-ledger");

    const run = randomBytes(4).toString("hex");

    const owned = await prismaUnsafe.tenant.create({
      data: { slug: `digest-owned-${run}`, name: "Owned Workspace" },
    });
    await withTenant({ tenantId: owned.id }, () =>
      prismaUnsafe.membership.create({
        data: {
          tenantId: owned.id,
          clerkUserId: `user-owner-${run}`,
          email: "joey@gearedlikeamachine.com",
          role: "OWNER",
        },
      }),
    );

    const unowned = await prismaUnsafe.tenant.create({
      data: { slug: `digest-unowned-${run}`, name: "Someone Else's Workspace" },
    });
    await withTenant({ tenantId: unowned.id }, () =>
      prismaUnsafe.membership.create({
        data: {
          tenantId: unowned.id,
          clerkUserId: `user-owner-${run}-2`,
          email: "customer@elsewhere.com",
          role: "OWNER",
        },
      }),
    );

    await withTenant({ tenantId: owned.id }, () =>
      recordEmailSend({
        providerId: `digest-${run}-owned`,
        route: "test:digest",
        to: "recipient@example.org",
        subject: "Hello from owned",
      }),
    );
    await withTenant({ tenantId: unowned.id }, () =>
      recordEmailSend({
        providerId: `digest-${run}-unowned`,
        route: "test:digest",
        to: "recipient@example.org",
        subject: "Hello from unowned",
      }),
    );
    // An alert-route send must never feed the digest it would otherwise
    // report on.
    await withTenant({ tenantId: owned.id }, () =>
      recordEmailSend({
        providerId: `digest-${run}-alert`,
        route: `${ALERT_ROUTE}/bounce`,
        to: "recipient@example.org",
        subject: "Alert about an alert",
      }),
    );

    const before = process.env.EMAIL_REPORTS_ALL_WORKSPACES;
    delete process.env.EMAIL_REPORTS_ALL_WORKSPACES;
    try {
      const result = await runEmailDigest(new Date());
      // Both owned and unowned rows are within the window and neither is an
      // alert route, so both count toward `rows`; only the owned workspace's
      // owner is a platform owner, so only it should have produced a digest
      // attempt (sendEmail is unavailable, so `digests` itself stays 0, but
      // the grouping and gate ran without touching the unowned workspace).
      assert.equal(result.rows, 2);

      // A busy day can pass the old 2000-row cap; every send is counted.
      await prismaUnsafe.emailSend.createMany({
        data: Array.from({ length: 2005 }, (_, i) => ({
          providerId: `digest-${run}-bulk-${i}`,
          route: "test:digest",
          toEmail: "recipient@example.org",
          subject: `Bulk ${i}`,
          senderTenantId: unowned.id,
        })),
      });
      assert.equal((await runEmailDigest(new Date())).rows, 2007);
    } finally {
      if (before === undefined) delete process.env.EMAIL_REPORTS_ALL_WORKSPACES;
      else process.env.EMAIL_REPORTS_ALL_WORKSPACES = before;
    }
  } finally {
    const { prismaUnsafe } = await import("../../lib/prisma");
    await prismaUnsafe.$disconnect();
    await db.stop();
  }
});
