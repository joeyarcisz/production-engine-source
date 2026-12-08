/**
 * Self-serve signup against a real database.
 *
 * This is the highest-risk code in the product: it CREATES tenants, from an
 * unauthenticated request, on a public endpoint. A mistake here contaminates
 * customers permanently, so the assertions below are the ones that matter:
 *
 *  1. An UNVERIFIED signup creates nothing. No Tenant, no AuthUser, no
 *     Membership, and therefore no AI budget to spend.
 *  2. Verification builds a complete, correctly formed workspace, matching
 *     what scripts/provision-user.ts produces.
 *  3. TWO workspaces created SECONDS APART cannot see each other, through the
 *     same scoped client the application uses, including when the attacker
 *     guesses the other tenant's real record ids perfectly.
 *  4. A verification token is single use, expires, and cannot be replayed into
 *     a second workspace.
 *  5. Signup can never touch an existing login's password.
 *
 * The static rule in scripts/check-tenancy.mjs is a lint. This executes the
 * real functions the routes call.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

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

test("self-serve signup builds isolated workspaces", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { createSignupRequest, consumeSignupRequest, hashSignupToken } =
      await import("../../lib/signup/service");

    await t.test("an unverified signup creates NOTHING but its own request row", async () => {
      const outcome = await createSignupRequest(
        signupFor("Northstar Films", "dana@northstarfilms.co"),
        { ip: "203.0.113.10" },
      );
      assert.equal(outcome.status, "pending");

      // The whole point of the design: until the link is clicked there is no
      // tenant to bill, no login to use, and no membership to grant access.
      assert.equal(await prismaUnsafe.tenant.count(), 0);
      assert.equal(await prismaUnsafe.authUser.count(), 0);
      assert.equal(await prismaUnsafe.membership.count(), 0);
      assert.equal(await prismaUnsafe.signupRequest.count(), 1);

      const row = await prismaUnsafe.signupRequest.findFirst();
      assert.equal(row?.consumedAt, null);
      assert.equal(row?.createdTenantId, null);
      assert.notEqual(row?.passwordHash, "a-long-enough-password");
      assert.match(row!.passwordHash, /^scrypt\$/, "the password is hashed, not stored");
      assert.notEqual(row?.ipHash, "203.0.113.10");
      assert.equal(row?.ipHash?.length, 64, "the IP is stored only as a SHA-256 hash");
    });

    await t.test("the raw token is never stored, only its hash", async () => {
      const outcome = await createSignupRequest(
        signupFor("Token Check Co", "token@tokencheck.co"),
      );
      assert.equal(outcome.status, "pending");
      if (outcome.status !== "pending") return;
      const row = await prismaUnsafe.signupRequest.findFirst({
        where: { email: "token@tokencheck.co" },
      });
      assert.notEqual(row?.tokenHash, outcome.rawToken);
      assert.equal(row?.tokenHash, hashSignupToken(outcome.rawToken));
    });

    // ── the load-bearing case ────────────────────────────────────────────
    let aTenantId = "";
    let bTenantId = "";
    let aUserId = "";
    let bUserId = "";

    await t.test("two workspaces created seconds apart are both well formed", async () => {
      const first = await createSignupRequest(
        signupFor("Aurora Pictures", "owner@aurorapictures.co"),
      );
      const second = await createSignupRequest(
        signupFor("Basalt Studio", "owner@basaltstudio.co"),
      );
      assert.equal(first.status, "pending");
      assert.equal(second.status, "pending");
      if (first.status !== "pending" || second.status !== "pending") return;

      const a = await consumeSignupRequest(first.rawToken);
      const b = await consumeSignupRequest(second.rawToken);
      assert.equal(a.status, "created");
      assert.equal(b.status, "created");
      if (a.status !== "created" || b.status !== "created") return;

      aTenantId = a.tenantId;
      bTenantId = b.tenantId;
      aUserId = a.userId;
      bUserId = b.userId;

      assert.notEqual(aTenantId, bTenantId);
      assert.notEqual(a.tenantSlug, b.tenantSlug);
      assert.equal(a.tenantSlug, "aurora-pictures");
      assert.equal(b.tenantSlug, "basalt-studio");

      // Same shape scripts/provision-user.ts produces. Every new account is a
      // paid account: the workspace waits, read-only, for its first payment,
      // with no trial date and none of the Founding 100 terms.
      for (const id of [aTenantId, bTenantId]) {
        const tenant = await prismaUnsafe.tenant.findUnique({ where: { id } });
        assert.equal(tenant?.status, "AWAITING_PAYMENT");
        assert.equal(tenant?.trialEndsAt, null, "no trial date");
        assert.notEqual(tenant?.planTier, "PRODUCTION", "no founding Studio tier");
        assert.equal(tenant?.stripeSubscriptionId, null, "no subscription yet");
      }
      const configs = await prismaUnsafe.tenantConfig.findMany();
      assert.equal(configs.length, 2);
      for (const config of configs) {
        assert.ok(config.companyName.trim().length > 0);
        assert.equal(config.homeMarket, "Dallas");
        assert.equal(config.ianaTimezone, "America/New_York");
        assert.ok(config.documentNumberPrefix.trim().length > 0);
      }
      const memberships = await prismaUnsafe.membership.findMany();
      assert.equal(memberships.length, 2);
      assert.ok(memberships.every((m) => m.role === "OWNER" && m.status === "ACTIVE"));
    });

    await t.test("neither workspace can see the other's records", async () => {
      const asA = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: aTenantId }, fn);
      const asB = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: bTenantId }, fn);

      // Positive control first. A negative assertion on an empty result set is
      // worthless, so prove each side sees its OWN rows before proving it
      // cannot see the other's.
      const aConfig = await asA(() => prisma.tenantConfig.findFirst());
      const bConfig = await asB(() => prisma.tenantConfig.findFirst());
      assert.equal(aConfig?.companyName, "Aurora Pictures");
      assert.equal(bConfig?.companyName, "Basalt Studio");

      // Lists: exactly one row each, never two.
      assert.equal(await asA(() => prisma.tenantConfig.count()), 1);
      assert.equal(await asB(() => prisma.tenantConfig.count()), 1);
      assert.equal(await asA(() => prisma.membership.count()), 1);
      assert.equal(await asB(() => prisma.membership.count()), 1);

      // The probe: A names B's real config id, guessed perfectly.
      const stolen = await asA(() =>
        prisma.tenantConfig.findUnique({ where: { id: bConfig!.id } }),
      );
      assert.equal(stolen, null, "B's config id must be unreachable from A's scope");

      // And B's membership, by B's real user id.
      const stolenMembership = await asA(() =>
        prisma.membership.findFirst({ where: { clerkUserId: bUserId } }),
      );
      assert.equal(stolenMembership, null);
      const ownMembership = await asA(() =>
        prisma.membership.findFirst({ where: { clerkUserId: aUserId } }),
      );
      assert.notEqual(ownMembership, null, "control: A can find its own membership");

      // Naming the foreign tenant outright is refused, not silently served.
      await assert.rejects(
        asA(() =>
          prisma.tenantConfig.findUnique({
            where: { id: bConfig!.id, tenantId: bTenantId },
          }),
        ),
        /not the active scope/,
      );
    });

    await t.test("a workspace's AI spend is invisible to the other workspace", async () => {
      const asA = <T,>(fn: () => T | Promise<T>) =>
        withTenant({ tenantId: aTenantId, writable: true }, fn);
      const asB = <T,>(fn: () => T | Promise<T>) =>
        withTenant({ tenantId: bTenantId, writable: true }, fn);

      await asA(() =>
        prisma.aiSpendEntry.create({
          data: {
            tenantId: aTenantId,
            kind: "language",
            modelId: "anthropic/claude-opus-4.7",
            inputTokens: 1000,
            outputTokens: 1000,
            costMicroCents: 90_000,
          },
        }),
      );

      const aTotal = await asA(() =>
        prisma.aiSpendEntry.aggregate({ _sum: { costMicroCents: true }, _count: { _all: true } }),
      );
      const bTotal = await asB(() =>
        prisma.aiSpendEntry.aggregate({ _sum: { costMicroCents: true }, _count: { _all: true } }),
      );
      assert.equal(aTotal._count._all, 1, "control: A sees its own spend");
      assert.equal(aTotal._sum.costMicroCents, 90_000);
      assert.equal(bTotal._count._all, 0, "B must not see A's spend");
      assert.equal(bTotal._sum.costMicroCents, null);
    });

    await t.test("a verification token works exactly once", async () => {
      const outcome = await createSignupRequest(
        signupFor("Replay Films", "owner@replayfilms.co"),
      );
      assert.equal(outcome.status, "pending");
      if (outcome.status !== "pending") return;

      const before = await prismaUnsafe.tenant.count();
      const first = await consumeSignupRequest(outcome.rawToken);
      assert.equal(first.status, "created");
      const second = await consumeSignupRequest(outcome.rawToken);
      assert.equal(second.status, "invalid", "a replayed link must not build a second workspace");
      assert.equal(await prismaUnsafe.tenant.count(), before + 1);
    });

    await t.test("an unknown or expired token builds nothing", async () => {
      const before = await prismaUnsafe.tenant.count();
      assert.equal((await consumeSignupRequest("not-a-real-token")).status, "invalid");
      assert.equal((await consumeSignupRequest("")).status, "invalid");

      const outcome = await createSignupRequest(
        signupFor("Expired Co", "owner@expiredco.io"),
      );
      assert.equal(outcome.status, "pending");
      if (outcome.status !== "pending") return;
      await prismaUnsafe.signupRequest.update({
        where: { tokenHash: hashSignupToken(outcome.rawToken) },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      assert.equal((await consumeSignupRequest(outcome.rawToken)).status, "invalid");
      assert.equal(await prismaUnsafe.tenant.count(), before);
    });

    await t.test("signup can never overwrite an existing login", async () => {
      // "owner@aurorapictures.co" already has an AuthUser from the pair above.
      const hashBefore = await prismaUnsafe.authUser.findUnique({
        where: { email: "owner@aurorapictures.co" },
        select: { passwordHash: true, tokenVersion: true },
      });

      const outcome = await createSignupRequest({
        ...signupFor("Impostor Inc", "owner@aurorapictures.co"),
        password: "attacker-chosen-password",
      });
      assert.equal(
        outcome.status,
        "existing_account",
        "an address that already has a login gets no signup row",
      );
      // No LIVE request was written. The already-consumed row from that
      // workspace's own signup stays, which is the audit trail, not a
      // usable link.
      assert.equal(
        await prismaUnsafe.signupRequest.count({
          where: { email: "owner@aurorapictures.co", consumedAt: null },
        }),
        0,
      );

      const hashAfter = await prismaUnsafe.authUser.findUnique({
        where: { email: "owner@aurorapictures.co" },
        select: { passwordHash: true, tokenVersion: true },
      });
      assert.deepEqual(hashAfter, hashBefore, "the existing password is untouched");
    });

    await t.test("resubmitting the same address supersedes the earlier link", async () => {
      const first = await createSignupRequest(
        signupFor("Second Chance Co", "owner@secondchance.co"),
      );
      const second = await createSignupRequest(
        signupFor("Second Chance Co", "owner@secondchance.co"),
      );
      assert.equal(first.status, "pending");
      assert.equal(second.status, "pending");
      if (first.status !== "pending" || second.status !== "pending") return;

      assert.equal(
        (await consumeSignupRequest(first.rawToken)).status,
        "invalid",
        "the superseded link is dead",
      );
      assert.equal((await consumeSignupRequest(second.rawToken)).status, "created");
    });

    await t.test("two companies with the same name get different slugs", async () => {
      const first = await createSignupRequest(
        signupFor("Same Name Films", "one@samename.co"),
      );
      const second = await createSignupRequest(
        signupFor("Same Name Films", "two@samename.co"),
      );
      if (first.status !== "pending" || second.status !== "pending") return;
      const a = await consumeSignupRequest(first.rawToken);
      const b = await consumeSignupRequest(second.rawToken);
      assert.equal(a.status, "created");
      assert.equal(b.status, "created");
      if (a.status !== "created" || b.status !== "created") return;
      assert.equal(a.tenantSlug, "same-name-films");
      assert.equal(b.tenantSlug, "same-name-films-2");
      assert.notEqual(a.tenantId, b.tenantId);
    });

    // The session registry (PR #177) made `sid` a required field, backed by a
    // UserSession row. A signup that signed a bare payload would hand a new
    // owner a token that fails verification on their very next request, and
    // the symptom would read as a mystery sign-out rather than a bug in
    // signup. These two tests drive the REAL guard, tenantContextFromSession,
    // rather than re-implementing its checks.
    await t.test("a verified signup gets a revocable, registry-backed session", async () => {
      process.env.SESSION_SECRET =
        "test-only-session-secret-thirty-two-plus-characters";
      const { issueSession, revokeSession } = await import(
        "../../lib/session-registry"
      );
      const { verifySessionToken, getSessionSecret } = await import(
        "../../lib/session-auth"
      );
      const { tenantContextFromSession } = await import("../../lib/app-auth");

      const request = await createSignupRequest(
        signupFor("Lantern Post", "owner@lanternpost.co"),
      );
      assert.equal(request.status, "pending");
      if (request.status !== "pending") return;
      const created = await consumeSignupRequest(request.rawToken);
      assert.equal(created.status, "created");
      if (created.status !== "created") return;

      // Exactly what app/api/auth/signup/verify/route.ts does.
      const { token } = await issueSession({
        userId: created.userId,
        tenantId: created.tenantId,
        email: created.email,
        tokenVersion: created.tokenVersion,
        headers: new Headers({ "user-agent": "Signup Walkthrough/1.0" }),
      });

      const payload = await verifySessionToken(token, getSessionSecret());
      assert.ok(payload, "a freshly minted signup token must verify");
      if (!payload) return;
      // The blocker: no sid means app-auth fails closed on the next request.
      assert.equal(typeof payload.sid, "string");
      assert.ok(payload.sid.length > 0, "the token must carry a session id");
      assert.equal(payload.uid, created.userId);
      assert.equal(payload.tid, created.tenantId);

      // The new owner can actually authenticate.
      const context = await tenantContextFromSession(payload);
      assert.ok(context, "a brand-new signup must resolve to a tenant context");
      assert.equal(context?.tenantId, created.tenantId);
      assert.equal(context?.userId, created.userId);
      assert.equal(context?.status, "AWAITING_PAYMENT");

      // And they appear in the workspace's own session list, read the way
      // app/api/system/sessions/route.ts reads it: inside the tenant scope,
      // with no tenantId filter, because UserSession is SCOPED.
      const listed = await withTenant({ tenantId: created.tenantId }, () =>
        prisma.userSession.findMany({
          where: { OR: [{ revokedAt: null }, { revokedAt: { not: null } }] },
          orderBy: { lastSeenAt: "desc" },
        }),
      );
      assert.equal(listed.length, 1);
      assert.equal(listed[0].id, payload.sid);
      assert.equal(listed[0].userId, created.userId);
      assert.equal(listed[0].email, created.email);
      assert.equal(listed[0].revokedAt, null);
      assert.equal(listed[0].userAgent, "Signup Walkthrough/1.0");

      // Revoking that session signs them out on the next request.
      const count = await withTenant({ tenantId: created.tenantId }, () =>
        revokeSession(payload.sid, created.userId),
      );
      assert.equal(count, 1);
      assert.equal(
        await tenantContextFromSession(payload),
        null,
        "a revoked session must not resolve to a tenant context",
      );
    });

    await t.test("one workspace cannot revoke another workspace's signup session", async () => {
      process.env.SESSION_SECRET =
        "test-only-session-secret-thirty-two-plus-characters";
      const { issueSession, revokeSession } = await import(
        "../../lib/session-registry"
      );
      const { verifySessionToken, getSessionSecret } = await import(
        "../../lib/session-auth"
      );
      const { tenantContextFromSession } = await import("../../lib/app-auth");

      const mine = await createSignupRequest(
        signupFor("Harbor Cut", "owner@harborcut.co"),
      );
      const theirs = await createSignupRequest(
        signupFor("Ridgeline Media", "owner@ridgelinemedia.co"),
      );
      if (mine.status !== "pending" || theirs.status !== "pending") return;
      const a = await consumeSignupRequest(mine.rawToken);
      const b = await consumeSignupRequest(theirs.rawToken);
      if (a.status !== "created" || b.status !== "created") return;

      const victim = await issueSession({
        userId: b.userId,
        tenantId: b.tenantId,
        email: b.email,
        tokenVersion: b.tokenVersion,
      });
      const victimPayload = await verifySessionToken(
        victim.token,
        getSessionSecret(),
      );
      assert.ok(victimPayload);
      if (!victimPayload) return;

      // Workspace A names workspace B's real session id perfectly. updateMany
      // inside A's scope must match nothing rather than end B's session.
      const revoked = await withTenant({ tenantId: a.tenantId }, () =>
        revokeSession(victimPayload.sid, a.userId),
      );
      assert.equal(revoked, 0, "a foreign session id must be a no-op");
      assert.ok(
        await tenantContextFromSession(victimPayload),
        "the other workspace's session must still be live",
      );
    });

    await t.test("with Founding 100 closed, a signup through a founder's link takes no spot and adds nothing", async () => {
      // Make workspace A a founder the way the open offer did: a trial date set
      // at creation, still trialing, no subscription.
      const foundingEnd = new Date(Date.now() + 40 * 24 * 60 * 60 * 1000);
      const referrer = await prismaUnsafe.tenant.update({
        where: { id: aTenantId },
        data: { status: "TRIALING", trialEndsAt: foundingEnd, planTier: "PRODUCTION" },
      });

      const referred = await createSignupRequest({
        ...signupFor("Cinder Films", "owner@cinderfilms.co"),
        referrerSlug: referrer.slug.toUpperCase(),
      });
      assert.equal(referred.status, "pending");
      if (referred.status !== "pending") return;
      const consumed = await consumeSignupRequest(referred.rawToken);
      assert.equal(consumed.status, "created");
      if (consumed.status !== "created") return;
      assert.equal(consumed.referralCredit, null, "no month is credited");

      const after = await prismaUnsafe.tenant.findUniqueOrThrow({ where: { id: aTenantId } });
      assert.equal(after.trialEndsAt?.getTime(), foundingEnd.getTime(), "the founder's trial is untouched");

      const created = await prismaUnsafe.tenant.findUniqueOrThrow({ where: { id: consumed.tenantId } });
      assert.equal(created.status, "AWAITING_PAYMENT");
      assert.equal(created.trialEndsAt, null);

      const referredRow = await prismaUnsafe.signupRequest.findFirst({
        where: { email: "owner@cinderfilms.co" },
      });
      assert.ok(referredRow?.rewardSettledAt, "the referral settles at once, owing nothing");
    });
  } finally {
    await db.stop();
  }
});
