/**
 * Two-step sign-in end to end against a real database (pglite): enrollment,
 * the login route refusing a session to an enrolled user without a code, the
 * verify route issuing one with a code or a recovery code, single-use
 * recovery codes, code replay, the verify throttle, disable, and a user who
 * never enrolled signing in exactly as before.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("two-step sign-in (integration)", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  // Per-IP buckets only honor x-forwarded-for when proxy headers are trusted.
  const savedTrust = process.env.TRUST_PROXY_HEADERS;
  process.env.TRUST_PROXY_HEADERS = "1";
  process.env.SESSION_SECRET ??= "test-secret-0123456789abcdef0123456789abcdef";
  process.env.MFA_ENCRYPTION_KEY = "mfa-test-key-0123456789abcdef0123456789";

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { hashPassword } = await import("../../lib/session-auth");
    const { SESSION_COOKIE } = await import("../../lib/session-token");
    const { totpCode } = await import("../../lib/mfa-totp");
    const { decryptMfaSecret } = await import("../../lib/mfa-crypto");
    const mfa = await import("../../lib/mfa");
    const { POST: login } = await import("../../app/api/auth/login/route");
    const { POST: verify } = await import("../../app/api/auth/login/verify/route");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "mfa-a", name: "MFA A" } });
    const makeUser = async (email: string) => {
      const user = await prismaUnsafe.authUser.create({
        data: { email, passwordHash: await hashPassword("right-password-1") },
      });
      await prismaUnsafe.membership.create({
        data: { tenantId: tenant.id, clerkUserId: user.id, email, role: "OWNER" },
      });
      return user;
    };
    const enrolled = await makeUser("enrolled@mfa.test");
    const plain = await makeUser("plain@mfa.test");

    let ip = 0;
    const json = (url: string, body: unknown) =>
      new Request(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": `10.1.0.${++ip}` },
        body: JSON.stringify(body),
      });
    const passwordStep = (email: string) =>
      login(json("http://localhost/api/auth/login", { email, password: "right-password-1" }));
    const codeStep = (challenge: string, code: string) =>
      verify(json("http://localhost/api/auth/login/verify", { challenge, code }));
    const secretOf = async (userId: string) =>
      decryptMfaSecret((await prismaUnsafe.userMfa.findUniqueOrThrow({ where: { userId } })).secretEncrypted);

    // Real clock time for everything that goes through the routes.
    const T = Date.now();
    let recoveryCodes: string[] = [];

    await t.test("enrollment: secret encrypted at rest, first code turns it on, 10 hashed codes", async () => {
      const { secret, uri } = await mfa.beginMfaEnrollment(enrolled.id, enrolled.email);
      assert.match(uri, /^otpauth:\/\/totp\//);
      const row = await prismaUnsafe.userMfa.findUniqueOrThrow({ where: { userId: enrolled.id } });
      assert.equal(row.enabledAt, null);
      assert.ok(!row.secretEncrypted.includes(secret));
      assert.equal(await mfa.isMfaEnabled(enrolled.id), false);

      const wrong = await mfa.confirmMfaEnrollment(enrolled.id, "000000");
      if (totpCode(secret, T) !== "000000") assert.equal(wrong.ok, false);

      const done = await mfa.confirmMfaEnrollment(enrolled.id, totpCode(secret, T - 30_000), new Date(T));
      assert.equal(done.ok, true);
      recoveryCodes = done.ok ? done.recoveryCodes : [];
      assert.equal(recoveryCodes.length, 10);
      const stored = await prismaUnsafe.mfaRecoveryCode.findMany({ where: { userId: enrolled.id } });
      assert.equal(stored.length, 10);
      for (const s of stored) assert.ok(!recoveryCodes.includes(s.codeHash));
      assert.deepEqual(await mfa.getMfaStatus(enrolled.id), { enabled: true, recoveryCodesLeft: 10 });
      // A second setup while on is refused (a stolen session cannot swap the app).
      await assert.rejects(mfa.beginMfaEnrollment(enrolled.id, enrolled.email), mfa.MfaStateError);
    });

    await t.test("a correct password alone issues no session for an enrolled user", async () => {
      const res = await passwordStep(enrolled.email);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("set-cookie"), null);
      const body = (await res.json()) as { mfaRequired?: boolean; challenge?: string; href?: string };
      assert.equal(body.mfaRequired, true);
      assert.equal(body.href, undefined);
      assert.match(body.challenge ?? "", /^mfa1\./);
      // The challenge is not a session: presenting it as the cookie does nothing.
      assert.ok(!(body.challenge ?? "").startsWith("v1."));
      const noCode = await codeStep(body.challenge!, "");
      assert.equal(noCode.status, 401);
      assert.equal(noCode.headers.get("set-cookie"), null);
      const bad = await codeStep("mfa1.forged.sig", totpCode(await secretOf(enrolled.id)));
      assert.equal(bad.status, 401);
    });

    await t.test("the app code finishes sign-in, and the same code cannot be replayed", async () => {
      const { challenge } = (await (await passwordStep(enrolled.email)).json()) as { challenge: string };
      // The enrollment used step T-1; the current step is newer, so it is accepted.
      const code = totpCode(await secretOf(enrolled.id), T);
      const ok = await codeStep(challenge, code);
      assert.equal(ok.status, 200);
      assert.match(ok.headers.get("set-cookie") ?? "", new RegExp(`${SESSION_COOKIE}=v1\\.`));
      const replay = await codeStep(challenge, code);
      assert.equal(replay.status, 401);
      assert.equal(replay.headers.get("set-cookie"), null);
    });

    await t.test("a recovery code works exactly once", async () => {
      const { challenge } = (await (await passwordStep(enrolled.email)).json()) as { challenge: string };
      const first = await codeStep(challenge, recoveryCodes[0].toUpperCase());
      assert.equal(first.status, 200);
      assert.ok(first.headers.get("set-cookie"));
      const again = await codeStep(challenge, recoveryCodes[0]);
      assert.equal(again.status, 401);
      assert.equal((await mfa.getMfaStatus(enrolled.id)).recoveryCodesLeft, 9);
    });

    await t.test("a password change voids an outstanding challenge", async () => {
      const { challenge } = (await (await passwordStep(enrolled.email)).json()) as { challenge: string };
      await prismaUnsafe.authUser.update({ where: { id: enrolled.id }, data: { tokenVersion: { increment: 1 } } });
      const res = await codeStep(challenge, recoveryCodes[1]);
      assert.equal(res.status, 401);
      assert.equal(((await res.json()) as { restart?: boolean }).restart, true);
      assert.equal((await mfa.getMfaStatus(enrolled.id)).recoveryCodesLeft, 9, "code not spent");
    });

    await t.test("wrong codes lock the second step after 10, with the same message", async () => {
      const { challenge } = (await (await passwordStep(enrolled.email)).json()) as { challenge: string };
      const wrongBody = await (await codeStep(challenge, "zzzzz-zzzzz")).json();
      for (let i = 1; i < 10; i += 1) await codeStep(challenge, "zzzzz-zzzzz");
      const locked = await codeStep(challenge, recoveryCodes[1]);
      assert.equal(locked.status, 401);
      assert.deepEqual(await locked.json(), wrongBody);
      assert.equal((await mfa.getMfaStatus(enrolled.id)).recoveryCodesLeft, 9, "a locked try spends nothing");
      await prismaUnsafe.loginThrottle.deleteMany({ where: { email: `mfa:${enrolled.id}` } });
    });

    await t.test("disable needs a current code, then sign-in is password-only again", async () => {
      const refused = await mfa.disableMfa(enrolled.id, "zzzzz-zzzzz");
      assert.equal(refused.ok, false);
      assert.equal(await mfa.isMfaEnabled(enrolled.id), true);
      const secret = await secretOf(enrolled.id);
      const off = await mfa.disableMfa(enrolled.id, totpCode(secret, T + 30_000), new Date(T));
      assert.equal(off.ok, true);
      assert.equal(await prismaUnsafe.userMfa.count({ where: { userId: enrolled.id } }), 0);
      assert.equal(await prismaUnsafe.mfaRecoveryCode.count({ where: { userId: enrolled.id } }), 0);
      const res = await passwordStep(enrolled.email);
      assert.equal(res.status, 200);
      assert.ok(res.headers.get("set-cookie"));
    });

    await t.test("a user who never enrolled signs in with the password alone", async () => {
      const res = await passwordStep(plain.email);
      assert.equal(res.status, 200);
      assert.match(res.headers.get("set-cookie") ?? "", new RegExp(`${SESSION_COOKIE}=v1\\.`));
      const body = (await res.json()) as { href?: string; mfaRequired?: boolean };
      assert.equal(body.href, "/app");
      assert.equal(body.mfaRequired, undefined);
    });
  } finally {
    if (savedTrust === undefined) delete process.env.TRUST_PROXY_HEADERS;
    else process.env.TRUST_PROXY_HEADERS = savedTrust;
    await db.stop();
  }
});
