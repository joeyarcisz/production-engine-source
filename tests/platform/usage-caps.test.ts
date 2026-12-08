import { test } from "node:test";
import assert from "node:assert/strict";
import { startDatabase } from "./helpers/ephemeral-db";

const MB = 1024 * 1024;

test("usage allowance: paying workspaces get their plan's storage, comped ones go uncapped", async () => {
  const { usageAllowance, TRIAL_STORAGE_BYTES, TRIAL_MONTHLY_EMAILS, KIB } = await import(
    "../../lib/billing/usage-caps"
  );
  const { PLAN_CATALOG } = await import("../../lib/billing/catalog");
  const noComp = new Set<string>();
  const comp = new Set(["owner-ws"]);
  const free = { storageBytes: 250 * MB, monthlyEmails: 100, label: "free" };
  const trial = { storageBytes: TRIAL_STORAGE_BYTES, monthlyEmails: TRIAL_MONTHLY_EMAILS, label: "trial" };
  const uncapped = { storageBytes: null, monthlyEmails: null, label: "comp" };
  const plan = (tier: keyof typeof PLAN_CATALOG) => ({
    storageBytes: PLAN_CATALOG[tier].storageBytes,
    monthlyEmails: null,
    label: "plan",
    planTier: tier,
  });
  const ws = (status: string, sub: string | null, planTier = "STUDIO", slug = "some-ws") =>
    ({ slug, status, stripeSubscriptionId: sub, planTier }) as Parameters<typeof usageAllowance>[0];

  assert.deepEqual(usageAllowance(ws("FREE", null, "FREE"), noComp), free);
  // A canceled subscription's id stays on a Free workspace; it is still Free.
  assert.deepEqual(usageAllowance(ws("FREE", "sub_old", "FREE"), noComp), free);
  assert.deepEqual(usageAllowance(ws("TRIALING", null), noComp), trial);
  // ACTIVE with no subscription (a granted founder, a beta or review workspace) pays nothing.
  assert.deepEqual(usageAllowance(ws("ACTIVE", null, "PRODUCTION"), noComp), trial);
  assert.deepEqual(usageAllowance(ws("CANCELED", "sub_old"), noComp), trial);
  // Paying: the plan's storage from the catalog, and email is not counted.
  for (const tier of ["SOLO", "STUDIO", "PRODUCTION", "AGENCY"] as const) {
    assert.deepEqual(usageAllowance(ws("ACTIVE", "sub_1", tier), noComp), plan(tier));
  }
  assert.deepEqual(usageAllowance(ws("PAST_DUE", "sub_1", "SOLO"), noComp), plan("SOLO"));
  assert.deepEqual(usageAllowance(ws("TRIALING", "sub_1", "PRODUCTION"), noComp), plan("PRODUCTION"));
  // A live subscription stored on the Free tier (a price that matched no plan)
  // is held to the trial allowance, not Free's 250 MB.
  assert.deepEqual(usageAllowance(ws("ACTIVE", "sub_1", "FREE"), noComp), trial);
  // The owner's comp list wins over everything.
  assert.deepEqual(usageAllowance(ws("ACTIVE", null, "STUDIO", "owner-ws"), comp), uncapped);
  assert.deepEqual(usageAllowance(ws("FREE", null, "FREE", "owner-ws"), comp), uncapped);
  assert.deepEqual(usageAllowance(ws("ACTIVE", "sub_1", "AGENCY", "owner-ws"), comp), uncapped);
  // Tenant.storageKibUsed is a 32-bit Int of KiB; every plan's storage must fit it.
  for (const tier of Object.keys(PLAN_CATALOG) as (keyof typeof PLAN_CATALOG)[]) {
    assert.ok(PLAN_CATALOG[tier].storageBytes / KIB <= 2_147_483_647, `${tier} storage fits a KiB counter`);
  }
  assert.ok(TRIAL_STORAGE_BYTES / KIB <= 2_147_483_647);
});

test("Plan & Billing states storage against the same allowance uploads are checked against", async () => {
  const { storageUsageLine, usageAllowance } = await import("../../lib/billing/usage-caps");
  const ws = (status: string, sub: string | null, planTier: string, slug = "some-ws") =>
    ({ slug, status, stripeSubscriptionId: sub, planTier }) as Parameters<typeof usageAllowance>[0];
  assert.equal(storageUsageLine(usageAllowance(ws("ACTIVE", "sub_1", "SOLO"), new Set()), 28), "28 KB of 25 GB");
  assert.equal(storageUsageLine(usageAllowance(ws("FREE", null, "FREE"), new Set()), 100 * 1024), "100 MB of 250 MB");
  assert.equal(
    storageUsageLine(usageAllowance(ws("ACTIVE", "sub_1", "AGENCY"), new Set()), 3 * 1024 * 1024),
    "3 GB of 250 GB",
  );
  // A comped workspace is counted but has no ceiling to show.
  assert.equal(storageUsageLine(usageAllowance(ws("ACTIVE", null, "STUDIO", "own-ws"), new Set(["own-ws"])), 0), "0 KB used");
});

