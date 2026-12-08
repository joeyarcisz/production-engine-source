/**
 * Native auth (no Clerk, owner decision 2026-07-09).
 *
 * Pure layer: scrypt password hashing and HMAC session tokens (tamper,
 * wrong-secret, expiry all fail closed). Integration layer (ephemeral
 * Postgres): the login route sets a valid cookie for good credentials and
 * refuses everything else with a uniform 401; the session→tenant resolver
 * re-checks the Membership row so a revoked member with a live cookie is
 * locked out; the role/billing gates keep working through the same seam.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

process.env.SESSION_SECRET = "test-secret-0123456789abcdef0123456789abcdef";

test("session tokens + password hashing (pure)", async (t) => {
  const { hashPassword, verifyPassword } = await import("../../lib/session-auth");
  const { signSessionToken, verifySessionToken } = await import("../../lib/session-token");
  const secret = process.env.SESSION_SECRET!;

  await t.test("password hash roundtrip; wrong password and garbage fail", async () => {
    const hash = await hashPassword("correct horse battery");
    assert.ok(hash.startsWith("scrypt$"));
    assert.equal(await verifyPassword("correct horse battery", hash), true);
    assert.equal(await verifyPassword("wrong password", hash), false);
    assert.equal(await verifyPassword("anything", "not-a-real-hash"), false);
  });

  await t.test("token roundtrip; tamper, wrong secret, and expiry fail", async () => {
    const token = await signSessionToken({ sid: "sess_test", uid: "u1", tid: "t1", email: "a@b.c", tv: 0 }, secret);
    const payload = await verifySessionToken(token, secret);
    assert.equal(payload?.uid, "u1");
    assert.equal(payload?.tid, "t1");

    // Tampered payload (swap a character in the body segment).
    const [v, body, sig] = token.split(".");
    const tampered = `${v}.${body.slice(0, -2)}AA.${sig}`;
    assert.equal(await verifySessionToken(tampered, secret), null);

    // Wrong secret.
    assert.equal(
      await verifySessionToken(token, "another-secret-0123456789abcdef012345"),
      null
    );

    // Expired: verify "now" far in the future.
    const future = Math.floor(Date.now() / 1000) + 999_999_999;
    assert.equal(await verifySessionToken(token, secret, future), null);
  });
});

test("login route + session seam (integration)", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { hashPassword } = await import("../../lib/session-auth");
    const { SESSION_COOKIE } = await import("../../lib/session-token");
    const { tenantContextFromSession } = await import("../../lib/app-auth");
    const { enterTenantGated, InsufficientRoleError } = await import("../../lib/tenant-gate");
    const { POST: login } = await import("../../app/api/auth/login/route");

    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: "native-a", name: "Native A" },
    });
    const user = await prismaUnsafe.authUser.create({
      data: { email: "owner@native.test", passwordHash: await hashPassword("hunter2hunter2") },
    });
    await prismaUnsafe.membership.create({
      data: { tenantId: tenant.id, clerkUserId: user.id, email: user.email, role: "OWNER" },
    });

    // Every token now names a UserSession row (`sid`), and the auth seam
    // refuses one whose row is missing, revoked, or expired. The payloads the
    // tests below craft by hand point at this row, so they exercise the
    // membership and epoch rules they were written for rather than tripping
    // over a session that was never registered.
    await prismaUnsafe.userSession.create({
      data: {
        id: "sess_test",
        tenantId: tenant.id,
        userId: user.id,
        email: user.email,
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });

    const loginRequest = (email: string, password: string) =>
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

    await t.test("good credentials set the session cookie", async () => {
      const res = await login(loginRequest("owner@native.test", "hunter2hunter2"));
      assert.equal(res.status, 200);
      const setCookie = res.headers.get("set-cookie") ?? "";
      assert.match(setCookie, new RegExp(`${SESSION_COOKIE}=v1\\.`));
      assert.match(setCookie, /HttpOnly/i);
      const body = (await res.json()) as { href?: string };
      assert.equal(body.href, "/app");
    });

    await t.test("wrong password and unknown email both return the same 401", async () => {
      const bad = await login(loginRequest("owner@native.test", "not-the-password"));
      const ghost = await login(loginRequest("ghost@native.test", "whatever123"));
      assert.equal(bad.status, 401);
      assert.equal(ghost.status, 401);
      assert.deepEqual(await bad.json(), await ghost.json());
    });

    await t.test("a user with no membership gets 403, not a session", async () => {
      await prismaUnsafe.authUser.create({
        data: { email: "orphan@native.test", passwordHash: await hashPassword("orphanpass123") },
      });
      const res = await login(loginRequest("orphan@native.test", "orphanpass123"));
      assert.equal(res.status, 403);
      assert.equal(res.headers.get("set-cookie"), null);
    });

    await t.test("session resolves to a tenant context; revoked membership fails closed", async () => {
      const session = { sid: "sess_test", uid: user.id, tid: tenant.id, email: user.email, tv: 0, iat: 0, exp: 9e9 };
      const ctx = await tenantContextFromSession(session);
      assert.equal(ctx?.tenantId, tenant.id);
      assert.equal(ctx?.role, "OWNER");

      // Forged/foreign tenant id in the token resolves to nothing.
      assert.equal(await tenantContextFromSession({ ...session, tid: "t_forged" }), null);

      // A REAL foreign tenant the user is NOT a member of also resolves to
      // nothing: the membership re-check is scoped to (tid, uid).
      const tenantB = await prismaUnsafe.tenant.create({
        data: { slug: "native-b", name: "Native B" },
      });
      assert.equal(await tenantContextFromSession({ ...session, tid: tenantB.id }), null);

      // Revoke the membership: same live token, no access.
      await prismaUnsafe.membership.deleteMany({ where: { clerkUserId: user.id } });
      assert.equal(await tenantContextFromSession(session), null);
      // Restore for the gate test below.
      await prismaUnsafe.membership.create({
        data: { tenantId: tenant.id, clerkUserId: user.id, email: user.email, role: "MEMBER" },
      });
    });

    await t.test("role + write gates run through the same seam", async () => {
      const ctx = (await tenantContextFromSession({ sid: "sess_test", uid: user.id,
        tid: tenant.id,
        email: user.email,
        tv: 0,
        iat: 0,
        exp: 9e9,
      }))!;
      // MEMBER now; OWNER-gated call fails closed.
      await assert.rejects(
        enterTenantGated(ctx, async () => "reached", { role: "OWNER" }),
        InsufficientRoleError
      );
      // Ungated read inside the scope works and stays tenant-scoped.
      const count = await enterTenantGated(ctx, () => prisma.membership.count());
      assert.equal(count, 1);
    });

    await t.test("field producer sessions carry assigned project ids", async () => {
      const client = await prismaUnsafe.client.create({
        data: { tenantId: tenant.id, name: "Assigned Client" },
      });
      const project = await prismaUnsafe.project.create({
        data: {
          tenantId: tenant.id,
          name: "Assigned",
          status: "ACTIVE",
          clientId: client.id,
        },
      });
      await prismaUnsafe.membership.updateMany({
        where: { tenantId: tenant.id, clerkUserId: user.id },
        data: { role: "FIELD_PRODUCER" },
      });
      await prismaUnsafe.projectMember.create({
        data: {
          tenantId: tenant.id,
          projectId: project.id,
          userId: user.id,
        },
      });
      const ctx = await tenantContextFromSession({ sid: "sess_test", uid: user.id,
        tid: tenant.id,
        email: user.email,
        tv: 0,
        iat: 0,
        exp: 9e9,
      });
      assert.equal(ctx?.role, "FIELD_PRODUCER");
      assert.deepEqual(ctx?.accessibleProjectIds, [project.id]);
    });

    await t.test("session epoch: a token at a stale tokenVersion fails closed", async () => {
      // Current tokenVersion is 0; a token minted at tv=0 resolves.
      const good = { sid: "sess_test", uid: user.id, tid: tenant.id, email: user.email, tv: 0, iat: 0, exp: 9e9 };
      assert.ok(await tenantContextFromSession(good));
      // Bump the epoch (as a password change would): the tv=0 token is now dead.
      await prismaUnsafe.authUser.update({
        where: { id: user.id },
        data: { tokenVersion: { increment: 1 } },
      });
      assert.equal(await tenantContextFromSession(good), null);
      // A token at the new epoch resolves again.
      const fresh = { ...good, tv: 1 };
      assert.ok(await tenantContextFromSession(fresh));
    });

    await t.test("an individually revoked session fails closed on its next request", async () => {
      const current = {
        sid: "sess_test",
        uid: user.id,
        tid: tenant.id,
        email: user.email,
        tv: 1,
        iat: 0,
        exp: 9e9,
      };
      assert.ok(await tenantContextFromSession(current));
      await prismaUnsafe.userSession.update({
        where: { id: "sess_test" },
        data: { revokedAt: new Date() },
      });
      assert.equal(await tenantContextFromSession(current), null);
      await prismaUnsafe.userSession.update({
        where: { id: "sess_test" },
        data: { revokedAt: null },
      });
      assert.ok(await tenantContextFromSession(current));
    });

    await t.test("change-password: wrong current pw rejected; success bumps epoch + re-cookies", async () => {
      const { POST: changePassword } = await import("../../app/api/auth/change-password/route");
      const { verifySessionToken, SESSION_COOKIE } = await import("../../lib/session-token");
      const { hashPassword } = await import("../../lib/session-auth");

      // Give the user a known password + a fresh session cookie at the current epoch.
      const before = await prismaUnsafe.authUser.update({
        where: { id: user.id },
        data: { passwordHash: await hashPassword("origpassword1") },
        select: { tokenVersion: true },
      });
      const { signSessionToken, getSessionSecret } = await import("../../lib/session-token");
      // getSessionSecret needs SESSION_SECRET (set at top of file).
      const cookie = await signSessionToken(
        { sid: "sess_test", uid: user.id, tid: tenant.id, email: user.email, tv: before.tokenVersion },
        getSessionSecret()
      );
      const req = (body: unknown) =>
        new Request("http://localhost/api/auth/change-password", {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: `${SESSION_COOKIE}=${cookie}` },
          body: JSON.stringify(body),
        });

      // Wrong current password -> 403, no change.
      const bad = await changePassword(req({ currentPassword: "nope", newPassword: "brandnew123" }));
      assert.equal(bad.status, 403);

      // Correct current password -> 200, epoch bumped, fresh cookie issued.
      const ok = await changePassword(req({ currentPassword: "origpassword1", newPassword: "brandnew123" }));
      assert.equal(ok.status, 200);
      const after = await prismaUnsafe.authUser.findUnique({
        where: { id: user.id },
        select: { tokenVersion: true },
      });
      assert.equal(after!.tokenVersion, before.tokenVersion + 1);

      // The OLD cookie is now dead; the NEW cookie (from Set-Cookie) resolves.
      assert.equal(await tenantContextFromSession(await verifySessionToken(cookie, getSessionSecret())), null);
      const setCookie = ok.headers.get("set-cookie") ?? "";
      const newToken = setCookie.match(/pe_session=([^;]+)/)?.[1] ?? "";
      const newPayload = await verifySessionToken(newToken, getSessionSecret());
      assert.ok(newPayload && (await tenantContextFromSession(newPayload)));
    });
  } finally {
    const { prismaUnsafe } = await import("../../lib/prisma");
    await prismaUnsafe.$disconnect();
    await db.stop();
  }
});
