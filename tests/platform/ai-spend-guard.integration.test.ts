/**
 * The AI spend gate, executed against a real database.
 *
 * tests/platform/ai-spend-policy.test.ts proves the arithmetic. This proves
 * the thing that actually protects the owner's card: that the middleware every
 * model call passes through reads the real workspace and its real balance,
 * takes a call's worst case from prepaid credits before the call runs, settles
 * to the real cost after, refuses a call nothing pays for, and writes what it
 * just spent to both ledgers.
 *
 * The middleware is invoked exactly as the AI SDK invokes it (wrapGenerate /
 * wrapStream with a doGenerate/doStream thunk), so this is the real path, not
 * a paraphrase of it. No model is called and no money is spent.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

const OPUS = "anthropic/claude-opus-4.7";
const CREDIT = 100_000;

/** A LanguageModelV3-shaped stub. Only modelId is read by the middleware. */
const fakeModel = { modelId: OPUS } as never;

function usage(inputTokens: number, outputTokens: number) {
  return {
    inputTokens: { total: inputTokens, noCache: inputTokens, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: outputTokens, text: outputTokens, reasoning: 0 },
  };
}

/** A tiny prompt, so a call's worst case is almost all its output limit. */
function callParams(maxOutputTokens: number) {
  return {
    prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }],
    maxOutputTokens,
  } as never;
}

