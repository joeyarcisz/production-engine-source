/**
 * The trial-expiry sweep against a real Postgres.
 *
 * lib/billing/trial-expiry.ts decides one row in isolation; this proves the
 * sweep wires that decision to the database correctly. It moves the right
 * workspaces onto Free (or read-only once every Free spot is taken), leaves every other one exactly as it found them, reads each
 * tenant's timezone from its own scoped TenantConfig rather than assuming the
 * server's, refuses an unauthenticated caller, and will not run twice at once.
 *
 * THE CLOCK IS FIXED. runTrialExpirySweep takes `now`, so every boundary case
 * below means the same thing on every future day. Seeding relative to the real
 * clock would let "ends today" and "ended yesterday" drift into each other
 * depending on the hour the suite happened to run.
 *
 * NO EMAIL LEAVES THE PROCESS. RESEND_API_KEY is deliberately unset, so
 * lib/resend-client.sendEmail short-circuits to
 * { deliveryState: "unavailable" } before it builds a client or opens a
 * socket. That doubles as the assertion that matters most about notification:
 * a mail backend that is missing or down still leaves the workspace on Free,
 * because the status write is the fix and the email is the courtesy.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

const CRON_SECRET = "test-cron-secret-value";

/** Fixed "today" for every case below: 2026-08-08 in UTC, 2026-08-08 in Tokyo. */
const NOW = new Date("2026-08-08T05:00:00Z");

/**
 * 2026-08-07 23:00 UTC is 2026-08-08 08:00 in Tokyo. Two workspaces given this
 * same end instant therefore disagree about whether the trial is over, and
 * that disagreement is the whole point of reading the tenant's zone.
 */
const ENDS_AT_ZONE_BOUNDARY = new Date("2026-08-07T23:00:00Z");

function cronRequest(secret: string | null = CRON_SECRET): Request {
  return new Request("https://production-engine.test/api/cron/trial-expiry", {
    headers: secret ? { authorization: `Bearer ${secret}` } : {},
  });
}

