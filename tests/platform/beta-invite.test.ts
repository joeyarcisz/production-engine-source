/**
 * The beta welcome email, and the rule that a refused invite mints nothing.
 *
 * THE LINK IS THE PRODUCT HERE. The email this replaces was sent through a
 * Gmail connector that rewrote its URL into a google.com/url redirect, and the
 * producer landed on Google's "Redirect Notice" page and never signed in. So
 * the first suite pins the href to the exact production-engine.com address,
 * with no wrapper, and pins the visible URL to the same string.
 *
 * REFUSALS MINT NOTHING. issuePasswordResetToken kills the user's earlier
 * unused links as it mints, so a run that refuses after minting would burn a
 * link that still worked. Each refusal below counts PasswordResetToken rows.
 *
 * NO EMAIL LEAVES THE PROCESS. RESEND_API_KEY is deliberately unset and the one
 * case that reaches the mailer passes a recording sender instead.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { startDatabase } from "./helpers/ephemeral-db";

const hrefsIn = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
const EM_DASH = String.fromCharCode(0x2014);

test("beta invite email (pure)", async (t) => {
  const { buildBetaInviteEmail } = await import("../../lib/platform/beta-invite");
  const rawToken = randomBytes(32).toString("base64url");
  const expected = `https://production-engine.com/set-password/${rawToken}`;

  await t.test("the one href is exactly the set-password address, unwrapped", () => {
    const { html, text, url } = buildBetaInviteEmail({
      name: "Casey",
      workspaceName: "Northstar Films",
      rawToken,
    });
    assert.deepEqual(hrefsIn(html), [expected]);
    assert.equal(url, expected);
    assert.doesNotMatch(html, /google\.com/i);
    assert.doesNotMatch(text, /google\.com/i);
  });

  await t.test("the visible URL is the same string as the href", () => {
    const { html, text } = buildBetaInviteEmail({
      name: "Casey",
      workspaceName: "Northstar Films",
      rawToken,
    });
    const visible = [...html.matchAll(/>(https:\/\/[^<]+)</g)].map((m) => m[1]);
    assert.deepEqual(visible, [expected]);
    assert.ok(text.split("\n").includes(expected), "plain-text part carries the bare URL on its own line");
  });

  await t.test("says what the link does, how long it lasts, and names the workspace", () => {
    const { subject, html } = buildBetaInviteEmail({
      name: "Casey",
      workspaceName: "Northstar Films",
      rawToken,
    });
    assert.equal(subject, "Your Production Engine workspace is ready");
    assert.match(html, /Hi Casey,/);
    assert.match(html, /Northstar Films is set up on Production Engine/);
    assert.match(html, /sets your password and signs you in/);
    assert.match(html, /signs you in\. It works once\./);
    assert.doesNotMatch(html, /7 days/);
    assert.match(buildBetaInviteEmail({ name: null, workspaceName: "X", rawToken }).html, /Hi there,/);
  });

  await t.test("a note renders above the button, escaped; no note renders nothing", () => {
    const note = "Glad to have you in early. <b>Call me</b> if anything looks off.";
    const withNote = buildBetaInviteEmail({ name: "Casey", workspaceName: "Northstar Films", rawToken, note });
    const at = withNote.html.indexOf("Glad to have you in early.");
    assert.ok(at > 0 && at < withNote.html.indexOf("<a href="), "note sits above the button");
    assert.match(withNote.html, /&lt;b&gt;Call me&lt;\/b&gt;/);
    assert.doesNotMatch(withNote.html, /<b>Call me/);
    assert.match(withNote.text, /Glad to have you in early\./);

    const without = buildBetaInviteEmail({ name: "Casey", workspaceName: "Northstar Films", rawToken, note: "   " });
    assert.equal(without.html, buildBetaInviteEmail({ name: "Casey", workspaceName: "Northstar Films", rawToken }).html);
  });

  await t.test("a workspace name cannot break out of the markup, and no em dash ships", () => {
    const { subject, html, text } = buildBetaInviteEmail({
      name: `"><img src=x>`,
      workspaceName: `Smith & <Sons>`,
      rawToken,
    });
    assert.match(html, /Smith &amp; &lt;Sons&gt;/);
    assert.doesNotMatch(html, /<img/);
    assert.deepEqual(hrefsIn(html), [expected]);
    for (const part of [subject, html, text]) assert.ok(!part.includes(EM_DASH));
  });
});

test("sendBetaInvite (integration)", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  delete process.env.RESEND_API_KEY;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { hashResetToken } = await import("../../lib/password-recovery");
    const { sendBetaInvite, BETA_INVITE_PLACEHOLDER_TOKEN } = await import(
      "../../lib/platform/beta-invite"
    );
    type Send = NonNullable<NonNullable<Parameters<typeof sendBetaInvite>[1]>["send"]>;

    /** Unique per run, so a shared TEST_DATABASE_URL never collides with itself. */
    const run = randomBytes(4).toString("hex");

    async function seedUser(email: string, name: string | null = null) {
      return prismaUnsafe.authUser.create({ data: { email, name, passwordHash: "not-a-real-hash" } });
    }
    async function seedWorkspace(args: {
      slug: string;
      status: "ACTIVE" | "CANCELED" | "TRIALING";
      user: { id: string; email: string };
      membership?: "ACTIVE" | "SUSPENDED";
    }) {
      const tenant = await prismaUnsafe.tenant.create({
        data: { slug: `${args.slug}-${run}`, name: `${args.slug} films`, status: args.status },
      });
      await prismaUnsafe.membership.create({
        data: {
          tenantId: tenant.id,
          clerkUserId: args.user.id,
          email: args.user.email,
          role: "OWNER",
          status: args.membership ?? "ACTIVE",
        },
      });
      return tenant;
    }

    // The decoy is created FIRST. `_` is a single-character wildcard in the
    // ILIKE behind Prisma's insensitive match, so "casey_r" also matches
    // "caseyxr", and a lookup that took the first row would invite the decoy.
    const decoy = await seedUser(`caseyxr-${run}@northstar.test`);
    const casey = await seedUser(`casey_r-${run}@northstar.test`, "Casey");
    await seedWorkspace({ slug: "northstar", status: "ACTIVE", user: casey });

    const lapsed = await seedUser(`pat-${run}@lapsed.test`);
    await seedWorkspace({ slug: "lapsed", status: "CANCELED", user: lapsed });
    const trialing = await seedUser(`tri-${run}@trial.test`);
    await seedWorkspace({ slug: "trial", status: "TRIALING", user: trialing });
    const suspended = await seedUser(`sam-${run}@susp.test`);
    await seedWorkspace({ slug: "susp", status: "ACTIVE", user: suspended, membership: "SUSPENDED" });

    const seededIds = [decoy, casey, lapsed, trialing, suspended].map((u) => u.id);
    const tokenCount = (userId?: string) =>
      prismaUnsafe.passwordResetToken.count({ where: { userId: userId ?? { in: seededIds } } });

    const sent: Array<Parameters<Send>[0]> = [];
    const recordingSend: Send = async (payload) => {
      sent.push(payload);
      return { id: "test-message-id", error: null, deliveryState: "accepted" };
    };

    await t.test("an unknown email is refused and mints nothing", async () => {
      const result = await sendBetaInvite({ email: `nobody-${run}@nowhere.test` }, { send: recordingSend });
      assert.equal(result.ok, false);
      assert.equal(!result.ok && result.reason, "unknown_email");
      assert.equal(await tokenCount(), 0);
      assert.equal(sent.length, 0);
    });

    await t.test("a user whose only workspace is not ACTIVE is refused and mints nothing", async () => {
      for (const user of [lapsed, trialing]) {
        const result = await sendBetaInvite({ email: user.email }, { send: recordingSend });
        assert.equal(!result.ok && result.reason, "no_active_workspace", user.email);
      }
      assert.equal(await tokenCount(), 0);
      assert.equal(sent.length, 0);
    });

    await t.test("a suspended membership in an ACTIVE workspace is refused too", async () => {
      const result = await sendBetaInvite({ email: suspended.email }, { send: recordingSend });
      assert.equal(!result.ok && result.reason, "no_active_workspace");
      assert.equal(await tokenCount(), 0);
    });

    await t.test("no mail backend: refused BEFORE the mint, so earlier links survive", async () => {
      const result = await sendBetaInvite({ email: casey.email });
      assert.equal(!result.ok && result.reason, "mail_unavailable");
      assert.equal(await tokenCount(), 0);
    });

    await t.test("a dry run renders the placeholder, mints nothing, sends nothing", async () => {
      const result = await sendBetaInvite(
        { email: casey.email, dryRun: true, note: "See you on set." },
        { send: recordingSend },
      );
      assert.ok(result.ok && result.dryRun);
      assert.deepEqual(hrefsIn(result.html), [
        `https://production-engine.com/set-password/${BETA_INVITE_PLACEHOLDER_TOKEN}`,
      ]);
      assert.match(result.html, /See you on set\./);
      assert.match(result.html, /northstar films is set up/);
      assert.equal(await tokenCount(), 0);
      assert.equal(sent.length, 0);
    });

    await t.test("a real invite mints one token for the right user and mails its link", async () => {
      const result = await sendBetaInvite(
        { email: `  ${casey.email.toUpperCase()} `, replyTo: "owner@reply.test" },
        { send: recordingSend },
      );
      assert.ok(result.ok && !result.dryRun);
      assert.equal(result.email, casey.email);
      assert.equal(result.messageId, "test-message-id");
      // A beta invite stays open until used; only forgot-password links expire.
      assert.equal(result.expiresAt.toISOString(), "9999-12-31T00:00:00.000Z");

      assert.equal(await tokenCount(decoy.id), 0, "the wildcard lookalike was not invited");
      const rows = await prismaUnsafe.passwordResetToken.findMany({ where: { userId: casey.id } });
      assert.equal(rows.length, 1);

      assert.equal(sent.length, 1);
      const mail = sent[0];
      assert.equal(mail.to, casey.email);
      assert.equal(mail.replyTo, "owner@reply.test");
      assert.equal(mail.subject, "Your Production Engine workspace is ready");
      const [href, ...rest] = hrefsIn(mail.html ?? "");
      assert.equal(rest.length, 0);
      assert.match(href, /^https:\/\/production-engine\.com\/set-password\/[A-Za-z0-9_-]{43}$/);
      assert.doesNotMatch(mail.html ?? "", /google\.com/i);
      const mailedToken = href.split("/").pop()!;
      assert.equal(hashResetToken(mailedToken), rows[0].tokenHash, "the mailed link is the minted one");

      // The token exists in the email and nowhere else the caller can print.
      assert.ok(!JSON.stringify(result).includes(mailedToken));
    });

    await t.test("a rejected send reports that the earlier link is already dead", async () => {
      const rejecting: Send = async () => ({
        id: null,
        error: "domain not verified",
        deliveryState: "rejected",
      });
      const result = await sendBetaInvite({ email: casey.email }, { send: rejecting });
      assert.equal(!result.ok && result.reason, "send_failed");
      assert.match(!result.ok ? result.message : "", /domain not verified/);
      assert.match(!result.ok ? result.message : "", /no longer works/);
    });
  } finally {
    const { prismaUnsafe } = await import("../../lib/prisma");
    await prismaUnsafe.$disconnect();
    await db.stop();
  }
});