test("AI spend gate against a real database", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  // Small, explicit budgets so the arithmetic in the assertions is obvious.
  process.env.PE_AI_COMP_BUDGETS = "spend-comped=0.5,spend-stream=5";
  delete process.env.PE_PLATFORM_AI_USD_CAP;
  process.env.PE_AI_PRICE_OVERRIDES = "";

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { withPlatformAiScope } = await import("../../lib/platform-ai-scope");
    const { spendMeteringMiddleware, tokensFromUsage } = await import("../../lib/ai/provider");
    const { AiSpendLimitError, readAiSpendState } = await import("../../lib/ai/spend-guard");
    const credits = await import("../../lib/ai/credits");
    const { maxLanguageCallCostMicroCents } = await import("../../lib/ai/call-bound");

    const paid = await prismaUnsafe.tenant.create({
      data: { slug: "spend-paid", name: "Paid Co", status: "ACTIVE", stripeSubscriptionId: "sub_paid" },
    });
    const trial = await prismaUnsafe.tenant.create({
      data: { slug: "spend-trial", name: "Trial Co", status: "TRIALING" },
    });
    const founder = await prismaUnsafe.tenant.create({
      data: { slug: "spend-founder", name: "Founder Co", status: "ACTIVE" },
    });
    const pastDue = await prismaUnsafe.tenant.create({
      data: { slug: "spend-past-due", name: "Late Co", status: "PAST_DUE", stripeSubscriptionId: "sub_late" },
    });
    const comped = await prismaUnsafe.tenant.create({
      data: { slug: "spend-comped", name: "Comped Co", status: "ACTIVE" },
    });
    const canceled = await prismaUnsafe.tenant.create({
      data: { slug: "spend-canceled", name: "Gone Co", status: "CANCELED", aiCreditMicroCents: 50 * CREDIT },
    });

    const asTenant = <T,>(tenantId: string, writable: boolean, fn: () => T | Promise<T>) =>
      withTenant({ tenantId, writable }, fn);

    const balance = async (tenantId: string) =>
      (await prismaUnsafe.tenant.findUniqueOrThrow({ where: { id: tenantId } })).aiCreditMicroCents;

    let modelCalls = 0;
    /** Run one metered generate, exactly as the SDK would. */
    const meteredGenerate = async (
      inputTokens: number,
      outputTokens: number,
      options: { maxOutputTokens?: number; fail?: boolean; noUsage?: boolean } = {},
    ) =>
      await spendMeteringMiddleware.wrapGenerate!({
        doGenerate: async () => {
          modelCalls += 1;
          if (options.fail) throw new Error("provider error");
          return {
            content: [],
            finishReason: "stop",
            usage: options.noUsage ? undefined : usage(inputTokens, outputTokens),
          } as never;
        },
        doStream: async () => ({}) as never,
        params: callParams(options.maxOutputTokens ?? 10_000),
        model: fakeModel,
      });

    const refusedFor = (reason: string) => (error: unknown) =>
      error instanceof AiSpendLimitError && error.reason === reason;

    await t.test("no workspace gets AI without credits, a paying one included", async () => {
      for (const tenant of [paid, trial, founder, pastDue]) {
        const before = modelCalls;
        await assert.rejects(
          asTenant(tenant.id, true, () => meteredGenerate(10, 10)),
          refusedFor("no_credits"),
          tenant.slug,
        );
        assert.equal(modelCalls, before, `${tenant.slug} never reached the model`);
        assert.equal(await prismaUnsafe.aiSpendEntry.count({ where: { tenantId: tenant.id } }), 0);
      }
    });

    await t.test("a call takes its worst case first and settles to the real cost", async () => {
      assert.equal(
        await credits.grantCredits({
          tenantId: paid.id,
          kind: "INCLUDED",
          amountMicroCents: 1 * CREDIT,
          sourceRef: "invoice:in_test_1",
        }),
        true,
      );
      await asTenant(paid.id, true, () => meteredGenerate(10_000, 10_000));

      // 10k in at $5/Mtok = $0.05; 10k out at $25/Mtok = $0.25. Total $0.30.
      const entries = await asTenant(paid.id, true, () => prisma.aiSpendEntry.findMany());
      assert.equal(entries.length, 1);
      assert.equal(entries[0].costMicroCents, 30_000);
      assert.equal(entries[0].tenantId, paid.id);
      const ledger = await prismaUnsafe.aiSpendLedger.findMany({ where: { bucket: "CREDITS" } });
      assert.equal(ledger.length, 1);
      // Only the real cost left the balance; the rest of the reservation came back.
      assert.equal(await balance(paid.id), 1 * CREDIT - 30_000);
    });

    await t.test("a call whose worst case the balance cannot cover never starts", async () => {
      // $0.70 left; a 32,000-token output limit could cost $0.80.
      const before = modelCalls;
      await assert.rejects(
        asTenant(paid.id, true, () => meteredGenerate(1, 1, { maxOutputTokens: 32_000 })),
        (error: unknown) => refusedFor("insufficient_credits")(error) && /0\.70 left/.test((error as Error).message),
      );
      assert.equal(modelCalls, before);
      assert.equal(await balance(paid.id), 70_000);
    });

    await t.test("a call that fails gets its whole reservation back", async () => {
      await assert.rejects(asTenant(paid.id, true, () => meteredGenerate(0, 0, { fail: true })), /provider error/);
      assert.equal(await balance(paid.id), 70_000);
    });

    await t.test("two calls racing for the last credits cannot both run", async () => {
      const worstCase = maxLanguageCallCostMicroCents({ modelId: OPUS, call: callParams(10_000) as never });
      await prismaUnsafe.tenant.update({
        where: { id: paid.id },
        data: { aiCreditMicroCents: worstCase + 10 },
      });
      // The winner holds its reservation inside the model call until the loser
      // has been answered, so the race is real rather than one-after-the-other.
      let open!: () => void;
      const barrier = new Promise<void>((resolve) => (open = resolve));
      const run = () =>
        asTenant(paid.id, true, async () =>
          await spendMeteringMiddleware.wrapGenerate!({
            doGenerate: async () => {
              await barrier;
              return { content: [], finishReason: "stop", usage: usage(1, 1) } as never;
            },
            doStream: async () => ({}) as never,
            params: callParams(10_000),
            model: fakeModel,
          }),
        );
      const calls = [run(), run()];
      const bothRan = new Promise<"both ran">((resolve) => setTimeout(() => resolve("both ran"), 5_000).unref());
      const first = await Promise.race([...calls.map((call) => call.then(() => "ran", () => "refused")), bothRan]);
      open();
      assert.equal(first, "refused", "the second call was refused while the first held the credits");
      const results = await Promise.allSettled(calls);
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      assert.ok(results.some((r) => r.status === "rejected" && refusedFor("insufficient_credits")(r.reason)));
      assert.ok((await balance(paid.id)) >= 0);
    });

    await t.test("a cost past the reservation takes what is left and never goes below zero", async () => {
      await prismaUnsafe.tenant.update({ where: { id: paid.id }, data: { aiCreditMicroCents: 10 } });
      await credits.settleCredits({ tenantId: paid.id, reservedMicroCents: 0, costMicroCents: 1_000, modelId: OPUS });
      assert.equal(await balance(paid.id), 0);
    });

    await t.test("a source grants once, however often Stripe retries it", async () => {
      const before = await balance(founder.id);
      const grant = () =>
        credits.grantCredits({ tenantId: founder.id, kind: "PURCHASE", amountMicroCents: 4 * CREDIT, sourceRef: "checkout:cs_test" });
      assert.equal(await grant(), true);
      assert.equal(await grant(), false);
      assert.equal(await balance(founder.id), before + 4 * CREDIT);
      // Credits it bought run AI, though it pays for no plan.
      await asTenant(founder.id, true, () => meteredGenerate(10, 10));
    });

    await t.test("only a plan's own charge with money in it grants included credits", async () => {
      const line = { priceId: "price_x", periodStartSeconds: 0, periodEndSeconds: 30 * 86_400 };
      const base = { tenantId: trial.id, planTier: "STUDIO" as const, line };
      assert.equal(await credits.grantIncludedCredits({ ...base, invoiceId: "in_zero", billingReason: "subscription_create", amountPaidCents: 0 }), 0);
      assert.equal(await credits.grantIncludedCredits({ ...base, invoiceId: "in_prorate", billingReason: "subscription_update", amountPaidCents: 2_000 }), 0);
      assert.equal(await credits.grantIncludedCredits({ ...base, invoiceId: "in_manual", billingReason: "manual", amountPaidCents: 14_900 }), 0);
      assert.equal(await credits.grantIncludedCredits({ ...base, invoiceId: "in_cycle", billingReason: "subscription_cycle", amountPaidCents: 14_900 }), 40 * CREDIT);
      assert.equal(await balance(trial.id), 40 * CREDIT);
    });

    await t.test("a yearly plan's credits arrive a month at a time", async () => {
      // The clock is pinned. A month is paid only while it would still be
      // live, and months expire at noon UTC on the 1st, so one backdate from
      // the real clock pays two months mid-month and one early in a month.
      const DAY = 86_400_000;
      const year = { priceId: "price_y", periodStartSeconds: 0, periodEndSeconds: 365 * 86_400 };
      /** A yearly PRODUCTION plan; its first month paid at `paidAt`, or now. */
      const yearPaid = async (slug: string, paidAt?: Date) => {
        const tenant = await prismaUnsafe.tenant.create({
          data: { slug, name: slug, status: "ACTIVE", stripeSubscriptionId: `sub_${slug}` },
        });
        assert.equal(
          await credits.grantIncludedCredits({
            tenantId: tenant.id,
            invoiceId: `in_${slug}`,
            billingReason: "subscription_create",
            amountPaidCents: 399_000,
            planTier: "PRODUCTION",
            line: year,
            now: paidAt,
          }),
          150 * CREDIT,
        );
        if (paidAt) {
          await prismaUnsafe.aiCreditEntry.updateMany({ where: { tenantId: tenant.id }, data: { createdAt: paidAt } });
        }
        return { id: tenant.id, status: "ACTIVE", stripeSubscriptionId: `sub_${slug}` };
      };
      /** The year's months paid out so far, by number. */
      const paidMonths = async (tenantId: string) =>
        (await prismaUnsafe.aiCreditEntry.findMany({ where: { tenantId, kind: "INCLUDED" }, select: { sourceRef: true } }))
          .map((entry) => Number(entry.sourceRef.split(":month:")[1]))
          .sort((a, b) => a - b);

      // Sixty-five days after the year was paid, months two and three have
      // come due. Each is paid once, unless it would already have expired.
      const cases = [
        // Mid-month: both are still live.
        { slug: "spend-yearly", now: "2026-10-15T12:00:00Z", months: [1, 2, 3] },
        // Month two came due Oct 28 and expired at noon on Dec 1, so it is
        // not paid late. The real-clock version of this test failed CI here.
        { slug: "spend-yearly-dec", now: "2026-12-02T03:16:00Z", months: [1, 3] },
        // After a short February, month two (due Jan 25) lives until noon on
        // Mar 1: paid that morning, not that afternoon.
        { slug: "spend-yearly-mar-am", now: "2026-03-01T09:00:00Z", months: [1, 2, 3] },
        { slug: "spend-yearly-mar-pm", now: "2026-03-01T15:00:00Z", months: [1, 3] },
      ];
      for (const c of cases) {
        const now = new Date(c.now);
        const tenant = await yearPaid(c.slug, new Date(now.getTime() - 65 * DAY));
        const owed = (c.months.length - 1) * 150 * CREDIT;
        assert.equal(await credits.ensureYearlyCreditsCurrent(tenant, now), owed, c.now);
        assert.equal(await credits.ensureYearlyCreditsCurrent(tenant, now), 0, `${c.now}: paid only once`);
        assert.deepEqual(await paidMonths(tenant.id), c.months, c.now);
        assert.equal(await balance(tenant.id), c.months.length * 150 * CREDIT, c.now);
      }

      // The spend gate pays a due month on the real clock, once. Thirty-one
      // days on, month two came due yesterday, and a month due yesterday is
      // live until noon UTC on the 1st of next month at the soonest. Only
      // createdAt moves, so month one keeps today's expiry.
      const live = await yearPaid("spend-yearly-live");
      await prismaUnsafe.aiCreditEntry.updateMany({
        where: { tenantId: live.id },
        data: { createdAt: new Date(Date.now() - 31 * DAY) },
      });
      const state = await asTenant(live.id, true, () => readAiSpendState());
      assert.equal(state.creditMicroCents, 300 * CREDIT);
      await asTenant(live.id, true, () => readAiSpendState());
      assert.equal(await balance(live.id), 300 * CREDIT);
      assert.deepEqual(await paidMonths(live.id), [1, 2]);

      // A canceled year stops paying out: the mid-month year, canceled before
      // months two and three came due, gets neither.
      const midMonth = new Date(cases[0].now);
      const canceledYear = await yearPaid("spend-yearly-canceled", new Date(midMonth.getTime() - 65 * DAY));
      await prismaUnsafe.tenant.update({ where: { id: canceledYear.id }, data: { status: "CANCELED" } });
      assert.equal(await credits.ensureYearlyCreditsCurrent({ ...canceledYear, status: "CANCELED" }, midMonth), 0);
      assert.deepEqual(await paidMonths(canceledYear.id), [1]);
    });

    await t.test("a dispute freezes unspent credits once, and a win gives them back", async () => {
      const held = await balance(trial.id);
      assert.ok(held > 0);
      assert.equal(await credits.freezeCreditsForDispute(trial.id, "dp_1"), held);
      assert.equal(await credits.freezeCreditsForDispute(trial.id, "dp_1"), 0);
      assert.equal(await balance(trial.id), 0);
      await assert.rejects(asTenant(trial.id, true, () => meteredGenerate(1, 1)), refusedFor("payment_disputed"));
      assert.equal(await credits.releaseDisputeFreeze(trial.id, "dp_1"), held);
      assert.equal(await credits.releaseDisputeFreeze(trial.id, "dp_1"), 0);
      assert.equal(await balance(trial.id), held);
      // A won dispute turns AI back on.
      await asTenant(trial.id, true, () => meteredGenerate(10, 10));
    });

    await t.test("while a dispute is open nothing runs, new credits included, and a lost one keeps AI off", async () => {
      const disputed = await prismaUnsafe.tenant.create({
        data: { slug: "spend-disputed", name: "Disputed Co", status: "ACTIVE", aiCreditMicroCents: 3 * CREDIT },
      });
      assert.equal(await credits.freezeCreditsForDispute(disputed.id, "dp_open"), 3 * CREDIT);
      // Credits arriving during the dispute (a reservation coming back, a
      // purchase) sit unspendable: the call is refused before any reservation.
      await credits.grantCredits({ tenantId: disputed.id, kind: "PURCHASE", amountMicroCents: 5 * CREDIT, sourceRef: "checkout:cs_during" });
      const before = modelCalls;
      await assert.rejects(asTenant(disputed.id, true, () => meteredGenerate(1, 1)), refusedFor("payment_disputed"));
      assert.equal(modelCalls, before);
      assert.equal(await balance(disputed.id), 5 * CREDIT, "a refused call reserved nothing");

      // A dispute with nothing to freeze still holds AI, and its win releases it.
      assert.equal(await credits.releaseDisputeFreeze(disputed.id, "dp_open"), 3 * CREDIT);
      await asTenant(disputed.id, true, () => meteredGenerate(10, 10));
      await prismaUnsafe.tenant.update({ where: { id: disputed.id }, data: { aiCreditMicroCents: 0 } });
      assert.equal(await credits.freezeCreditsForDispute(disputed.id, "dp_empty"), 0);
      assert.equal(await credits.disputeHoldsAi(disputed.id), true);
      assert.equal(await credits.releaseDisputeFreeze(disputed.id, "dp_empty"), 0);
      assert.equal(await credits.disputeHoldsAi(disputed.id), false);

      // A lost dispute writes no release, so AI stays off.
      await credits.grantCredits({ tenantId: disputed.id, kind: "PURCHASE", amountMicroCents: 2 * CREDIT, sourceRef: "checkout:cs_after" });
      await credits.freezeCreditsForDispute(disputed.id, "dp_lost");
      await credits.grantCredits({ tenantId: disputed.id, kind: "PURCHASE", amountMicroCents: 2 * CREDIT, sourceRef: "checkout:cs_later" });
      await assert.rejects(asTenant(disputed.id, true, () => meteredGenerate(1, 1)), refusedFor("payment_disputed"));
    });

    await t.test("a call that reports no usage is billed at its worst case, not as free", async () => {
      assert.equal(tokensFromUsage(undefined), null);
      assert.equal(tokensFromUsage({ inputTokens: {}, outputTokens: {} } as never), null);
      assert.equal(tokensFromUsage({ inputTokens: { total: 5 }, outputTokens: {} } as never), null);
      assert.deepEqual(tokensFromUsage(usage(7, 9) as never), { inputTokens: 7, outputTokens: 9 });

      const silent = await prismaUnsafe.tenant.create({
        data: { slug: "spend-silent", name: "Silent Co", status: "ACTIVE", aiCreditMicroCents: 2 * CREDIT },
      });
      const bound = maxLanguageCallCostMicroCents({ modelId: OPUS, call: callParams(10_000), overrides: [] });
      await asTenant(silent.id, true, () => meteredGenerate(0, 0, { noUsage: true }));
      assert.equal(await balance(silent.id), 2 * CREDIT - bound, "the reservation is kept, not returned");
      const entries = await prismaUnsafe.aiSpendEntry.findMany({ where: { tenantId: silent.id } });
      assert.equal(entries.length, 1);
      assert.equal(entries[0].costMicroCents, bound);
    });

    await t.test("a discounted invoice grants no more AI than it paid for", async () => {
      assert.equal(credits.creditsCoveredByPayment(0), 0);
      assert.equal(credits.creditsCoveredByPayment(50), 0);
      // $10 less 5% and 30 cents is $9.20: nine whole credits.
      assert.equal(credits.creditsCoveredByPayment(1_000), 9);
      assert.equal(credits.creditsCoveredByPayment(14_900), 141);

      const couponed = await prismaUnsafe.tenant.create({
        data: { slug: "spend-coupon", name: "Coupon Co", status: "ACTIVE", stripeSubscriptionId: "sub_coupon" },
      });
      const month = { priceId: "price_m", periodStartSeconds: 0, periodEndSeconds: 30 * 86_400 };
      const year = { priceId: "price_y", periodStartSeconds: 0, periodEndSeconds: 365 * 86_400 };
      const base = { tenantId: couponed.id, billingReason: "subscription_cycle", planTier: "STUDIO" as const };
      assert.equal(await credits.grantIncludedCredits({ ...base, invoiceId: "in_c50", amountPaidCents: 50, line: month }), 0);
      assert.equal(await credits.grantIncludedCredits({ ...base, invoiceId: "in_c10", amountPaidCents: 1_000, line: month }), 9 * CREDIT);
      // A $100 year covers 94 credits, which is 7 a month, not the plan's 40.
      assert.equal(await credits.grantIncludedCredits({ ...base, invoiceId: "in_cy", amountPaidCents: 10_000, line: year }), 7 * CREDIT);
    });

    await t.test("a refund takes back unspent credits, each step once, and ends a yearly plan", async () => {
      const refunded = await prismaUnsafe.tenant.create({
        data: { slug: "spend-refund", name: "Refund Co", status: "ACTIVE", stripeSubscriptionId: "sub_refund" },
      });
      const year = { priceId: "price_y", periodStartSeconds: 0, periodEndSeconds: 365 * 86_400 };
      await credits.grantIncludedCredits({
        tenantId: refunded.id,
        invoiceId: "in_refund_year",
        billingReason: "subscription_create",
        amountPaidCents: 399_000,
        planTier: "PRODUCTION",
        line: year,
      });
      assert.equal(await balance(refunded.id), 150 * CREDIT);
      await prismaUnsafe.aiCreditEntry.updateMany({
        where: { tenantId: refunded.id },
        data: { createdAt: new Date(Date.now() - 65 * 86_400_000) },
      });

      assert.equal(await credits.takeBackRefundedCredits(refunded.id, "ch_r", 5_000), 50 * CREDIT);
      assert.equal(await credits.takeBackRefundedCredits(refunded.id, "ch_r", 5_000), 0, "a retry takes nothing more");
      assert.equal(await credits.takeBackRefundedCredits(refunded.id, "ch_r", 8_000), 30 * CREDIT, "only the new $30");
      assert.equal(await balance(refunded.id), 70 * CREDIT);
      // More refunded than is left: the balance stops at zero.
      assert.equal(await credits.takeBackRefundedCredits(refunded.id, "ch_r", 399_000), 70 * CREDIT);
      assert.equal(await balance(refunded.id), 0);

      // Months two and three came due, but the refund ended the year.
      assert.equal(
        await credits.ensureYearlyCreditsCurrent({ id: refunded.id, status: "ACTIVE", stripeSubscriptionId: "sub_refund" }),
        0,
      );
    });

    await t.test("a comped workspace runs inside its budget and stops at it", async () => {
      // $0.30 against a $0.50 budget: allowed, filed as comp spend, no credits touched.
      await asTenant(comped.id, true, () => meteredGenerate(10_000, 10_000));
      const comp = await prismaUnsafe.aiSpendLedger.findMany({ where: { bucket: "COMP" } });
      assert.equal(comp.length, 1);
      assert.equal(comp[0].costMicroCents, 30_000);

      // Still under, so one more call runs and overshoots by at most itself.
      await asTenant(comped.id, true, () => meteredGenerate(10_000, 10_000));
      await assert.rejects(
        asTenant(comped.id, true, () => meteredGenerate(1, 1)),
        refusedFor("comp_budget_spent"),
      );
    });

    await t.test("comp spend older than 30 days no longer counts", async () => {
      await prismaUnsafe.aiSpendEntry.updateMany({
        where: { tenantId: comped.id },
        data: { createdAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000) },
      });
      const state = await asTenant(comped.id, true, () => readAiSpendState());
      assert.equal(state.spentMicroCents, 0);
      assert.equal(state.decision.allowed, true);
    });

    await t.test("a read-only workspace is refused outright, credits or not", async () => {
      await assert.rejects(
        asTenant(canceled.id, false, () => meteredGenerate(10, 10)),
        refusedFor("workspace_not_writable"),
      );
      assert.equal(await prismaUnsafe.aiSpendEntry.count({ where: { tenantId: canceled.id } }), 0);
      assert.equal(await balance(canceled.id), 50 * CREDIT);
    });

    await t.test("streaming usage is settled after the request scope unwinds", async () => {
      const streamer = await prismaUnsafe.tenant.create({
        data: { slug: "spend-stream-credits", name: "Stream Co", status: "TRIALING", aiCreditMicroCents: 2 * CREDIT },
      });

      // wrapStream is entered INSIDE the tenant scope, then the returned stream
      // is consumed OUTSIDE it, exactly as a route handler + HTTP response do.
      const wrapped = await asTenant(streamer.id, true, async () =>
        await spendMeteringMiddleware.wrapStream!({
          doGenerate: async () => ({}) as never,
          doStream: async () =>
            ({
              stream: new ReadableStream({
                start(controller) {
                  controller.enqueue({ type: "text-delta", id: "1", delta: "hi" });
                  controller.enqueue({ type: "finish", finishReason: "stop", usage: usage(2_000, 4_000) });
                  controller.close();
                },
              }),
            }) as never,
          params: callParams(32_000),
          model: fakeModel,
        }),
      );
      // The worst case is held while the stream runs.
      assert.ok((await balance(streamer.id)) < 2 * CREDIT - 80_000);

      const reader = (wrapped.stream as ReadableStream).getReader();
      // Draining happens with NO ambient tenant scope. If the middleware did
      // not capture the scope, this row would be missing or misfiled.
      for (;;) {
        const { done } = await reader.read();
        if (done) break;
      }

      const entries = await prismaUnsafe.aiSpendEntry.findMany({ where: { tenantId: streamer.id } });
      assert.equal(entries.length, 1, "a streamed call is metered to its own workspace");
      // 2k in at $5/Mtok = $0.01; 4k out at $25/Mtok = $0.10. Total $0.11.
      assert.equal(entries[0].costMicroCents, 11_000);
      assert.equal(await balance(streamer.id), 2 * CREDIT - 11_000);
    });

    await t.test("a call with no output limit gets one, so its worst case is finite", async () => {
      const transformed = await spendMeteringMiddleware.transformParams!({
        type: "generate",
        params: { prompt: [] } as never,
        model: fakeModel,
      });
      assert.equal(transformed.maxOutputTokens, 32_000);
      const kept = await spendMeteringMiddleware.transformParams!({
        type: "generate",
        params: { prompt: [], maxOutputTokens: 400 } as never,
        model: fakeModel,
      });
      assert.equal(kept.maxOutputTokens, 400);
    });

    await t.test("a call with no workspace is refused and spends nothing", async () => {
      const before = await prismaUnsafe.aiSpendLedger.count();
      await assert.rejects(meteredGenerate(1_000, 1_000), refusedFor("no_workspace"));
      assert.equal(await prismaUnsafe.aiSpendLedger.count(), before);
    });

    await t.test("the platform operator runs only inside the platform budget", async () => {
      // The default budget is $0, so even the operator scope is refused.
      await assert.rejects(
        withPlatformAiScope("test", () => meteredGenerate(10, 10)),
        refusedFor("platform_budget_spent"),
      );

      process.env.PE_PLATFORM_AI_USD_CAP = "0.5";
      await withPlatformAiScope("test", () => meteredGenerate(10_000, 10_000));
      const platform = await prismaUnsafe.aiSpendLedger.findMany({ where: { bucket: "PLATFORM" } });
      assert.equal(platform.length, 1);
      assert.equal(platform[0].costMicroCents, 30_000);

      await withPlatformAiScope("test", () => meteredGenerate(10_000, 10_000));
      await assert.rejects(
        withPlatformAiScope("test", () => meteredGenerate(1, 1)),
        refusedFor("platform_budget_spent"),
      );
    });
  } finally {
    delete process.env.PE_AI_COMP_BUDGETS;
    delete process.env.PE_PLATFORM_AI_USD_CAP;
    await db.stop();
  }
});