test("declared upload size is read from the client payload, never guessed", async () => {
  const { declaredUploadBytes } = await import("../../lib/billing/usage-caps");
  assert.equal(declaredUploadBytes(JSON.stringify({ category: "x", __uploadBytes: 1234 })), 1234);
  assert.equal(declaredUploadBytes(JSON.stringify({ category: "x" })), null);
  assert.equal(declaredUploadBytes(JSON.stringify({ __uploadBytes: "1234" })), null);
  assert.equal(declaredUploadBytes("not json"), null);
  assert.equal(declaredUploadBytes(null), null);
});

test("usage caps against a real database: storage reservations and the email ledger", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  process.env.RESEND_API_KEY = "re_test";
  delete process.env.PE_AI_COMP_BUDGETS;
  const realFetch = globalThis.fetch;
  let providerCalls = 0;
  globalThis.fetch = (async () => {
    providerCalls += 1;
    return new Response(JSON.stringify({ id: `msg_${providerCalls}` }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { reserveUploadBytes, reserveStoredBytes, reserveEmailRecipients, startOfUtcMonth, UsageCapError } =
      await import("../../lib/billing/usage-caps");
    const { sendEmail } = await import("../../lib/resend-client");
    const { PLAN_CATALOG } = await import("../../lib/billing/catalog");

    const free = await prismaUnsafe.tenant.create({ data: { slug: "free-ws", name: "Free", status: "FREE" } });
    const race = await prismaUnsafe.tenant.create({ data: { slug: "race-ws", name: "Race", status: "FREE" } });
    const paid = await prismaUnsafe.tenant.create({
      data: { slug: "paid-ws", name: "Paid", status: "ACTIVE", stripeSubscriptionId: "sub_paid" },
    });
    // The counter is in KiB; MB below is 1024 KiB.
    const KIB_PER_MB = 1024;
    const kibUsed = async (id: string) =>
      (await prismaUnsafe.tenant.findUniqueOrThrow({ where: { id } })).storageKibUsed;
    const isCapError = (e: unknown) => {
      assert.ok(e instanceof UsageCapError);
      assert.equal(e.httpStatus, 402);
      assert.match(e.message, /Choose the Production Engine plan in Plan & Billing/);
      return true;
    };

    // ── Storage ──────────────────────────────────────────────────────────
    assert.equal(
      await reserveUploadBytes({ tenantId: free.id, declaredBytes: 200 * MB, routeGrantBytes: 500 * MB }),
      200 * MB,
      "a capped upload is signed for exactly what it reserved",
    );
    await assert.rejects(
      reserveUploadBytes({ tenantId: free.id, declaredBytes: 60 * MB, routeGrantBytes: 500 * MB }),
      isCapError,
    );
    assert.equal(await kibUsed(free.id), 200 * KIB_PER_MB, "a refused upload reserves nothing");
    assert.equal(
      await reserveUploadBytes({ tenantId: free.id, declaredBytes: 50 * MB, routeGrantBytes: 500 * MB }),
      50 * MB,
      "the last byte of the allowance can be used",
    );
    await assert.rejects(
      reserveUploadBytes({ tenantId: free.id, declaredBytes: 1, routeGrantBytes: 500 * MB }),
      isCapError,
    );
    assert.equal(await kibUsed(free.id), 250 * KIB_PER_MB);

    // A capped upload that does not declare its size is refused, not guessed.
    await assert.rejects(
      reserveUploadBytes({ tenantId: race.id, declaredBytes: null, routeGrantBytes: 10 * MB }),
      (e: unknown) => e instanceof UsageCapError && /how large/.test(e.message),
    );
    // Declaring more than the route allows reserves and signs only the route's limit.
    assert.equal(
      await reserveUploadBytes({ tenantId: race.id, declaredBytes: 900 * MB, routeGrantBytes: 10 * MB }),
      10 * MB,
    );
    assert.equal(await kibUsed(race.id), 10 * KIB_PER_MB);

    // Two uploads racing for the last room: exactly one gets it.
    const results = await Promise.allSettled([
      reserveUploadBytes({ tenantId: race.id, declaredBytes: 200 * MB, routeGrantBytes: 500 * MB }),
      reserveUploadBytes({ tenantId: race.id, declaredBytes: 200 * MB, routeGrantBytes: 500 * MB }),
    ]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(await kibUsed(race.id), 210 * KIB_PER_MB);

    // A paying workspace is counted against its plan and signed for what it reserved.
    assert.equal(
      await reserveUploadBytes({ tenantId: paid.id, declaredBytes: 400 * MB, routeGrantBytes: 500 * MB }),
      400 * MB,
    );
    assert.equal(await kibUsed(paid.id), 400 * KIB_PER_MB);
    // A size that is not a whole KiB is charged a whole KiB.
    await reserveUploadBytes({ tenantId: paid.id, declaredBytes: 1, routeGrantBytes: 500 * MB });
    assert.equal(await kibUsed(paid.id), 400 * KIB_PER_MB + 1);
    // A paying upload must say how large it is, the same as a capped one.
    await assert.rejects(
      reserveUploadBytes({ tenantId: paid.id, declaredBytes: null, routeGrantBytes: 10 * MB }),
      (e: unknown) => e instanceof UsageCapError && /how large/.test(e.message),
    );

    // The one plan holds 25 GB. A workspace one KiB short of it can store one more KiB, not two,
    // and the refusal names the plan and says to delete files: no larger plan is sold.
    const solo = await prismaUnsafe.tenant.create({
      data: { slug: "solo-ws", name: "Solo", status: "ACTIVE", stripeSubscriptionId: "sub_solo", planTier: "SOLO" },
    });
    const soloKib = (PLAN_CATALOG.SOLO.storageBytes / 1024);
    await prismaUnsafe.tenant.update({ where: { id: solo.id }, data: { storageKibUsed: soloKib - 1 } });
    await assert.rejects(
      reserveUploadBytes({ tenantId: solo.id, declaredBytes: 2048, routeGrantBytes: 500 * MB }),
      (e: unknown) =>
        e instanceof UsageCapError &&
        /25 GB of file storage on Production Engine/.test(e.message) &&
        !/larger plan/.test(e.message) &&
        /Delete files/.test(e.message),
    );
    assert.equal(await kibUsed(solo.id), soloKib - 1, "a refused paid upload reserves nothing");
    await reserveUploadBytes({ tenantId: solo.id, declaredBytes: 1024, routeGrantBytes: 500 * MB });
    assert.equal(await kibUsed(solo.id), soloKib);

    // A retired tier is not sold, so its refusal does not point to a larger plan either.
    const company = await prismaUnsafe.tenant.create({
      data: { slug: "company-ws", name: "Company", status: "ACTIVE", stripeSubscriptionId: "sub_co", planTier: "AGENCY" },
    });
    await prismaUnsafe.tenant.update({
      where: { id: company.id },
      data: { storageKibUsed: PLAN_CATALOG.AGENCY.storageBytes / 1024 },
    });
    await assert.rejects(
      reserveUploadBytes({ tenantId: company.id, declaredBytes: 1024, routeGrantBytes: 500 * MB }),
      (e: unknown) => e instanceof UsageCapError && !/larger plan/.test(e.message) && /Delete files/.test(e.message),
    );

    // A comped workspace is never refused, but what it declares is still counted,
    // so the count is right if it later starts paying. Undeclared uploads pass uncounted.
    process.env.PE_AI_COMP_BUDGETS = "comp-ws=5";
    const comped = await prismaUnsafe.tenant.create({ data: { slug: "comp-ws", name: "Comp", status: "FREE" } });
    assert.equal(
      await reserveUploadBytes({ tenantId: comped.id, declaredBytes: 900 * MB, routeGrantBytes: 500 * MB }),
      500 * MB,
    );
    assert.equal(await kibUsed(comped.id), 500 * KIB_PER_MB, "past Free's 250 MB and still not refused");
    assert.equal(
      await reserveUploadBytes({ tenantId: comped.id, declaredBytes: null, routeGrantBytes: 10 * MB }),
      10 * MB,
    );
    assert.equal(await kibUsed(comped.id), 500 * KIB_PER_MB);
    delete process.env.PE_AI_COMP_BUDGETS;

    // Files the server writes itself (treatment images, logos, W-9s, intake
    // copies) reserve their exact size the same way.
    const server = await prismaUnsafe.tenant.create({ data: { slug: "server-ws", name: "Server", status: "FREE" } });
    await reserveStoredBytes(server.id, 240 * MB);
    await assert.rejects(reserveStoredBytes(server.id, 20 * MB), isCapError);
    assert.equal(await kibUsed(server.id), 240 * KIB_PER_MB, "a refused server write reserves nothing");
    await reserveStoredBytes(paid.id, 100 * MB);
    assert.equal(await kibUsed(paid.id), 500 * KIB_PER_MB + 1, "a paying workspace's server writes count too");

    // ── Email ────────────────────────────────────────────────────────────
    const now = new Date();
    const lastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15));
    // 98 counted recipients this month (49 sends to two people each), plus
    // last month's 500, which must not count.
    await prismaUnsafe.emailSend.createMany({
      data: [
        ...Array.from({ length: 49 }, (_, i) => ({
          providerId: `now_${i}`,
          senderTenantId: free.id,
          route: "seed",
          toEmail: "a@b.co",
          subject: "s",
          recipientCount: 2,
          sentAt: now,
        })),
        {
          providerId: "last_month",
          senderTenantId: free.id,
          route: "seed",
          toEmail: "a@b.co",
          subject: "s",
          recipientCount: 500,
          sentAt: lastMonth,
        },
      ],
    });
    const message = { from: "x@y.co", to: "client@real.co", subject: "hi", text: "hi" };
    await withTenant({ tenantId: free.id }, async () => {
      // To, cc and bcc are three emails; only two are left.
      const refused = await sendEmail(
        { ...message, cc: "crew@real.co", bcc: "office@real.co" },
        { route: "POST /api/production/callsheets/[id]/send" },
      );
      assert.equal(refused.deliveryState, "rejected");
      assert.match(refused.error ?? "", /Choose the Production Engine plan in Plan & Billing/);
      assert.equal(providerCalls, 0, "a refused send never reaches the provider");
      await assert.rejects(
        sendEmail({ ...message, cc: "crew@real.co", bcc: "office@real.co" }, { route: "x", throwOnError: true }),
        UsageCapError,
      );

      // Platform mail always goes, and leaves a ledger row that counts as nothing.
      const platform = await sendEmail(message, { route: "POST /api/auth/forgot-password", platform: true });
      assert.equal(platform.deliveryState, "accepted");
      const row = await prismaUnsafe.emailSend.findUniqueOrThrow({ where: { providerId: platform.id! } });
      assert.equal(row.recipientCount, 0);

      // Two left: a send to two people goes and is counted as two.
      const sent = await sendEmail({ ...message, cc: "crew@real.co" }, { route: "POST /x" });
      assert.equal(sent.deliveryState, "accepted");
      const sentRow = await prismaUnsafe.emailSend.findUniqueOrThrow({ where: { providerId: sent.id! } });
      assert.equal(sentRow.recipientCount, 2);
      // Now at 100: the next one is refused.
      const after = await sendEmail(message, { route: "POST /x" });
      assert.equal(after.deliveryState, "rejected");
    });

    // A paying workspace is never counted or refused.
    await withTenant({ tenantId: paid.id }, async () => {
      const ok = await sendEmail(message, { route: "POST /x" });
      assert.equal(ok.deliveryState, "accepted");
    });
    const counter = async (id: string) =>
      prismaUnsafe.tenant.findUniqueOrThrow({ where: { id }, select: { emailCapMonth: true, emailCapCount: true } });
    assert.equal((await counter(free.id)).emailCapCount, 100, "the counter started from this month's ledger");
    assert.equal((await counter(paid.id)).emailCapCount, 0, "a paying workspace's mail is never reserved");

    // 150 sends at once against a fresh 100: exactly 100 get through.
    const mail = await prismaUnsafe.tenant.create({ data: { slug: "mail-race-ws", name: "Mail", status: "FREE" } });
    const sends = await Promise.allSettled(
      Array.from({ length: 150 }, () => reserveEmailRecipients(mail.id, 1)),
    );
    assert.equal(sends.filter((r) => r.status === "fulfilled").length, 100);
    assert.ok(
      sends.filter((r) => r.status === "rejected").every((r) => (r as PromiseRejectedResult).reason instanceof UsageCapError),
    );
    assert.equal((await counter(mail.id)).emailCapCount, 100);

    // A new month starts over: last month's full counter does not carry.
    const lastMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    await prismaUnsafe.tenant.update({
      where: { id: mail.id },
      data: { emailCapMonth: lastMonthStart, emailCapCount: 100 },
    });
    await reserveEmailRecipients(mail.id, 5);
    const rolled = await counter(mail.id);
    assert.equal(rolled.emailCapMonth?.getTime(), startOfUtcMonth(now).getTime());
    assert.equal(rolled.emailCapCount, 5);
  } finally {
    globalThis.fetch = realFetch;
    await db.stop();
  }
});
