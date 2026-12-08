/**
 * Canonical client-options transaction (tenant-ready P1).
 *
 * Proves the new path stays on:
 * Brief -> BidScenario -> Estimate/EstimateLineItem -> Estimate.viewToken ->
 * one accepted Estimate -> one Project -> one ProjectBudget/BudgetLineItem set.
 * Legacy ApprovalToken and Budget/BudgetLine remain compatibility-only.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

type ScopedClient = Awaited<ReturnType<typeof loadRuntime>>["prisma"];

async function loadRuntime() {
  const [{ prisma, prismaUnsafe }, { withTenant }] = await Promise.all([
    import("../../lib/prisma"),
    import("../../lib/tenant-context"),
  ]);
  return { prisma, prismaUnsafe, withTenant };
}

async function seedOptionSet(
  prisma: ScopedClient,
  input: {
    tenantId: string;
    clientId: string;
    slug: string;
    status?: "DRAFT" | "SENT";
  },
) {
  const status = input.status ?? "DRAFT";
  const brief = await prisma.brief.create({
    data: {
      tenantId: input.tenantId,
      clientId: input.clientId,
      title: `${input.slug} campaign`,
      rawText: "A two-day production with three reviewed pricing paths.",
      source: "CHAT",
    },
  });

  const estimates: Record<"A" | "B" | "C", { id: string; viewToken: string | null }> =
    {} as Record<"A" | "B" | "C", { id: string; viewToken: string | null }>;

  for (const [index, label] of (["A", "B", "C"] as const).entries()) {
    const totalCents = 200_000 + index * 100_000;
    const estimate = await prisma.estimate.create({
      data: {
        tenantId: input.tenantId,
        briefId: brief.id,
        clientId: input.clientId,
        estimateNumber: `${input.slug.toUpperCase()}-${label}`,
        title: `${input.slug} campaign: Scenario ${label}`,
        status,
        totalCents,
        shareToken: `internal-${input.slug}-${label}-share-token`,
        shareExpiresAt: new Date("2099-01-01T00:00:00.000Z"),
        lineItems: {
          create: [
            {
              tenantId: input.tenantId,
              name: "Production crew",
              category: "CREW",
              department: "Production",
              rateType: "DAY",
              unitRateCents: totalCents - 50_000,
              quantity: 1,
              days: 1,
              lineTotalCents: totalCents - 50_000,
              sortOrder: 0,
            },
            {
              tenantId: input.tenantId,
              name: "Camera package",
              category: "GEAR",
              department: "Camera",
              rateType: "FLAT",
              unitRateCents: 50_000,
              quantity: 1,
              days: 1,
              lineTotalCents: 50_000,
              sortOrder: 1,
            },
          ],
        },
        snapshots: {
          create: {
            tenantId: input.tenantId,
            version: 1,
            reason: "GENERATED",
            payload: { scenario: label },
          },
        },
      },
      select: { id: true, viewToken: true },
    });
    estimates[label] = estimate;
    await prisma.bidScenario.create({
      data: {
        tenantId: input.tenantId,
        briefId: brief.id,
        label,
        title: label === "A" ? "Lean" : label === "B" ? "Base" : "Elevated",
        description: `${label} reviewed option`,
        estimateId: estimate.id,
        totalCents,
      },
    });
  }

  return { brief, estimates };
}

test("canonical client options transaction", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma, prismaUnsafe, withTenant } = await loadRuntime();
    const [{ ClientOptionsError, prepareClientOptionsLink, getClientOptionsPageData }, responseDomain] =
      await Promise.all([
        import("../../lib/client-options"),
        import("../../lib/estimate-response"),
      ]);
    const { respondToEstimateOption, EstimateResponseConflictError } = responseDomain;

    const tenantA = await prismaUnsafe.tenant.create({
      data: { slug: "client-options-a", name: "Tenant A" },
    });
    const tenantB = await prismaUnsafe.tenant.create({
      data: { slug: "client-options-b", name: "Tenant B" },
    });
    const clientA = await prismaUnsafe.client.create({
      data: { tenantId: tenantA.id, name: "Client A", isDefault: true },
    });
    const clientB = await prismaUnsafe.client.create({
      data: { tenantId: tenantB.id, name: "Client B", isDefault: true },
    });
    const asA = <T,>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: tenantA.id }, fn);
    const asB = <T,>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: tenantB.id }, fn);

    await t.test("send/link emits resolvable view tokens without legacy approval rows", async () => {
      const a = await asA(() =>
        seedOptionSet(prisma, {
          tenantId: tenantA.id,
          clientId: clientA.id,
          slug: "alpha",
        }),
      );
      await asB(() =>
        seedOptionSet(prisma, {
          tenantId: tenantB.id,
          clientId: clientB.id,
          slug: "bravo",
        }),
      );

      const prepared = await asA(() => prepareClientOptionsLink(a.brief.id));
      assert.equal(prepared.count, 3);
      assert.equal(prepared.deliveryState, "link_ready");
      assert.match(prepared.optionsUrl, /\/estimate\/options\/[a-f0-9]{64}$/);

      const page = await getClientOptionsPageData(prepared.entryToken);
      assert.equal(page.kind, "canonical");
      assert.equal(page.state, "pending");
      assert.equal(page.estimate?.title, "alpha campaign");
      assert.deepEqual(
        page.scenarios.map((scenario) => scenario.key),
        ["A", "B", "C"],
      );
      assert.ok(
        page.scenarios.every(
          (scenario) =>
            typeof scenario.responseToken === "string" &&
            /^[a-f0-9]{64}$/.test(scenario.responseToken),
        ),
      );
      assert.ok(page.scenarios.every((scenario) => !scenario.name.includes("bravo")));
      assert.equal(await prismaUnsafe.approvalToken.count(), 0);

      const sent = await asA(() =>
        prisma.estimate.findMany({
          where: { briefId: a.brief.id },
          select: { status: true, viewToken: true, viewTokenExpiresAt: true },
        }),
      );
      assert.equal(sent.length, 3);
      assert.ok(sent.every((estimate) => estimate.status === "SENT"));
      assert.ok(sent.every((estimate) => estimate.viewToken && estimate.viewTokenExpiresAt === null));

      const internalShare = `internal-alpha-B-share-token`;
      const sharePage = await getClientOptionsPageData(internalShare);
      assert.equal(sharePage.state, "not_found", "shareToken must never open client options");

      const unknownPage = await getClientOptionsPageData("f".repeat(64));
      assert.equal(unknownPage.state, "not_found");
      assert.equal(unknownPage.companyName, "Production Engine");
      assert.equal(unknownPage.scenarios.length, 0);

      const alphaTokens = await asA(() =>
        prisma.estimate.findMany({
          where: { briefId: a.brief.id },
          orderBy: { estimateNumber: "asc" },
          select: { id: true, viewToken: true },
        }),
      );
      await asA(() =>
        prisma.estimate.update({
          where: { id: alphaTokens[0]!.id },
          data: { viewTokenExpiresAt: new Date("2020-01-01T00:00:00.000Z") },
        }),
      );
      const expiredPage = await getClientOptionsPageData(alphaTokens[0]!.viewToken!);
      assert.equal(expiredPage.state, "expired");
      assert.equal(expiredPage.companyName, "Production Engine");
      assert.equal(expiredPage.scenarios.length, 0);

      const revokedToken = alphaTokens[2]!.viewToken!;
      await asA(() =>
        prisma.estimate.update({
          where: { id: alphaTokens[2]!.id },
          data: { viewToken: null, viewTokenExpiresAt: null },
        }),
      );
      const revokedPage = await getClientOptionsPageData(revokedToken);
      assert.equal(revokedPage.state, "not_found");
      assert.equal(revokedPage.scenarios.length, 0);
    });

    await t.test("concurrent link preparation converges on one actionable entry token", async () => {
      const fixture = await asA(() =>
        seedOptionSet(prisma, {
          tenantId: tenantA.id,
          clientId: clientA.id,
          slug: "send-race",
        }),
      );
      const [first, second] = await Promise.all([
        asA(() => prepareClientOptionsLink(fixture.brief.id)),
        asA(() => prepareClientOptionsLink(fixture.brief.id)),
      ]);
      assert.equal(first.entryToken, second.entryToken);
      assert.equal((await getClientOptionsPageData(first.entryToken)).state, "pending");
      assert.equal((await getClientOptionsPageData(second.entryToken)).state, "pending");
    });

    await t.test("email-required preparation rejects a missing recipient before token mutation", async () => {
      const fixture = await asA(() =>
        seedOptionSet(prisma, {
          tenantId: tenantA.id,
          clientId: clientA.id,
          slug: "no-recipient",
        }),
      );
      await assert.rejects(
        asA(() =>
          prepareClientOptionsLink(fixture.brief.id, {
            requireEmailRecipient: true,
          }),
        ),
        (error: unknown) =>
          error instanceof ClientOptionsError && error.code === "NO_RECIPIENT",
      );
      const untouched = await asA(() =>
        prisma.estimate.findMany({
          where: { briefId: fixture.brief.id },
          select: { status: true, viewToken: true },
        }),
      );
      assert.ok(untouched.every((estimate) => estimate.status === "DRAFT"));
      assert.ok(untouched.every((estimate) => estimate.viewToken === null));
    });

    await t.test("duplicate scenario links fail closed before token mutation", async () => {
      const fixture = await asA(() =>
        seedOptionSet(prisma, {
          tenantId: tenantA.id,
          clientId: clientA.id,
          slug: "ambiguous",
        }),
      );
      await asA(() =>
        prisma.bidScenario.create({
          data: {
            tenantId: tenantA.id,
            briefId: fixture.brief.id,
            label: "A",
            title: "Duplicate lean path",
            estimateId: fixture.estimates.A.id,
            totalCents: 200_000,
          },
        }),
      );

      await assert.rejects(
        asA(() => prepareClientOptionsLink(fixture.brief.id)),
        (error: unknown) =>
          error instanceof ClientOptionsError && error.code === "NO_OPTIONS",
      );
      const untouched = await asA(() =>
        prisma.estimate.findMany({
          where: { briefId: fixture.brief.id },
          select: { status: true, viewToken: true },
        }),
      );
      assert.ok(untouched.every((estimate) => estimate.status === "DRAFT"));
      assert.ok(untouched.every((estimate) => estimate.viewToken === null));
    });

    await t.test("approve is atomic and same-decision retries return one project/budget", async () => {
      const fixture = await asA(() =>
        seedOptionSet(prisma, {
          tenantId: tenantA.id,
          clientId: clientA.id,
          slug: "approve",
        }),
      );
      const prepared = await asA(() => prepareClientOptionsLink(fixture.brief.id));
      const optionB = await asA(() =>
        prisma.estimate.findFirstOrThrow({
          where: { id: fixture.estimates.B.id },
          select: { viewToken: true },
        }),
      );

      const first = await asA(() =>
        respondToEstimateOption({
          token: optionB.viewToken!,
          action: "approve",
          message: "Proceed with the base option.",
        }),
      );
      const retry = await asA(() =>
        respondToEstimateOption({
          token: optionB.viewToken!,
          action: "approve",
          message: "Proceed with the base option.",
        }),
      );

      assert.equal(first.status, "ACCEPTED");
      assert.equal(first.idempotent, false);
      assert.equal(retry.idempotent, true);
      assert.equal(retry.projectId, first.projectId);
      assert.ok(first.projectId);

      const [accepted, projects, budgets, budgetLines, legacyBudgets, legacyLines] =
        await Promise.all([
          asA(() => prisma.estimate.findMany({ where: { briefId: fixture.brief.id } })),
          asA(() => prisma.project.findMany({ where: { briefId: fixture.brief.id } })),
          asA(() => prisma.projectBudget.findMany({ where: { projectId: first.projectId! } })),
          asA(() => prisma.budgetLineItem.findMany({ where: { budget: { projectId: first.projectId! } } })),
          asA(() => prisma.budget.findMany({ where: { projectId: first.projectId! } })),
          asA(() => prisma.budgetLine.findMany({ where: { budget: { projectId: first.projectId! } } })),
        ]);
      assert.equal(accepted.filter((estimate) => estimate.status === "ACCEPTED").length, 1);
      assert.equal(accepted.filter((estimate) => estimate.status === "DECLINED").length, 2);
      assert.equal(projects.length, 1);
      assert.equal(budgets.length, 1);
      assert.equal(budgets[0]?.contractedBaseCents, 300_000);
      assert.equal(budgetLines.length, 2);
      assert.equal(
        budgetLines.reduce((sum, line) => sum + line.unitRateCents, 0),
        300_000,
      );
      assert.equal(legacyBudgets.length, 0);
      assert.equal(legacyLines.length, 0);
      assert.equal(await prismaUnsafe.approvalToken.count(), 0);

      const page = await getClientOptionsPageData(prepared.entryToken);
      assert.equal(page.state, "approved");
      assert.equal(page.projectId, first.projectId);
      assert.equal(page.approvedScenarioKey, "B");
    });

    await t.test("approval reuses a brief project instead of forking a second job", async () => {
      const fixture = await asA(() =>
        seedOptionSet(prisma, {
          tenantId: tenantA.id,
          clientId: clientA.id,
          slug: "promoted",
        }),
      );
      const existingProject = await asA(() =>
        prisma.project.create({
          data: {
            tenantId: tenantA.id,
            clientId: clientA.id,
            name: "Promoted campaign",
            briefId: fixture.brief.id,
          },
        }),
      );
      await asA(() =>
        prisma.brief.update({
          where: { id: fixture.brief.id },
          data: { projectId: existingProject.id, status: "promoted" },
        }),
      );
      await asA(() =>
        prisma.projectBudget.create({
          data: {
            tenantId: tenantA.id,
            projectId: existingProject.id,
            contractedBaseCents: 999,
            notes: "Pre-approval producer seed",
            lineItems: {
              create: {
                tenantId: tenantA.id,
                category: "I",
                description: "Wrong pre-approval option",
                rateType: "FLAT",
                unitRateCents: 999,
                quantity: 1,
                days: 1,
              },
            },
          },
        }),
      );
      await asA(() => prepareClientOptionsLink(fixture.brief.id));
      const token = await asA(() =>
        prisma.estimate.findFirstOrThrow({
          where: { id: fixture.estimates.B.id },
          select: { viewToken: true },
        }),
      );
      const result = await asA(() =>
        respondToEstimateOption({ token: token.viewToken!, action: "approve" }),
      );
      assert.equal(result.projectId, existingProject.id);
      assert.equal(result.projectCreated, false);
      assert.equal(
        await asA(() => prisma.project.count({ where: { briefId: fixture.brief.id } })),
        1,
      );
      assert.equal(
        await asA(() => prisma.projectBudget.count({ where: { projectId: existingProject.id } })),
        1,
      );
      const acceptedBudget = await asA(() =>
        prisma.projectBudget.findFirstOrThrow({
          where: { projectId: existingProject.id },
          include: { lineItems: { orderBy: { sortOrder: "asc" } } },
        }),
      );
      assert.equal(acceptedBudget.contractedBaseCents, 300_000);
      assert.equal(acceptedBudget.lineItems.length, 2);
      assert.deepEqual(
        acceptedBudget.lineItems.map((line) => line.description),
        ["Production crew", "Camera package"],
      );
      assert.equal(
        await asA(() => prisma.budget.count({ where: { projectId: existingProject.id } })),
        0,
      );
    });

    await t.test("concurrent same and sibling approvals converge on one winner", async () => {
      const same = await asA(() =>
        seedOptionSet(prisma, {
          tenantId: tenantA.id,
          clientId: clientA.id,
          slug: "same",
        }),
      );
      await asA(() => prepareClientOptionsLink(same.brief.id));
      const sameToken = await asA(() =>
        prisma.estimate.findFirstOrThrow({
          where: { id: same.estimates.B.id },
          select: { viewToken: true },
        }),
      );
      const [sameOne, sameTwo] = await Promise.all([
        asA(() => respondToEstimateOption({ token: sameToken.viewToken!, action: "approve" })),
        asA(() => respondToEstimateOption({ token: sameToken.viewToken!, action: "approve" })),
      ]);
      assert.equal(sameOne.projectId, sameTwo.projectId);
      assert.equal(await asA(() => prisma.project.count({ where: { briefId: same.brief.id } })), 1);

      const siblings = await asA(() =>
        seedOptionSet(prisma, {
          tenantId: tenantA.id,
          clientId: clientA.id,
          slug: "siblings",
        }),
      );
      await asA(() => prepareClientOptionsLink(siblings.brief.id));
      const siblingTokens = await asA(() =>
        prisma.estimate.findMany({
          where: { id: { in: [siblings.estimates.A.id, siblings.estimates.C.id] } },
          select: { id: true, viewToken: true },
        }),
      );
      const outcomes = await Promise.allSettled(
        siblingTokens.map((estimate) =>
          asA(() => respondToEstimateOption({ token: estimate.viewToken!, action: "approve" })),
        ),
      );
      assert.equal(outcomes.filter((outcome) => outcome.status === "fulfilled").length, 1);
      const rejected = outcomes.find((outcome) => outcome.status === "rejected");
      assert.ok(rejected && rejected.status === "rejected");
      assert.ok(rejected.reason instanceof EstimateResponseConflictError);
      assert.equal(await asA(() => prisma.project.count({ where: { briefId: siblings.brief.id } })), 1);
      assert.equal(
        await asA(() =>
          prisma.estimate.count({ where: { briefId: siblings.brief.id, status: "ACCEPTED" } }),
        ),
        1,
      );
    });

    await t.test("revision appends history and leaves all commercial rows intact", async () => {
      const fixture = await asB(() =>
        seedOptionSet(prisma, {
          tenantId: tenantB.id,
          clientId: clientB.id,
          slug: "revise",
        }),
      );
      await asB(() => prepareClientOptionsLink(fixture.brief.id));
      const token = await asB(() =>
        prisma.estimate.findFirstOrThrow({
          where: { id: fixture.estimates.B.id },
          select: { viewToken: true },
        }),
      );
      await asB(() =>
        respondToEstimateOption({
          token: token.viewToken!,
          action: "revise",
          message: "Move one shoot day into prelight.",
        }),
      );
      await asB(() =>
        respondToEstimateOption({
          token: token.viewToken!,
          action: "revise",
          message: "Keep the prelight and add a weather hold.",
        }),
      );

      const estimate = await asB(() =>
        prisma.estimate.findFirstOrThrow({ where: { id: fixture.estimates.B.id } }),
      );
      const snapshots = await asB(() =>
        prisma.estimateSnapshot.findMany({
          where: { estimateId: fixture.estimates.B.id, reason: "CLIENT_REVISION_REQUESTED" },
          orderBy: { version: "asc" },
        }),
      );
      assert.equal(estimate.status, "REVISION_REQUESTED");
      assert.equal(estimate.clientMessage, "Keep the prelight and add a weather hold.");
      assert.equal(snapshots.length, 2);
      assert.deepEqual(
        snapshots.map((snapshot) => (snapshot.payload as { message: string }).message),
        ["Move one shoot day into prelight.", "Keep the prelight and add a weather hold."],
      );
      assert.equal(
        await asB(() => prisma.estimateLineItem.count({ where: { estimateId: fixture.estimates.B.id } })),
        2,
      );
      assert.equal(await asB(() => prisma.project.count({ where: { briefId: fixture.brief.id } })), 0);
      assert.equal(await asB(() => prisma.projectBudget.count()), 0);
      assert.equal(await asB(() => prisma.budget.count()), 0);
      assert.equal(await asB(() => prisma.approvalToken.count()), 0);
    });

    await t.test("comment appends history without changing the commercial decision", async () => {
      const fixture = await asB(() =>
        seedOptionSet(prisma, {
          tenantId: tenantB.id,
          clientId: clientB.id,
          slug: "comment",
        }),
      );
      const prepared = await asB(() => prepareClientOptionsLink(fixture.brief.id));
      const token = await asB(() =>
        prisma.estimate.findFirstOrThrow({
          where: { id: fixture.estimates.B.id },
          select: { viewToken: true },
        }),
      );

      const result = await asB(() =>
        respondToEstimateOption({
          token: token.viewToken!,
          action: "comment",
          message: "Please confirm the music allowance.",
        }),
      );
      assert.equal(result.status, "COMMENTED");

      const [estimate, snapshots, projects, budgets] = await Promise.all([
        asB(() =>
          prisma.estimate.findFirstOrThrow({
            where: { id: fixture.estimates.B.id },
          }),
        ),
        asB(() =>
          prisma.estimateSnapshot.findMany({
            where: {
              estimateId: fixture.estimates.B.id,
              reason: "CLIENT_COMMENTED",
            },
          }),
        ),
        asB(() => prisma.project.count({ where: { briefId: fixture.brief.id } })),
        asB(() => prisma.projectBudget.count()),
      ]);
      assert.equal(estimate.status, "SENT");
      assert.equal(estimate.clientMessage, "Please confirm the music allowance.");
      assert.equal(snapshots.length, 1);
      assert.equal(projects, 0);
      assert.equal(budgets, 0);

      const page = await getClientOptionsPageData(prepared.entryToken);
      const commented = page.scenarios.find((scenario) => scenario.key === "B");
      assert.equal(commented?.latestResponseAction, "comment");
      assert.equal(
        commented?.latestResponseMessage,
        "Please confirm the music allowance.",
      );
    });

    await t.test("a late transaction failure rolls back acceptance, project, and budget", async () => {
      const fixture = await asB(() =>
        seedOptionSet(prisma, {
          tenantId: tenantB.id,
          clientId: clientB.id,
          slug: "rollback",
          status: "SENT",
        }),
      );
      await asB(() => prepareClientOptionsLink(fixture.brief.id));
      const estimate = await asB(() =>
        prisma.estimate.findFirstOrThrow({
          where: { id: fixture.estimates.B.id },
          select: { viewToken: true, currentVersion: true },
        }),
      );
      await asB(() =>
        prisma.estimateSnapshot.create({
          data: {
            tenantId: tenantB.id,
            estimateId: fixture.estimates.B.id,
            version: estimate.currentVersion + 1,
            reason: "CONFLICT_FIXTURE",
            payload: {},
          },
        }),
      );

      await assert.rejects(
        asB(() =>
          respondToEstimateOption({ token: estimate.viewToken!, action: "approve" }),
        ),
      );
      const after = await asB(() =>
        prisma.estimate.findFirstOrThrow({ where: { id: fixture.estimates.B.id } }),
      );
      const brief = await asB(() =>
        prisma.brief.findFirstOrThrow({ where: { id: fixture.brief.id } }),
      );
      assert.equal(after.status, "SENT");
      assert.equal(after.projectId, null);
      assert.equal(brief.projectId, null);
      assert.equal(await asB(() => prisma.project.count({ where: { briefId: fixture.brief.id } })), 0);
      assert.equal(await asB(() => prisma.projectBudget.count()), 0);
      assert.equal(await asB(() => prisma.budget.count()), 0);
    });

    await t.test("public response adapter rejects shareToken before the decision domain", async () => {
      const fixture = await asB(() =>
        seedOptionSet(prisma, {
          tenantId: tenantB.id,
          clientId: clientB.id,
          slug: "adapter",
        }),
      );
      await asB(() => prepareClientOptionsLink(fixture.brief.id));
      const estimate = await asB(() =>
        prisma.estimate.findFirstOrThrow({
          where: { id: fixture.estimates.B.id },
          select: { viewToken: true, shareToken: true },
        }),
      );
      const { POST } = await import("../../app/api/estimates/public/[token]/respond/route");
      const rejectedShare = await POST(
        new Request(`http://localhost/api/estimates/public/${estimate.shareToken}/respond`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "approve" }),
        }),
        { params: Promise.resolve({ token: estimate.shareToken! }) },
      );
      assert.equal(rejectedShare.status, 404);
    });

    await t.test("pre-existing ApprovalToken links retain the legacy page path", async () => {
      const [{ createEstimateFromGeneration }, { issueApprovalToken }] = await Promise.all([
        import("../../lib/estimates"),
        import("../../lib/approvals"),
      ]);
      const legacyEstimate = await asA(() =>
        createEstimateFromGeneration({
          title: "Legacy approval compatibility",
          scenarios: [
            {
              key: "A",
              name: "Lean",
              generated: {
                lineItems: [
                  {
                    name: "Crew",
                    category: "CREW",
                    department: "Production",
                    rateType: "DAY",
                    unitRate: 1_000,
                    quantity: 1,
                    days: 1,
                    lineTotal: 1_000,
                    notes: null,
                  },
                ],
              },
            },
          ],
        }),
      );
      const legacyToken = await asA(() => issueApprovalToken(legacyEstimate.id));
      const page = await getClientOptionsPageData(legacyToken.token);
      assert.equal(page.kind, "legacy");
      assert.equal(page.state, "pending");
      assert.equal(page.scenarios.length, 1);
      assert.equal(page.scenarios[0]?.name, "Lean");
    });
  } finally {
    try {
      const { prismaUnsafe } = await import("../../lib/prisma");
      await prismaUnsafe.$disconnect();
    } catch {
      // Client never initialized.
    }
    await db.stop();
  }
});
