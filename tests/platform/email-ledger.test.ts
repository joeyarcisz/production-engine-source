/**
 * What happened to every email PE sent (lib/email-ledger.ts), plus the
 * sendEmail short-circuit (lib/resend-client.ts) that never even asks Resend
 * to try a message that can only bounce.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { afterEach, test } from "node:test";

import { isUndeliverableAddress } from "../../lib/email-ledger";
import { startDatabase } from "./helpers/ephemeral-db";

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

test("isUndeliverableAddress: reserved demo domains only", () => {
  for (const address of [
    "a@b.example",
    "x@example.com",
    "y@foo.test",
    "z@bar.invalid",
    "",
    "nodomain",
  ]) {
    assert.equal(isUndeliverableAddress(address), true, address);
  }
  for (const address of ["producer@harborcut.co", "joey@gearedlikeamachine.com"]) {
    assert.equal(isUndeliverableAddress(address), false, address);
  }
});

test("sendEmail: every recipient reserved is rejected without ever calling Resend", async () => {
  process.env.RESEND_API_KEY = "test_dummy_key";
  globalThis.fetch = (() => {
    throw new Error("sendEmail must not reach the network when every recipient is reserved");
  }) as typeof fetch;

  const { sendEmail } = await import("../../lib/resend-client");
  const result = await sendEmail(
    {
      from: "Production Engine <no-reply@production-engine.com>",
      to: ["a@b.example", "x@example.com"],
      subject: "Test",
      text: "Test",
    },
    { route: "test:all-reserved" },
  );

  assert.equal(result.deliveryState, "rejected");
  assert.equal(result.id, null);
  assert.match(result.error ?? "", /placeholder/i);
});

test("email-ledger (DB-backed)", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { recordEmailSend, applyEmailEvent } = await import("../../lib/email-ledger");

    const run = randomBytes(4).toString("hex");

    await t.test("recordEmailSend writes one row, lowercased, with the ref", async () => {
      const providerId = `send-${run}-1`;
      await recordEmailSend({
        providerId,
        route: "test:record",
        to: "Name <A@B.com>",
        subject: "Hello",
        ref: { kind: "w9Request", id: "w9-1" },
      });

      const rows = await prismaUnsafe.emailSend.findMany({ where: { providerId } });
      assert.equal(rows.length, 1);
      assert.equal(rows[0].toEmail, "a@b.com");
      assert.equal(rows[0].refKind, "w9Request");
      assert.equal(rows[0].refId, "w9-1");
    });

    await t.test("recording the same providerId twice leaves one row and does not throw", async () => {
      const providerId = `send-${run}-2`;
      const args = {
        providerId,
        route: "test:record",
        to: "dup@example.org",
        subject: "First",
      };
      await recordEmailSend(args);
      await recordEmailSend({ ...args, subject: "Second" });

      const rows = await prismaUnsafe.emailSend.findMany({ where: { providerId } });
      assert.equal(rows.length, 1);
      assert.equal(rows[0].subject, "First");
    });

    await t.test("applyEmailEvent: an unknown providerId is a no-op", async () => {
      const result = await applyEmailEvent({
        eventId: `evt-${run}-unknown`,
        providerId: `no-such-send-${run}`,
        type: "email.delivered",
        at: new Date(),
      });
      assert.equal(result, null);
      const events = await prismaUnsafe.emailEvent.findMany({
        where: { id: `evt-${run}-unknown` },
      });
      assert.equal(events.length, 0);
    });

    await t.test("delivered sets status delivered and stamps deliveredAt", async () => {
      const providerId = `send-${run}-delivered`;
      await recordEmailSend({ providerId, route: "test:events", to: "d@example.org", subject: "s" });
      const at = new Date("2026-09-23T10:00:00.000Z");

      const applied = await applyEmailEvent({
        eventId: `evt-${run}-delivered`,
        providerId,
        type: "email.delivered",
        at,
      });
      assert.equal(applied?.status, "delivered");

      const row = await prismaUnsafe.emailSend.findUniqueOrThrow({ where: { providerId } });
      assert.equal(row.status, "delivered");
      assert.equal(row.deliveredAt?.toISOString(), at.toISOString());
    });

    await t.test("a later delivered never erases an earlier bounce", async () => {
      const providerId = `send-${run}-bounce-then-delivered`;
      await recordEmailSend({ providerId, route: "test:events", to: "b@example.org", subject: "s" });

      const bounced = await applyEmailEvent({
        eventId: `evt-${run}-bounced`,
        providerId,
        type: "email.bounced",
        at: new Date("2026-09-23T10:00:00.000Z"),
        reason: "Mailbox does not exist",
      });
      assert.equal(bounced?.status, "bounced");

      const delivered = await applyEmailEvent({
        eventId: `evt-${run}-late-delivered`,
        providerId,
        type: "email.delivered",
        at: new Date("2026-09-23T10:05:00.000Z"),
      });
      assert.equal(delivered?.status, "bounced");

      const row = await prismaUnsafe.emailSend.findUniqueOrThrow({ where: { providerId } });
      assert.equal(row.status, "bounced");
      assert.equal(row.failReason, "Mailbox does not exist");
    });

    await t.test("two opened events count twice and keep the first openedAt", async () => {
      const providerId = `send-${run}-opened`;
      await recordEmailSend({ providerId, route: "test:events", to: "o@example.org", subject: "s" });

      const firstAt = new Date("2026-09-23T09:00:00.000Z");
      const secondAt = new Date("2026-09-23T09:30:00.000Z");
      await applyEmailEvent({
        eventId: `evt-${run}-opened-1`,
        providerId,
        type: "email.opened",
        at: firstAt,
      });
      await applyEmailEvent({
        eventId: `evt-${run}-opened-2`,
        providerId,
        type: "email.opened",
        at: secondAt,
      });

      const row = await prismaUnsafe.emailSend.findUniqueOrThrow({ where: { providerId } });
      assert.equal(row.openCount, 2);
      assert.equal(row.openedAt?.toISOString(), firstAt.toISOString());
    });

    await t.test("the same eventId applied twice is counted once", async () => {
      const providerId = `send-${run}-retry`;
      await recordEmailSend({ providerId, route: "test:events", to: "r@example.org", subject: "s" });

      const first = await applyEmailEvent({
        eventId: `evt-${run}-retry`,
        providerId,
        type: "email.opened",
        at: new Date("2026-09-23T09:00:00.000Z"),
      });
      assert.notEqual(first, null);

      const second = await applyEmailEvent({
        eventId: `evt-${run}-retry`,
        providerId,
        type: "email.opened",
        at: new Date("2026-09-23T09:00:01.000Z"),
      });
      assert.equal(second, null);

      const row = await prismaUnsafe.emailSend.findUniqueOrThrow({ where: { providerId } });
      assert.equal(row.openCount, 1);
    });
  } finally {
    const { prismaUnsafe } = await import("../../lib/prisma");
    await prismaUnsafe.$disconnect();
    await db.stop();
  }
});
