/**
 * Persistent login lockout (lib/login-throttle.ts), against a real database.
 *
 * The in-memory limiter in the login route lives per serverless instance, so
 * it never held across instances. The lockout proven here is a database row,
 * shared by every instance: 10 failures for one email in 15 minutes lock that
 * email for 15 minutes, a locked email gets the SAME answer as a wrong
 * password, and a successful sign-in clears the count.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("persistent login lockout", async (t) => {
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

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { hashPassword } = await import("../../lib/session-auth");
    const throttle = await import("../../lib/login-throttle");
    const { POST: login } = await import("../../app/api/auth/login/route");

    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: "lockout-a", name: "Lockout A" },
    });
    const user = await prismaUnsafe.authUser.create({
      data: { email: "locked@lockout.test", passwordHash: await hashPassword("right-password-1") },
    });
    await prismaUnsafe.membership.create({
      data: { tenantId: tenant.id, clerkUserId: user.id, email: user.email, role: "OWNER" },
    });

    // A distinct x-forwarded-for per request keeps the in-memory per-IP layer
    // out of the way, which is exactly the cross-instance case: only the
    // database row can stop these.
    let ip = 0;
    const attempt = (email: string, password: string) =>
      login(
        new Request("http://localhost/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": `10.0.0.${++ip}` },
          body: JSON.stringify({ email, password }),
        })
      );

    await t.test("9 failures do not lock; the 10th does", async () => {
      const now = new Date("2026-09-01T12:00:00Z");
      const email = "unit@lockout.test";
      for (let i = 1; i < throttle.LOGIN_FAILURE_LIMIT; i += 1) {
        assert.equal(await throttle.recordLoginFailure(email, now), false);
      }
      assert.equal(await throttle.isLoginLocked(email, now), false);
      assert.equal(await throttle.recordLoginFailure(email, now), true);
      assert.equal(await throttle.isLoginLocked(email, now), true);
      // Still locked just inside 15 minutes, free just after.
      assert.equal(await throttle.isLoginLocked(email, new Date(now.getTime() + 14 * 60_000)), true);
      assert.equal(await throttle.isLoginLocked(email, new Date(now.getTime() + 15 * 60_000 + 1)), false);
    });

    await t.test("failures spread past the window never lock", async () => {
      const email = "slow@lockout.test";
      const start = new Date("2026-09-01T12:00:00Z").getTime();
      for (let i = 0; i < 30; i += 1) {
        // One failure every 2 minutes: at most 8 inside any 15-minute window.
        const tripped = await throttle.recordLoginFailure(email, new Date(start + i * 2 * 60_000));
        assert.equal(tripped, false, `failure ${i + 1} must not lock`);
      }
    });

    await t.test("a locked email gets the same answer as a wrong password", async () => {
      const wrong = await attempt(user.email, "nope");
      assert.equal(wrong.status, 401);
      const wrongBody = await wrong.json();
      for (let i = 1; i < throttle.LOGIN_FAILURE_LIMIT; i += 1) {
        assert.equal((await attempt(user.email, "nope")).status, 401);
      }
      // The RIGHT password is now refused, with the identical body.
      const locked = await attempt(user.email, "right-password-1");
      assert.equal(locked.status, 401);
      assert.deepEqual(await locked.json(), wrongBody);
      assert.equal(locked.headers.get("set-cookie"), null);
    });

    await t.test("an unknown email locks the same way (no enumeration)", async () => {
      const ghost = "ghost@lockout.test";
      for (let i = 0; i < throttle.LOGIN_FAILURE_LIMIT; i += 1) {
        assert.equal((await attempt(ghost, "nope")).status, 401);
      }
      const row = await prismaUnsafe.loginThrottle.findUnique({ where: { email: ghost } });
      assert.ok(row?.lockedUntil && row.lockedUntil > new Date());
    });

    await t.test("a successful sign-in clears the counter", async () => {
      const other = await prismaUnsafe.authUser.create({
        data: { email: "clears@lockout.test", passwordHash: await hashPassword("right-password-2") },
      });
      await prismaUnsafe.membership.create({
        data: { tenantId: tenant.id, clerkUserId: other.id, email: other.email },
      });
      for (let i = 0; i < 5; i += 1) await attempt(other.email, "nope");
      assert.equal(
        (await prismaUnsafe.loginThrottle.findUnique({ where: { email: other.email } }))?.failedCount,
        5
      );
      const ok = await attempt(other.email, "right-password-2");
      assert.equal(ok.status, 200);
      assert.equal(
        await prismaUnsafe.loginThrottle.findUnique({ where: { email: other.email } }),
        null
      );
    });
  } finally {
    if (savedTrust === undefined) delete process.env.TRUST_PROXY_HEADERS;
    else process.env.TRUST_PROXY_HEADERS = savedTrust;
    await db.stop();
  }
});
