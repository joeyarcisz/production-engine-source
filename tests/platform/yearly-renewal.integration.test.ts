/**
 * Yearly renewal notices (lib/billing/yearly-renewal.ts) against a real
 * database, with a fake invoice preview and a fake sender.
 *
 * Pins: only a renewing yearly plan in the window is noticed, once per
 * renewal; the "sent" marker is written only after the send succeeds, so a
 * failed send is retried the next night; a preview that is not the yearly
 * renewal of the row's period sends nothing; canceling plans, trials, comp
 * workspaces and monthly plans are never noticed.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { startDatabase } from "./helpers/ephemeral-db";

const DAY = 24 * 60 * 60_000;

test("yearly plans get one renewal notice, sent before it is recorded", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  delete process.env.STRIPE_SECRET_KEY;
  const savedComps = process.env.PE_AI_COMP_BUDGETS;
  process.env.PE_AI_COMP_BUDGETS = "comped-yearly=10";

  try {
    const { prisma } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { runYearlyRenewalSweep, renewalSentKey } = await import("../../lib/billing/yearly-renewal");

    const now = new Date("2026-12-01T10:00:00Z");
    const inDays = (n: number) => new Date(now.getTime() + n * DAY);
    const unix = (d: Date) => Math.floor(d.getTime() / 1000);

    const termDays = new Map<string, number>();
    const previewed: string[] = [];
    const previewRenewal = async (subscriptionId: string) => {
      previewed.push(subscriptionId);
      const row = await prisma.tenant.findFirstOrThrow({ where: { stripeSubscriptionId: subscriptionId } });
      const start = unix(row.currentPeriodEnd!);
      return {
        amount_due: 399000,
        currency: "usd",
        lines: { data: [{ period: { start, end: start + (termDays.get(subscriptionId) ?? 365) * 86400 } }] },
      };
    };

    type Notice = { workspaceName: string; recipients: string[]; renewsOn: string; amount: string };
    let sent: Notice[] = [];
    let failSend = false;
    let markerDuringSend: boolean | null = null;
    const sendNotice = async (args: Notice) => {
      if (args.recipients.length === 0) return null;
      sent.push(args);
      const marker = await prisma.workflowLock.findFirst({ where: { key: { startsWith: "yearly-renewal-sent:" } } });
      markerDuringSend = marker !== null;
      return failSend ? { error: "provider down" } : { id: "email_1" };
    };
    const sweep = () => runYearlyRenewalSweep(now, { previewRenewal, sendNotice: sendNotice as never });

    async function workspace(slug: string, data: Record<string, unknown>, options: { owner?: boolean } = {}) {
      const tenant = await prisma.tenant.create({
        data: {
          slug,
          name: `${slug} films`,
          status: "ACTIVE",
          planTier: "PRODUCTION",
          stripeCustomerId: `cus_${slug}`,
          stripeSubscriptionId: `sub_${slug}`,
          currentPeriodEnd: inDays(40),
          ...data,
        },
      });
      if (options.owner !== false) {
        await withTenant({ tenantId: tenant.id }, () =>
          prisma.membership.create({
            data: { tenantId: tenant.id, clerkUserId: `${slug}-owner`, email: `${slug}@example.com`, role: "OWNER" },
          }),
        );
      }
      return tenant;
    }

    const yearly = await workspace("yearly", {});
    await workspace("past-due", { status: "PAST_DUE" });
    await workspace("canceling", { cancelAt: inDays(40) });
    await workspace("trial", { status: "TRIALING" });
    await workspace("comped-yearly", {});
    await workspace("too-early", { currentPeriodEnd: inDays(60) });
    await workspace("too-late", { currentPeriodEnd: inDays(20) });
    await workspace("monthly-term", {});
    termDays.set("sub_monthly-term", 30);
    const ownerless = await workspace("ownerless", {}, { owner: false });

    await t.test("a renewing yearly plan in the window gets one notice with Stripe's amount", async () => {
      failSend = true;
      const failed = await sweep();
      assert.equal(failed.sent, 0);
      assert.equal(markerDuringSend, false, "the marker is not written before the send");
      assert.equal(
        await prisma.workflowLock.count({ where: { key: { startsWith: "yearly-renewal-sent:" } } }),
        0,
        "a failed send leaves no marker, so the next night tries again",
      );

      failSend = false;
      sent = [];
      previewed.length = 0;
      const first = await sweep();
      const names = sent.map((n) => n.workspaceName).sort();
      assert.deepEqual(names, ["past-due films", "yearly films"]);
      assert.equal(first.sent, 2);
      assert.equal(first.notYearly, 1, "the monthly term in the window is caught by the preview");
      assert.equal(first.comped, 1);
      assert.equal(first.failed, 1, "the workspace with no owner is retried, not marked");
      assert.ok(!previewed.includes("sub_canceling") && !previewed.includes("sub_trial"));
      assert.ok(!previewed.includes("sub_too-early") && !previewed.includes("sub_too-late"));

      const notice = sent.find((n) => n.workspaceName === "yearly films")!;
      assert.equal(notice.amount, "$3,990.00");
      assert.equal(notice.renewsOn, "January 10, 2027");
      assert.deepEqual(notice.recipients, ["yearly@example.com"]);
      assert.ok(await prisma.workflowLock.findUnique({ where: { key: renewalSentKey(yearly.id, inDays(40)) } }));
      assert.equal(
        await prisma.workflowLock.count({ where: { key: { startsWith: `yearly-renewal-sent:${ownerless.id}` } } }),
        0,
      );
    });

    await t.test("the next nights send nothing more for the same renewal", async () => {
      sent = [];
      const again = await sweep();
      assert.equal(sent.filter((n) => n.workspaceName !== "ownerless films").length, 0);
      assert.equal(again.alreadySent, 2);
    });

    await t.test("the next year's renewal is a new notice", async () => {
      await prisma.tenant.update({ where: { id: yearly.id }, data: { currentPeriodEnd: inDays(41) } });
      sent = [];
      await sweep();
      assert.deepEqual(sent.map((n) => n.workspaceName), ["yearly films"]);
    });

    await prisma.$disconnect();
  } finally {
    if (savedComps === undefined) delete process.env.PE_AI_COMP_BUDGETS;
    else process.env.PE_AI_COMP_BUDGETS = savedComps;
    await db.stop();
  }
});