test("trial expiry sweep", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  process.env.CRON_SECRET = CRON_SECRET;
  delete process.env.RESEND_API_KEY;

  try {
    const { prisma } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { PE_BASELINE_TENANT_ID } = await import("../../lib/pe-baseline");
    const { runTrialExpirySweep } = await import("../../lib/billing/trial-expiry-sweep");
    const { GET } = await import("../../app/api/cron/trial-expiry/route");

    /** A workspace with the scoped config and owner a real signup would leave. */
    async function seedWorkspace(args: {
      id?: string;
      slug: string;
      status: "TRIALING" | "ACTIVE";
      trialEndsAt: Date | null;
      stripeSubscriptionId?: string | null;
      ianaTimezone?: string;
      withOwner?: boolean;
      /** Defaults to before the Founding 100 window, so the trial is an ordinary one. */
      createdAt?: Date;
    }) {
      const tenant = await prisma.tenant.create({
        data: {
          ...(args.id ? { id: args.id } : {}),
          createdAt: args.createdAt ?? new Date("2026-06-01T00:00:00Z"),
          slug: args.slug,
          name: `${args.slug} films`,
          status: args.status,
          trialEndsAt: args.trialEndsAt,
          stripeSubscriptionId: args.stripeSubscriptionId ?? null,
        },
      });
      // Scoped writes go through the tenant's own scope, and `tenantId` is
      // still passed explicitly: the extension stamps it at runtime but the
      // Unchecked create shape is what satisfies the compiler, which is the
      // same form every other seeding test here uses.
      await withTenant({ tenantId: tenant.id, writable: true }, async () => {
        await prisma.tenantConfig.create({
          data: {
            tenantId: tenant.id,
            companyName: `${args.slug} films`,
            homeMarket: "Los Angeles",
            documentNumberPrefix: args.slug.toUpperCase().slice(0, 3),
            ianaTimezone: args.ianaTimezone ?? "UTC",
          },
        });
        if (args.withOwner !== false) {
          await prisma.membership.create({
            data: {
              tenantId: tenant.id,
              clerkUserId: `user_${args.slug}`,
              email: `owner@${args.slug}.test`,
              role: "OWNER",
            },
          });
        }
      });
      return tenant;
    }

    const statusOf = async (id: string) =>
      (await prisma.tenant.findUnique({ where: { id } }))?.status;
    const planOf = async (id: string) =>
      (await prisma.tenant.findUnique({ where: { id } }))?.planTier;

    // ── seed ────────────────────────────────────────────────────────────
    // Ended two days ago, plainly.
    const expired = await seedWorkspace({
      slug: "expired",
      status: "TRIALING",
      trialEndsAt: new Date("2026-08-06T12:00:00Z"),
    });
    // Same end instant as `tokyo` below, but on the server's own calendar.
    const utcTwin = await seedWorkspace({
      slug: "utctwin",
      status: "TRIALING",
      trialEndsAt: ENDS_AT_ZONE_BOUNDARY,
      ianaTimezone: "UTC",
    });
    // Same end instant, one zone east. Still the end date there.
    const tokyo = await seedWorkspace({
      slug: "tokyo",
      status: "TRIALING",
      trialEndsAt: ENDS_AT_ZONE_BOUNDARY,
      ianaTimezone: "Asia/Tokyo",
    });
    // Ends later today. Must keep writing for the whole of its own date.
    const lastDay = await seedWorkspace({
      slug: "lastday",
      status: "TRIALING",
      trialEndsAt: new Date("2026-08-08T09:00:00Z"),
    });
    // Paying. Not the sweep's business.
    const paying = await seedWorkspace({
      slug: "paying",
      status: "ACTIVE",
      trialEndsAt: new Date("2026-01-01T00:00:00Z"),
    });
    // Mid-conversion on Stripe. Left to the webhook.
    const converting = await seedWorkspace({
      slug: "converting",
      status: "TRIALING",
      trialEndsAt: new Date("2026-01-01T00:00:00Z"),
      stripeSubscriptionId: "sub_live_1",
    });
    // Reference-data fixture with no membership. Excluded by id.
    const baseline = await seedWorkspace({
      id: PE_BASELINE_TENANT_ID,
      slug: "pe_baseline",
      status: "TRIALING",
      trialEndsAt: new Date("2026-01-01T00:00:00Z"),
      withOwner: false,
    });

    await t.test("moves the expired trials onto Free and nothing else", async () => {
      const result = await runTrialExpirySweep(NOW);

      assert.equal(result.failed, 0, JSON.stringify(result));
      assert.equal(result.movedToFree, 2, JSON.stringify(result));
      assert.equal(result.suspended, 0, JSON.stringify(result));
      assert.equal(await statusOf(expired.id), "FREE");
      assert.equal(await statusOf(utcTwin.id), "FREE");
      // Status and plan move together: a Free workspace never keeps a paid
      // plan's live-production limit.
      assert.equal(await planOf(expired.id), "FREE");
      assert.equal(await planOf(utcTwin.id), "FREE");

      // Everything else is exactly where it was.
      assert.equal(await statusOf(lastDay.id), "TRIALING");
      assert.equal(await statusOf(paying.id), "ACTIVE");
      assert.equal(await statusOf(converting.id), "TRIALING");

      assert.equal(result.skipped.trial_still_running, 2);
      assert.equal(result.skipped.stripe_owns_the_status, 1);
      assert.equal(result.skipped.no_trial_end_date, 0);
    });

    await t.test("never sweeps the reserved baseline tenant", async () => {
      // Filtered in the query, so it is not even a candidate: it reaches no
      // decision and contributes to no counter.
      assert.equal(await statusOf(baseline.id), "TRIALING");
    });

    // ── the bug a server-timezone comparison would ship ──────────────────
    await t.test("honours the workspace's own calendar, not the server's", async () => {
      // Same trialEndsAt, same instant, opposite answers. 2026-08-07 23:00 UTC
      // is already yesterday in UTC but is still 2026-08-08 in Tokyo, so the
      // Tokyo workspace keeps its trial while its UTC twin moves to Free. A
      // `trialEndsAt <= now` query would have moved both.
      assert.equal(await statusOf(utcTwin.id), "FREE");
      assert.equal(await statusOf(tokyo.id), "TRIALING");

      // Once Tokyo's own date rolls over, it moves like any other.
      const nextDayInTokyo = new Date("2026-08-09T00:00:00Z");
      await runTrialExpirySweep(nextDayInTokyo);
      assert.equal(await statusOf(tokyo.id), "FREE");
    });

    await t.test("a missing mail backend still leaves the workspace on Free", async () => {
      // Every move above ran with RESEND_API_KEY unset against a seeded
      // owner, so notification failed and the status write stood regardless.
      assert.equal(await statusOf(expired.id), "FREE");
      assert.equal(await statusOf(utcTwin.id), "FREE");
    });

    await t.test("running again is a no-op, not a second move", async () => {
      const result = await runTrialExpirySweep(NOW);
      assert.equal(result.movedToFree, 0);
      assert.equal(result.suspended, 0);
      // A Free workspace is no longer TRIALING, so it is not even a
      // candidate, which is what stops the email re-sending every night.
      // The Tokyo sweep above ran a day later and took `lastDay` with it, so
      // the only workspace still trialing is the one Stripe owns.
      assert.equal(result.candidates, 1, JSON.stringify(result));
      assert.equal(result.skipped.stripe_owns_the_status, 1);
      assert.equal(await statusOf(expired.id), "FREE");
      assert.equal(await statusOf(converting.id), "TRIALING");
    });

    await t.test("a trialing workspace with no end date is reported, not suspended", async () => {
      const dateless = await seedWorkspace({
        slug: "dateless",
        status: "TRIALING",
        trialEndsAt: null,
      });
      const result = await runTrialExpirySweep(NOW);
      assert.equal(result.skipped.no_trial_end_date, 1);
      assert.equal(result.movedToFree, 0);
      assert.equal(result.suspended, 0);
      assert.equal(await statusOf(dateless.id), "TRIALING");
    });

    await t.test("a founder no client has paid yet gets another month, not a suspension", async () => {
      const founderNow = new Date("2026-12-22T12:00:00Z");
      const founder = await seedWorkspace({
        slug: "founder",
        status: "TRIALING",
        createdAt: new Date("2026-09-24T06:00:00Z"),
        trialEndsAt: new Date("2026-12-23T06:00:00Z"),
      });
      const sent: { endsOn: string; recipients: string[] }[] = [];
      const result = await runTrialExpirySweep(founderNow, {
        sendExtended: async (args) => {
          sent.push({ endsOn: args.endsOn, recipients: args.recipients });
          return { id: "test-send" } as never;
        },
      });
      assert.equal(result.extended, 1);
      assert.deepEqual(sent, [{ endsOn: "January 22, 2027", recipients: ["owner@founder.test"] }]);
      // A second run the same night neither extends nor emails again.
      const again = await runTrialExpirySweep(founderNow, {
        sendExtended: async () => {
          throw new Error("must not send twice");
        },
      });
      assert.equal(again.extended, 0);
      assert.equal(result.suspended, 0);
      assert.equal(result.reminded, 0);
      const after = await prisma.tenant.findUnique({ where: { id: founder.id } });
      assert.equal(after?.status, "TRIALING");
      assert.deepEqual(after?.trialEndsAt, new Date("2027-01-22T06:00:00Z"));
      await prisma.tenant.update({ where: { id: founder.id }, data: { status: "CANCELED" } });
    });

    await t.test("a workspace with no active owner still moves to Free", async () => {
      const orphan = await seedWorkspace({
        slug: "orphan",
        status: "TRIALING",
        trialEndsAt: new Date("2026-08-01T00:00:00Z"),
        withOwner: false,
      });
      const result = await runTrialExpirySweep(NOW);
      assert.equal(result.movedToFree, 1);
      assert.equal(result.notifyFailed, 1);
      assert.equal(await statusOf(orphan.id), "FREE");
    });

    await t.test("a checkout that lands mid-sweep is never overwritten", async () => {
      // Expired and still TRIALING at read time, same as `expired` above.
      const paidMidSweep = await seedWorkspace({
        slug: "paidmidsweep",
        status: "TRIALING",
        trialEndsAt: new Date("2026-08-01T00:00:00Z"),
      });
      const result = await runTrialExpirySweep(NOW, {
        beforeSuspend: async (tenantId) => {
          if (tenantId !== paidMidSweep.id) return;
          // The webhook's own write: ACTIVE plus a real subscription id,
          // landing after the sweep's read and before its suspending write.
          await prisma.tenant.update({
            where: { id: tenantId },
            data: { status: "ACTIVE", stripeSubscriptionId: "sub_live_midsweep" },
          });
        },
      });

      assert.equal(await statusOf(paidMidSweep.id), "ACTIVE");
      assert.notEqual(await planOf(paidMidSweep.id), "FREE");
      assert.equal(result.movedToFree, 0, JSON.stringify(result));
      assert.equal(result.suspended, 0, JSON.stringify(result));
      assert.equal(result.skipped.not_trialing, 1, JSON.stringify(result));
    });

    await t.test("an ended trial goes read-only when every Free spot is taken", async () => {
      const { FREE_WORKSPACE_LIMIT } = await import("../../lib/billing/free-plan");
      const taken = await prisma.tenant.count({ where: { status: "FREE" } });
      const fillers = Array.from({ length: FREE_WORKSPACE_LIMIT - taken }, (_, i) => ({
        slug: `freefill${i}`,
        name: `free filler ${i}`,
        status: "FREE" as const,
        planTier: "FREE" as const,
      }));
      await prisma.tenant.createMany({ data: fillers });
      try {
        const late = await seedWorkspace({
          slug: "latecomer",
          status: "TRIALING",
          trialEndsAt: new Date("2026-08-01T00:00:00Z"),
        });
        const result = await runTrialExpirySweep(NOW);
        assert.equal(result.movedToFree, 0, JSON.stringify(result));
        assert.equal(result.suspended, 1, JSON.stringify(result));
        // Read-only, exactly as before Free existed, and still on its trial
        // plan: it never takes a Free spot it did not get.
        assert.equal(await statusOf(late.id), "SUSPENDED");
        assert.notEqual(await planOf(late.id), "FREE");
        assert.equal(await prisma.tenant.count({ where: { status: "FREE" } }), FREE_WORKSPACE_LIMIT);
      } finally {
        await prisma.tenant.deleteMany({ where: { slug: { startsWith: "freefill" } } });
      }
    });

    // ── the route's two guards ──────────────────────────────────────────
    await t.test("a trial about to end is warned once, and only inside the window", async () => {
      const soon = await seedWorkspace({
        slug: "soon",
        status: "TRIALING",
        trialEndsAt: new Date(NOW.getTime() + 2 * 24 * 60 * 60_000),
      });
      const later = await seedWorkspace({
        slug: "later",
        status: "TRIALING",
        trialEndsAt: new Date(NOW.getTime() + 9 * 24 * 60 * 60_000),
      });
      const sent: { workspaceName: string; daysLeft: number; recipients: string[] }[] = [];
      const sendReminder = async (args: {
        workspaceName: string;
        daysLeft: number;
        endsOn: string;
        recipients: string[];
      }) => {
        // Only the two workspaces this case owns; earlier seeds sit in the
        // window too and are not what is being counted here.
        if (!["soon films", "later films"].includes(args.workspaceName)) return { error: "not under test" };
        sent.push(args);
        return { id: "email_1" };
      };

      await runTrialExpirySweep(NOW, { sendReminder: sendReminder as never });
      await runTrialExpirySweep(NOW, { sendReminder: sendReminder as never });
      await runTrialExpirySweep(new Date(NOW.getTime() + 24 * 60 * 60_000), {
        sendReminder: sendReminder as never,
      });

      assert.equal(sent.length, 1, JSON.stringify(sent));
      assert.equal(sent[0].workspaceName, "soon films");
      assert.equal(sent[0].daysLeft, 2);
      assert.deepEqual(sent[0].recipients, ["owner@soon.test"]);
      // A reminder warns. It never changes what the workspace can do.
      assert.equal(await statusOf(soon.id), "TRIALING");
      assert.equal(await statusOf(later.id), "TRIALING");
    });

    await t.test("a reminder that fails to send is tried again the next night", async () => {
      await seedWorkspace({
        slug: "retry",
        status: "TRIALING",
        trialEndsAt: new Date(NOW.getTime() + 3 * 24 * 60 * 60_000),
      });
      let attempts = 0;
      const flaky = async (args: { workspaceName: string }) => {
        if (args.workspaceName !== "retry films") return { error: "not under test" };
        attempts++;
        return attempts === 1 ? { error: "mail backend down" } : { id: "email_2" };
      };
      const first = await runTrialExpirySweep(NOW, { sendReminder: flaky as never });
      assert.ok(first.remindFailed >= 1);
      await runTrialExpirySweep(new Date(NOW.getTime() + 24 * 60 * 60_000), {
        sendReminder: flaky as never,
      });
      await runTrialExpirySweep(new Date(NOW.getTime() + 2 * 24 * 60 * 60_000), {
        sendReminder: flaky as never,
      });
      assert.equal(attempts, 2);
    });

    await t.test("the reminder names the date and promises nothing is deleted", async () => {
      const { buildTrialReminderEmail } = await import("../../lib/billing/trial-expiry-notice");
      const mail = buildTrialReminderEmail({
        workspaceName: "A <b> Films",
        daysLeft: 1,
        endsOn: "August 9, 2026",
        settingsUrl: "https://production-engine.com/app/settings",
      });
      assert.match(mail.subject, /ends tomorrow/);
      assert.match(mail.html, /August 9, 2026/);
      assert.match(mail.html, /Nothing will be deleted/);
      assert.ok(!mail.html.includes("<b> Films"), "workspace name is escaped");
      assert.ok(!mail.html.includes("\u2014"));
    });

    await t.test("every trial email gives a reply somewhere to land", async () => {
      // Reminder, ended, founding-extension and referral-credit emails all invite a reply and
      // all go out from a no-reply sender.
      const { readFileSync } = await import("node:fs");
      const { PLATFORM_REPLY_TO_EMAIL } = await import("../../lib/platform/mail");
      assert.match(PLATFORM_REPLY_TO_EMAIL, /^[^@\s]+@[^@\s]+\.[^@\s]+$/);
      assert.ok(!PLATFORM_REPLY_TO_EMAIL.startsWith("no-reply"));
      const source = readFileSync("lib/billing/trial-expiry-notice.ts", "utf8");
      assert.equal(source.match(/replyTo: PLATFORM_REPLY_TO_EMAIL/g)?.length, 4);
    });

    await t.test("an unauthenticated caller is refused and changes nothing", async () => {
      const survivor = await seedWorkspace({
        slug: "survivor",
        status: "TRIALING",
        trialEndsAt: new Date("2026-08-01T00:00:00Z"),
      });
      assert.equal((await GET(cronRequest(null))).status, 401);
      assert.equal((await GET(cronRequest("wrong-secret-value"))).status, 401);
      assert.equal(await statusOf(survivor.id), "TRIALING");
    });

    await t.test("an overlapping tick backs off instead of double-sweeping", async () => {
      const { WORKFLOW_LOCKS, claimWorkflowLock, releaseWorkflowLock } = await import(
        "../../lib/workflow-lock"
      );
      assert.equal(await claimWorkflowLock(WORKFLOW_LOCKS.trialExpiry, 60_000), true);
      try {
        const response = await GET(cronRequest());
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), { skipped: "already_running" });
      } finally {
        await releaseWorkflowLock(WORKFLOW_LOCKS.trialExpiry);
      }
    });
  } finally {
    await db.stop();
  }
});
