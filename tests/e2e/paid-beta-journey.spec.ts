/**
 * T018 paid-beta acceptance: one real producer-to-cash journey per browser
 * project. The fixture is deterministic, but every state change goes through
 * the shipped browser or HTTP surface and every consequential claim is checked
 * against the tenant-scoped database.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";

import { prisma } from "../../lib/prisma";
import { withTenant } from "../../lib/tenant-context";
import {
  gotoApp,
  seedFixture,
  signIn,
  skipUnless,
  t018JourneyForProject,
} from "./helpers/env";

const MESSY_BRIEF = [
  "ok so we need like a video for the product launch?? 2 days maybe 3,",
  "CEO interview plus b-roll at the Dallas office, some product shots on white,",
  "needs color + light motion gfx, deliver a 2 min hero and 3 social cuts,",
  "budget is 'whatever is reasonable' per the client email.",
].join(" ");

type BrowserJsonResponse<T> = {
  status: number;
  body: T | null;
  text: string;
};

async function browserJson<T>(
  page: Page,
  path: string,
  init: {
    method?: string;
    headers?: Record<string, string>;
    body?: unknown;
  } = {},
): Promise<BrowserJsonResponse<T>> {
  return page.evaluate(
    async ({ target, requestInit }) => {
      const response = await fetch(target, {
        method: requestInit.method ?? "GET",
        headers: {
          accept: "application/json",
          ...(requestInit.body === undefined
            ? {}
            : { "Content-Type": "application/json" }),
          ...requestInit.headers,
        },
        credentials: "same-origin",
        body:
          requestInit.body === undefined
            ? undefined
            : JSON.stringify(requestInit.body),
      });
      const text = await response.text();
      let body: unknown = null;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        body = null;
      }
      return { status: response.status, body, text };
    },
    { target: path, requestInit: init },
  ) as Promise<BrowserJsonResponse<T>>;
}

function scenarioCard(page: Page, label: "Lean path" | "Recommended path" | "Full path") {
  return page.locator("article").filter({ hasText: label });
}

async function expectScenario(
  page: Page,
  input: {
    label: "Lean path" | "Recommended path" | "Full path";
    total: string;
    lines: string[];
  },
) {
  const card = scenarioCard(page, input.label);
  await expect(card).toHaveCount(1);
  await expect(card.getByText(input.label, { exact: true })).toBeVisible();
  await expect(card.getByText(input.total, { exact: true })).toBeVisible();
  await card.getByText("Line-item detail", { exact: true }).click();
  for (const line of input.lines) {
    await expect(card.getByText(line, { exact: true })).toBeVisible();
  }
}

async function expectMoneyTile(page: Page, label: string, value: string) {
  const tile = page.locator("dl > div").filter({ hasText: label }).first();
  await expect(tile).toContainText(label);
  await expect(tile).toContainText(value);
}

test.describe("paid beta: estimate to partial-payment AR", () => {
  test("producer and client complete the representative job without manual rescue", async ({
    page,
  }, testInfo) => {
    skipUnless("tenantA", "tenantB", "testDb", "seedFixture");
    test.setTimeout(420_000);
    page.setDefaultTimeout(15_000);

    await page.setExtraHTTPHeaders({
      "x-real-ip":
        testInfo.project.name === "mobile-chromium"
          ? "127.0.0.12"
          : "127.0.0.11",
    });

    for (const providerEnv of [
      "RESEND_API_KEY",
      "SENTRY_DSN",
      "NEXT_PUBLIC_SENTRY_DSN",
      "AI_GATEWAY_API_KEY",
    ]) {
      expect(
        process.env[providerEnv]?.trim() ?? "",
        `${providerEnv} must stay empty during the local acceptance journey`,
      ).toBe("");
    }

    const externalHttpRequests = new Set<string>();
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (
        (url.protocol === "http:" || url.protocol === "https:") &&
        url.hostname !== "127.0.0.1" &&
        url.hostname !== "localhost"
      ) {
        externalHttpRequests.add(`${request.method()} ${url.origin}${url.pathname}`);
      }
    });

    const fixture = seedFixture();
    const { a, b } = fixture;
    const journey = t018JourneyForProject(testInfo.project.name);
    const tenantAContext = {
      tenantId: a.tenantId,
      userId: a.userId,
      role: "OWNER",
      writable: true,
    } as const;

    await signIn(page, a.email, a.password);

    // The producer explicitly chose the workspace's configured market source.
    // The brief is entered through the real estimator UI, but this deterministic
    // release proof does not spend money on or depend on a live model call.
    await gotoApp(page, "/app/estimator");
    await expect(page.getByRole("heading", { name: "AI Estimator" })).toBeVisible();
    await expect(page.getByText(/Priced on DFW rates/)).toBeVisible();
    const estimatorBrief = page.locator("#aiestimate-panel-project-brief");
    await estimatorBrief.fill(MESSY_BRIEF);
    await expect(page.getByRole("button", { name: "Generate Estimate" })).toBeEnabled();

    // Link preparation must not call the mail provider. It moves all three
    // deterministic options to SENT and returns the recommended token.
    const sent = await browserJson<{
      success: boolean;
      optionsUrl: string;
      sentTo: string | null;
      count: number;
      deliveryState: string;
    }>(page, `/api/scope-engine/briefs/${journey.briefId}/send-options`, {
      method: "POST",
      body: { email: false },
    });
    expect(sent.status, sent.text).toBe(200);
    expect(sent.body).toMatchObject({
      success: true,
      sentTo: null,
      count: 3,
      deliveryState: "link_ready",
    });
    expect(new URL(sent.body!.optionsUrl).pathname).toBe(
      `/estimate/options/${journey.entryToken}`,
    );

    // The client link must work without inheriting the producer's session.
    // The producer signs back in only after the client decision is complete.
    await page.context().clearCookies();
    await page.goto(`/estimate/options/${journey.entryToken}`, {
      waitUntil: "domcontentloaded",
      timeout: 120_000,
    });
    await expect(page.getByRole("heading", { name: "Estimate Options" })).toBeVisible();
    await expect(page.locator("article")).toHaveCount(3);
    await expectScenario(page, {
      label: "Lean path",
      total: "$7,000.00",
      lines: [
        "One-day interview crew",
        "One-day camera package",
        "Hero edit",
      ],
    });
    await expectScenario(page, {
      label: "Recommended path",
      total: "$10,000.00",
      lines: [
        "Two-day interview and b-roll crew",
        "Two-day camera and lighting package",
        "Hero edit plus three social cutdowns",
      ],
    });
    await expectScenario(page, {
      label: "Full path",
      total: "$14,000.00",
      lines: [
        "Three-day interview and product crew",
        "Three-day cinema, lighting, and product package",
        "Hero edit and motion graphics",
        "Six social cutdowns",
      ],
    });

    // Comment on A, then prove the persisted evidence survives a clean URL.
    const commentPanel = page.locator("section").filter({
      has: page.getByRole("heading", { name: "Add a comment" }),
    });
    await commentPanel
      .getByLabel("Option to comment on")
      .selectOption(journey.optionTokens.A);
    await commentPanel
      .getByRole("textbox", { name: "Comment", exact: true })
      .fill("Can the lean path keep the product-on-white setup?");
    await commentPanel.getByRole("button", { name: "Send comment" }).click();
    await page.waitForURL((url) => url.searchParams.get("comment") === "1");
    await expect(page.getByText(/Comment recorded for option A/)).toBeVisible();
    await page.goto(`/estimate/options/${journey.entryToken}`);
    await expect(page.getByText(/Comment recorded for option A/)).toBeVisible();

    // Request a revision on C and prove that state also survives a clean URL.
    const revisionPanel = page.locator("section").filter({
      has: page.getByRole("heading", { name: "Need a revision?" }),
    });
    await revisionPanel
      .getByLabel("Option to revise")
      .selectOption(journey.optionTokens.C);
    await revisionPanel
      .getByLabel("Requested changes")
      .fill("Keep the third shoot day, but remove the product turntable setup.");
    await revisionPanel.getByRole("button", { name: "Request revision" }).click();
    await page.waitForURL((url) => url.searchParams.get("revision") === "1");
    await expect(page.getByText(/Revision request recorded/)).toBeVisible();
    await page.goto(`/estimate/options/${journey.entryToken}`);
    await expect(page.getByText(/Revision request recorded/)).toBeVisible();

    // B remains approvable after the comment and revision history.
    const recommended = scenarioCard(page, "Recommended path");
    await recommended
      .getByLabel("Approval note")
      .fill("Approved. Use PO T018-BETA and start preproduction.");
    await recommended.getByRole("button", { name: "Approve Recommended" }).click();
    await page.waitForURL(
      (url) =>
        url.searchParams.get("approved") === "1" &&
        url.searchParams.get("scenario") === "B",
    );
    await expect(
      page.getByText(/Approved\. The selected option is locked/),
    ).toBeVisible();
    await expect(page.locator("article")).toHaveCount(1);
    await expect(page.getByText("Recommended path", { exact: true })).toBeVisible();
    await expect(page.getByText("Lean path", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Full path", { exact: true })).toHaveCount(0);

    const approvalState = await withTenant(tenantAContext, async () => {
      const [estimates, briefs, projects, legacyApprovalTokens] = await Promise.all([
        prisma.estimate.findMany({
          where: { id: { in: Object.values(journey.estimateIds) } },
          select: { id: true, status: true, projectId: true },
        }),
        prisma.brief.findMany({
          where: { id: journey.briefId },
          select: { id: true, projectId: true },
        }),
        prisma.project.findMany({
          where: { briefId: journey.briefId },
          select: {
            id: true,
            approvedScenarioKey: true,
          },
        }),
        prisma.approvalToken.count({
          where: { estimateId: { in: Object.values(journey.estimateIds) } },
        }),
      ]);
      const project = projects[0];
      const [budgets, legacyBudgets, legacyBudgetLines] = project
        ? await Promise.all([
            prisma.projectBudget.findMany({
              where: { projectId: project.id },
              include: { lineItems: { orderBy: { sortOrder: "asc" } } },
            }),
            prisma.budget.count({ where: { projectId: project.id } }),
            prisma.budgetLine.count({
              where: { budget: { projectId: project.id } },
            }),
          ])
        : [[], 0, 0] as const;
      return {
        estimates,
        briefs,
        projects,
        budgets: budgets.map((budget) => ({
          id: budget.id,
          contractedBaseCents: budget.contractedBaseCents,
          acceptedEstimateId: budget.acceptedEstimateId,
          baselineLockedAt: budget.baselineLockedAt,
          lines: budget.lineItems.map((line) => ({
            id: line.id,
            description: line.description,
            unitRateCents: line.unitRateCents,
            quantity: Number(line.quantity),
            days: Number(line.days),
            taxable: line.taxable,
            sortOrder: line.sortOrder,
          })),
        })),
        legacyBudgets,
        legacyBudgetLines,
        legacyApprovalTokens,
      };
    });

    expect(approvalState.briefs).toHaveLength(1);
    expect(approvalState.projects).toHaveLength(1);
    const projectId = approvalState.projects[0]!.id;
    expect(approvalState.briefs[0]!.projectId).toBe(projectId);
    expect(approvalState.projects[0]).toMatchObject({
      approvedScenarioKey: "B",
    });
    expect(
      Object.fromEntries(approvalState.estimates.map((row) => [row.id, row.status])),
    ).toEqual({
      [journey.estimateIds.A]: "DECLINED",
      [journey.estimateIds.B]: "ACCEPTED",
      [journey.estimateIds.C]: "DECLINED",
    });
    expect(
      approvalState.estimates.find((row) => row.id === journey.estimateIds.B)
        ?.projectId,
    ).toBe(projectId);
    expect(approvalState.budgets).toHaveLength(1);
    const lockedBudget = approvalState.budgets[0]!;
    expect(lockedBudget).toMatchObject({
      contractedBaseCents: journey.expected.totals.B,
      acceptedEstimateId: journey.estimateIds.B,
    });
    expect(lockedBudget.baselineLockedAt).toBeTruthy();
    expect(lockedBudget.lines).toHaveLength(3);
    expect(
      lockedBudget.lines.reduce(
        (sum, line) => sum + line.unitRateCents * line.quantity * line.days,
        0,
      ),
    ).toBe(journey.expected.totals.B);
    expect(approvalState.legacyBudgets).toBe(0);
    expect(approvalState.legacyBudgetLines).toBe(0);
    expect(approvalState.legacyApprovalTokens).toBe(0);

    const lockedSnapshot = {
      contractedBaseCents: lockedBudget.contractedBaseCents,
      lines: lockedBudget.lines,
    };
    await signIn(page, a.email, a.password);
    const baseMutation = await browserJson<{ error?: string }>(
      page,
      `/api/production/projects/${projectId}/budget`,
      { method: "PATCH", body: { contractedBaseCents: 999_999 } },
    );
    expect(baseMutation.status, baseMutation.text).toBe(409);
    const lineMutation = await browserJson<{ error?: string }>(
      page,
      `/api/production/projects/${projectId}/budget/items`,
      {
        method: "POST",
        body: { category: "I", description: "Forbidden baseline line", rate: 1 },
      },
    );
    expect(lineMutation.status, lineMutation.text).toBe(409);
    const lockedAfter = await withTenant(tenantAContext, async () => {
      const budget = await prisma.projectBudget.findFirstOrThrow({
        where: { projectId },
        include: { lineItems: { orderBy: { sortOrder: "asc" } } },
      });
      return {
        contractedBaseCents: budget.contractedBaseCents,
        lines: budget.lineItems.map((line) => ({
          id: line.id,
          description: line.description,
          unitRateCents: line.unitRateCents,
          quantity: Number(line.quantity),
          days: Number(line.days),
          taxable: line.taxable,
          sortOrder: line.sortOrder,
        })),
      };
    });
    expect(lockedAfter).toEqual(lockedSnapshot);

    // Build and issue the exact 50/50 schedule through the producer UI.
    await gotoApp(page, `/app/production/projects/${projectId}/invoicing`);
    await page.getByRole("button", { name: "Set billing schedule" }).click();
    await expect(
      page.getByRole("heading", { name: "Billing schedule", exact: true }),
    ).toBeVisible();
    await page.getByLabel("Milestone").fill("Production deposit");
    // Exact: the invoicing page also carries the reimbursables form, whose
    // "Markup percent (optional)" field a substring match picks up too.
    await page.getByLabel("Percent", { exact: true }).fill("50");
    await page.getByLabel("Due days after issue").fill("0");
    await page.getByRole("button", { name: "Add milestone" }).click();
    await page.getByLabel("Milestone").nth(1).fill("Final delivery");
    await page.getByLabel("Percent", { exact: true }).nth(1).fill("50");
    await page.getByLabel("Due days after issue").nth(1).fill("30");
    await page.getByRole("button", { name: "Save schedule" }).click();
    await expect(page.getByRole("button", { name: "New invoice" })).toBeVisible();

    const schedule = await withTenant(tenantAContext, async () => {
      const budget = await prisma.projectBudget.findFirstOrThrow({
        where: { projectId },
        select: { billingTermsJson: true },
      });
      return budget.billingTermsJson as {
        version: number;
        milestones: Array<{
          key: string;
          label: string;
          percentBps: number;
          dueOffsetDays: number;
        }>;
      };
    });
    expect(schedule).toMatchObject({
      version: 1,
      milestones: [
        { label: "Production deposit", percentBps: 5_000, dueOffsetDays: 0 },
        { label: "Final delivery", percentBps: 5_000, dueOffsetDays: 30 },
      ],
    });
    const depositKey = schedule.milestones[0]!.key;

    await page.getByRole("button", { name: "New invoice" }).click();
    const depositRow = page.locator("li").filter({ hasText: "Production deposit" });
    await expect(depositRow).toContainText("50%");
    await expect(depositRow).toContainText("due on issue");
    await expect(depositRow).toContainText("$5,000.00");
    await depositRow.getByRole("button", { name: "Create invoice" }).click();
    await page.waitForURL(new RegExp(`/app/production/projects/${projectId}/invoicing/[^/]+$`));
    const invoiceId = new URL(page.url()).pathname.split("/").at(-1)!;
    const invoiceNumber = (
      await page
        .getByRole("heading", { level: 1, name: /^ZZA-INV-\d+$/ })
        .innerText()
    ).trim();

    await expect(page.getByText("Draft", { exact: true })).toBeVisible();
    const lineItemsSection = page.locator("section").filter({
      has: page.getByRole("heading", { name: "Line items" }),
    });
    await expect(lineItemsSection.locator("tbody tr")).toHaveCount(3);
    await expect(lineItemsSection.getByText("Taxable", { exact: true })).toHaveCount(1);
    await expect(lineItemsSection).toContainText("Invoice total");
    await expect(lineItemsSection).toContainText("$5,000.00");
    await page.getByRole("button", { name: "Mark as sent" }).click();
    await expect(page.getByText("Sent", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Record payment" })).toBeVisible();

    const duplicateMilestone = await browserJson<{ error?: string }>(
      page,
      `/api/production/projects/${projectId}/invoices/from-action`,
      {
        method: "POST",
        body: { action: "schedule_milestone", milestoneKey: depositKey },
      },
    );
    expect(duplicateMilestone.status, duplicateMilestone.text).toBe(409);
    expect(
      await withTenant(tenantAContext, () =>
        prisma.clientInvoice.count({ where: { projectId } }),
      ),
    ).toBe(1);

    async function recordUiPayment(amount: string, reference: string) {
      const paymentForm = page.locator("section").filter({
        has: page.getByRole("heading", { name: "Record payment" }),
      });
      await paymentForm.getByLabel("Amount").fill(amount);
      await paymentForm.getByLabel("Bank or transaction reference").fill(reference);
      await paymentForm.getByRole("button", { name: "Record payment" }).click();
      await expect(page.getByText(`Reference: ${reference}`, { exact: true })).toBeVisible();
    }

    await recordUiPayment("2000.00", `T018-${journey.slot}-UI-1`);
    await recordUiPayment("1500.00", `T018-${journey.slot}-UI-2`);
    await expect(page.getByText("Partially paid", { exact: true })).toBeVisible();
    await expect(lineItemsSection).toContainText("-$3,500.00");
    await expect(lineItemsSection).toContainText("$1,500.00");

    const paymentsPath = `/api/production/projects/${projectId}/invoices/${invoiceId}/payments`;
    const receivedAt = "2026-08-06T18:00:00.000Z";
    const overpayment = await browserJson<{ error?: string }>(page, paymentsPath, {
      method: "POST",
      headers: { "Idempotency-Key": `T018-${journey.slot}-overpay` },
      body: {
        amountCents: 150_001,
        receivedAt,
        method: "ACH",
        reference: "overpayment must fail",
        note: null,
      },
    });
    expect(overpayment.status, overpayment.text).toBe(409);

    const missingIdempotency = await browserJson<{ error?: string }>(
      page,
      paymentsPath,
      {
        method: "POST",
        body: {
          amountCents: 150_000,
          receivedAt,
          method: "ACH",
          reference: "missing key must fail",
          note: null,
        },
      },
    );
    expect(missingIdempotency.status, missingIdempotency.text).toBe(400);

    const settlementKey = `T018-${journey.slot}-settlement-key`;
    const settlementReference = `T018-${journey.slot}-SETTLEMENT`;
    const settlementPayload = {
      amountCents: 150_000,
      receivedAt,
      method: "ACH",
      reference: settlementReference,
      note: "T018 API settlement",
    };
    const settlement = await browserJson<{
      replayed: boolean;
      payment: { id: string };
    }>(page, paymentsPath, {
      method: "POST",
      headers: { "Idempotency-Key": settlementKey },
      body: settlementPayload,
    });
    expect(settlement.status, settlement.text).toBe(201);
    expect(settlement.body?.replayed).toBe(false);
    const settlementPaymentId = settlement.body!.payment.id;

    const replay = await browserJson<{
      replayed: boolean;
      payment: { id: string };
    }>(page, paymentsPath, {
      method: "POST",
      headers: { "Idempotency-Key": settlementKey },
      body: settlementPayload,
    });
    expect(replay.status, replay.text).toBe(200);
    expect(replay.body).toMatchObject({
      replayed: true,
      payment: { id: settlementPaymentId },
    });

    const changedReplay = await browserJson<{ error?: string; code?: string }>(
      page,
      paymentsPath,
      {
        method: "POST",
        headers: { "Idempotency-Key": settlementKey },
        body: { ...settlementPayload, note: "Changed payload must conflict" },
      },
    );
    expect(changedReplay.status, changedReplay.text).toBe(409);
    expect(changedReplay.body?.code).toBe("idempotency_conflict");

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(
      page.locator("header span.inline-block").filter({ hasText: /^Paid$/ }),
    ).toBeVisible();
    await expect(lineItemsSection).toContainText("-$5,000.00");
    await expect(lineItemsSection).toContainText("$0.00");
    await expect(page.getByRole("heading", { name: "Record payment" })).toHaveCount(0);

    const settlementRow = page.locator("ol > li").filter({
      hasText: settlementReference,
    });
    await settlementRow.getByRole("button", { name: "Reverse" }).click();
    await settlementRow
      .getByLabel("Reason")
      .fill("Settlement was recorded against the wrong bank batch.");
    await settlementRow
      .getByRole("button", { name: "Record full reversal" })
      .click();
    await expect(settlementRow.getByText("Reversed", { exact: true })).toBeVisible();
    await expect(page.getByText("Partially paid", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Record payment" })).toBeVisible();
    await expect(lineItemsSection).toContainText("-$3,500.00");
    await expect(lineItemsSection).toContainText("$1,500.00");

    await gotoApp(page, `/app/production/projects/${projectId}/invoicing`);
    await expectMoneyTile(page, "Project value", "$10,000.00");
    await expectMoneyTile(page, "Billed", "$5,000.00");
    await expectMoneyTile(page, "Collected", "$3,500.00");
    await expectMoneyTile(page, "Left to bill", "$5,000.00");

    await gotoApp(page, "/app/financials/invoices");
    const financialRow = page.locator("tbody tr").filter({ hasText: invoiceNumber });
    await expect(financialRow).toHaveCount(1);
    await expect(financialRow).toContainText("$5,000.00");
    await expect(financialRow).toContainText("$1,500.00");
    await expect(financialRow).toContainText("$3,500.00 received");
    await expect(financialRow).toContainText("Partially paid");

    // Switch to tenant B and probe tenant A's exact ids through both page and
    // API surfaces. Positive control first: B's own project must still render.
    await page.context().clearCookies();
    await signIn(page, b.email, b.password);
    const ownProject = await page.goto(
      `/app/production/projects/${b.projectId}/invoicing`,
      { waitUntil: "domcontentloaded", timeout: 120_000 },
    );
    expect(ownProject!.status()).toBeLessThan(400);
    await expect(
      page.getByText(
        `Invoices for ${b.projectName}. Create one at any point and send it when you are ready.`,
        { exact: true },
      ),
    ).toBeVisible();

    const crossInvoice = await page.goto(
      `/app/production/projects/${projectId}/invoicing/${invoiceId}`,
      { waitUntil: "domcontentloaded", timeout: 120_000 },
    );
    expect(crossInvoice!.status()).toBe(404);
    await expect(page.getByText(/this record is gone/i)).toBeVisible();

    const crossPaymentGet = await browserJson(page, paymentsPath);
    expect(crossPaymentGet.status, crossPaymentGet.text).toBe(404);
    const crossPaymentPost = await browserJson(page, paymentsPath, {
      method: "POST",
      headers: { "Idempotency-Key": `T018-${journey.slot}-cross-tenant` },
      body: {
        amountCents: 1,
        receivedAt,
        method: "ACH",
        reference: "must not cross tenants",
        note: null,
      },
    });
    expect(crossPaymentPost.status, crossPaymentPost.text).toBe(404);
    const crossBudget = await browserJson(
      page,
      `/api/production/projects/${projectId}/budget`,
    );
    expect(crossBudget.status, crossBudget.text).toBe(404);
    const crossMilestone = await browserJson(
      page,
      `/api/production/projects/${projectId}/invoices/from-action`,
      {
        method: "POST",
        body: { action: "schedule_milestone", milestoneKey: depositKey },
      },
    );
    expect(crossMilestone.status, crossMilestone.text).toBe(404);

    const tenantBLeakCounts = await withTenant(
      {
        tenantId: b.tenantId,
        userId: b.userId,
        role: "OWNER",
        writable: true,
      },
      async () => ({
        projects: await prisma.project.count({ where: { id: projectId } }),
        budgets: await prisma.projectBudget.count({ where: { projectId } }),
        invoices: await prisma.clientInvoice.count({ where: { id: invoiceId } }),
        payments: await prisma.clientInvoicePayment.count({
          where: { invoiceId },
        }),
      }),
    );
    expect(tenantBLeakCounts).toEqual({
      projects: 0,
      budgets: 0,
      invoices: 0,
      payments: 0,
    });

    const finalState = await withTenant(tenantAContext, async () => {
      const [projectCount, budgets, invoices] = await Promise.all([
        prisma.project.count({ where: { briefId: journey.briefId } }),
        prisma.projectBudget.findMany({
          where: { projectId },
          include: { lineItems: true },
        }),
        prisma.clientInvoice.findMany({
          where: { projectId },
          include: {
            lineItems: true,
            payments: { orderBy: [{ receivedAt: "asc" }, { createdAt: "asc" }] },
            revenueLedgerEntries: { orderBy: { createdAt: "asc" } },
          },
        }),
      ]);
      const invoice = invoices[0];
      const payments = invoice?.payments ?? [];
      const reversedIds = new Set(
        payments
          .filter((payment) => payment.kind === "REVERSAL")
          .map((payment) => payment.reversalOfPaymentId)
          .filter((id): id is string => Boolean(id)),
      );
      const activeReceipts = payments.filter(
        (payment) => payment.kind === "RECEIPT" && !reversedIds.has(payment.id),
      );
      const receivedCents = activeReceipts.reduce(
        (sum, payment) => sum + payment.amountCents,
        0,
      );
      return {
        projectCount,
        budgetCount: budgets.length,
        budgetLineCount: budgets[0]?.lineItems.length ?? 0,
        invoiceCount: invoices.length,
        invoiceLineCount: invoice?.lineItems.length ?? 0,
        paymentRowCount: payments.length,
        activeReceiptCount: activeReceipts.length,
        receivedCents,
        balanceCents: (invoice?.totalCents ?? 0) - receivedCents,
        invoiceStatus: invoice?.status ?? null,
        paidAt: invoice?.paidAt ?? null,
        ledger: (invoice?.revenueLedgerEntries ?? []).map((row) => ({
          lifecycleStage: row.lifecycleStage,
          amountCents: row.amountCents,
          voided: row.voidedAt !== null,
        })),
      };
    });

    expect(finalState).toMatchObject({
      projectCount: 1,
      budgetCount: 1,
      budgetLineCount: 3,
      invoiceCount: 1,
      invoiceLineCount: 3,
      paymentRowCount: 4,
      activeReceiptCount: 2,
      receivedCents: 350_000,
      balanceCents: 150_000,
      invoiceStatus: "sent",
      paidAt: null,
    });
    expect(finalState.ledger).toHaveLength(3);
    expect(finalState.ledger).toEqual(
      expect.arrayContaining([
        { lifecycleStage: "expected", amountCents: 500_000, voided: true },
        { lifecycleStage: "invoiced", amountCents: 500_000, voided: false },
        { lifecycleStage: "paid", amountCents: 350_000, voided: false },
      ]),
    );

    expect([...externalHttpRequests]).toEqual([]);
    const proofDir = resolve("output/playwright/t018", journey.slot);
    mkdirSync(proofDir, { recursive: true });
    writeFileSync(
      resolve(proofDir, "runtime.json"),
      `${JSON.stringify(
        {
          capturedAt: new Date().toISOString(),
          browserProject: journey.slot,
          briefId: journey.briefId,
          projectId,
          invoiceId,
          invoiceNumber,
          acceptedScenario: journey.expected.acceptedLabel,
          totalsCents: journey.expected.totals,
          finalState,
          tenantBLeakCounts,
          externalHttpRequests: [...externalHttpRequests],
          providerCredentialsPresent: false,
        },
        null,
        2,
      )}\n`,
    );
  });
});
