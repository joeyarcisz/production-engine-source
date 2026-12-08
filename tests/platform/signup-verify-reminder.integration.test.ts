/**
 * The one reminder to an unconfirmed signup (lib/signup/verify-reminder.ts),
 * against a real database, with a fake sender.
 *
 * No real email can leave this file. RESEND_API_KEY is removed before anything
 * is imported, so even a path that skipped the injected sender would get the
 * client's "not configured" result, and every sweep here is handed a fake.
 *
 * Pins: nothing before the due time; one reminder to each pending signup and
 * none to a verified, superseded, pre-existing or logged-in one; a rerun sends
 * nothing; the reminder's link really opens the workspace and the first link
 * is retired; a send the provider refused leaves the first link working and
 * is still never retried; an address that already bounced is skipped with no
 * email; a signup past the age cap is skipped.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";
import type { SendEmailPayload, SendEmailResult } from "../../lib/resend-client";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function signupFor(company: string, email: string) {
  return {
    email,
    companyName: company,
    fullName: "Dana Reyes",
    password: "a-long-enough-password",
    homeMarket: "Dallas",
    ianaTimezone: "America/New_York",
  };
}

interface Captured {
  to: string;
  subject: string;
  from: string;
  html: string;
}

function fakeSender(deliveryState: SendEmailResult["deliveryState"] = "accepted") {
  const sent: Captured[] = [];
  let n = 0;
  const send = async (payload: SendEmailPayload): Promise<SendEmailResult> => {
    sent.push({
      to: String(payload.to),
      subject: String(payload.subject),
      from: String(payload.from),
      html: String(payload.html ?? ""),
    });
    n++;
    return deliveryState === "accepted"
      ? { id: `fake_${n}`, error: null, deliveryState: "accepted" }
      : { id: null, error: "refused by the fake", deliveryState };
  };
  return { send, sent };
}

function tokenFrom(html: string): string {
  const match = html.match(/\/signup\/verify\/([A-Za-z0-9_-]+)/);
  assert.ok(match, "the reminder carries a verify link");
  return match[1];
}

test("unconfirmed signups get exactly one reminder", async (t) => {
  delete process.env.RESEND_API_KEY;
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { createSignupRequest, consumeSignupRequest, hashSignupToken } = await import(
      "../../lib/signup/service"
    );
    const { runVerifyReminderSweep } = await import("../../lib/signup/verify-reminder");

    async function pending(company: string, email: string) {
      const outcome = await createSignupRequest(signupFor(company, email));
      assert.equal(outcome.status, "pending");
      if (outcome.status !== "pending") throw new Error("unreachable");
      return outcome;
    }
    const sweep = (at: Date, send: ReturnType<typeof fakeSender>["send"]) =>
      runVerifyReminderSweep(at, { send, baseUrl: "https://pe.test" });

    const waiting = await pending("Waiting Pictures", "dana@waitingpictures.co");
    const verified = await pending("Verified Films", "lee@verifiedfilms.co");
    await pending("Twice Co", "sam@twiceco.co");
    const twiceAgain = await pending("Twice Co", "sam@twiceco.co");
    await pending("Legacy Post", "kim@legacypost.co");
    await pending("Has Login", "ali@haslogin.co");

    // A row from before the reminder existed carries no due time.
    await prismaUnsafe.signupRequest.updateMany({
      where: { email: "kim@legacypost.co" },
      data: { verifyReminderDueAt: null },
    });
    // A login can arrive without this request being used.
    await prismaUnsafe.authUser.create({
      data: { email: "ali@haslogin.co", passwordHash: "scrypt$test" },
    });

    await t.test("nothing goes out before the due time", async () => {
      const fake = fakeSender();
      const result = await sweep(new Date(Date.now() + 23 * HOUR_MS), fake.send);
      assert.equal(result.due, 0);
      assert.equal(fake.sent.length, 0);
    });

    const verifiedOutcome = await consumeSignupRequest(verified.rawToken);
    assert.equal(verifiedOutcome.status, "created");

    let waitingHtml = "";
    await t.test("one reminder to each pending signup, none to anyone else", async () => {
      const fake = fakeSender();
      const result = await sweep(new Date(Date.now() + 25 * HOUR_MS), fake.send);

      assert.deepEqual(
        fake.sent.map((m) => m.to).sort(),
        ["dana@waitingpictures.co", "sam@twiceco.co"],
        "verified, superseded, legacy and logged-in signups get nothing",
      );
      assert.equal(result.reminded, 2);
      assert.equal(result.skipped, 1, "the mailbox with a login is skipped");
      assert.equal(result.failed, 0);

      for (const mail of fake.sent) {
        assert.equal(mail.subject, "Your Production Engine workspace is waiting");
        assert.doesNotMatch(mail.from, /agent@|codex@/);
        assert.doesNotMatch(mail.html, /\u2014/, "no em dash in the copy");
      }
      waitingHtml = fake.sent.find((m) => m.to === "dana@waitingpictures.co")!.html;

      const loggedIn = await prismaUnsafe.signupRequest.findFirstOrThrow({
        where: { email: "ali@haslogin.co" },
      });
      assert.equal(loggedIn.verifyReminderSentAt, null);
      assert.equal(loggedIn.verifyReminderDueAt, null, "taken out of the queue");
    });

    await t.test("a rerun sends nothing", async () => {
      const fake = fakeSender();
      await sweep(new Date(Date.now() + 25 * HOUR_MS), fake.send);
      await sweep(new Date(Date.now() + 30 * HOUR_MS), fake.send);
      assert.equal(fake.sent.length, 0);

      const stillPending = await prismaUnsafe.signupRequest.findFirstOrThrow({
        where: { email: "sam@twiceco.co", consumedAt: null },
      });
      assert.notEqual(stillPending.verifyReminderSentAt, null);
      assert.notEqual(
        stillPending.tokenHash,
        hashSignupToken(twiceAgain.rawToken),
        "the reminder replaced the token",
      );
    });

    await t.test("the reminder's link opens the workspace; the first link is retired", async () => {
      assert.equal((await consumeSignupRequest(waiting.rawToken)).status, "invalid");
      const outcome = await consumeSignupRequest(tokenFrom(waitingHtml));
      assert.equal(outcome.status, "created");
    });

    await t.test("a refused send leaves the first link working and is never retried", async () => {
      const refused = await pending("Bounce Media", "pat@bouncemedia.co");
      const failing = fakeSender("rejected");
      const result = await sweep(new Date(Date.now() + 25 * HOUR_MS), failing.send);
      assert.equal(failing.sent.length, 1);
      assert.equal(result.failed, 1);

      const row = await prismaUnsafe.signupRequest.findFirstOrThrow({
        where: { email: "pat@bouncemedia.co" },
      });
      assert.notEqual(row.verifyReminderSentAt, null, "the claim stands");
      assert.equal(row.tokenHash, hashSignupToken(refused.rawToken), "the first link is restored");

      const fake = fakeSender();
      await sweep(new Date(Date.now() + 26 * HOUR_MS), fake.send);
      assert.equal(fake.sent.length, 0, "at most one attempt per signup");

      assert.equal((await consumeSignupRequest(refused.rawToken)).status, "created");
    });

    await t.test("an address whose earlier mail bounced gets no reminder", async () => {
      await pending("Dead Letter", "ray@deadletter.co");
      await prismaUnsafe.emailSend.create({
        data: {
          providerId: "fake_bounced_1",
          route: "signup-verification",
          toEmail: "Ray@DeadLetter.co",
          subject: "Confirm your Production Engine workspace",
          status: "bounced",
          bouncedAt: new Date(),
        },
      });
      const fake = fakeSender();
      const result = await sweep(new Date(Date.now() + 25 * HOUR_MS), fake.send);
      assert.equal(fake.sent.length, 0, "nothing is mailed to a bounced address");
      assert.equal(result.skipped, 1);

      const row = await prismaUnsafe.signupRequest.findFirstOrThrow({
        where: { email: "ray@deadletter.co" },
      });
      assert.equal(row.verifyReminderSentAt, null);
      assert.equal(row.verifyReminderDueAt, null, "taken out of the queue");
    });

    await t.test("a signup past the age cap is skipped", async () => {
      await pending("Late Light", "jo@latelight.co");
      const fake = fakeSender();
      const result = await sweep(new Date(Date.now() + 8 * DAY_MS), fake.send);
      assert.equal(result.due, 0);
      assert.equal(fake.sent.length, 0);
    });
  } finally {
    await db.stop();
  }
});
