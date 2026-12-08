/**
 * Client decision link, the buyer decision surface (05-VERIFICATION-MATRIX
 * section 4.7, phase 7): accept/revise interaction + comment + submit; accept
 * creates a response + handoff; revise keeps the estimate alive; expired /
 * revoked / invalid tokens fail SAFE (a designed repair state, never a raw
 * 500 or blank page); a token is scoped to exactly one tenant.
 *
 * What runs today (no DB, no auth): malformed tokens are rejected by the
 * isPublicToken shape check (lib/tokens.ts, /^[0-9a-f]{64}$/) before any
 * query, so the designed empty state renders with zero infrastructure.
 * Everything touching real token rows is capability-gated.
 */
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import {
  consumableApprovalToken,
  requireEnv,
  seedFixture,
  signIn,
  skipUnless,
} from "./helpers/env";

const BAD_TOKEN = "definitely-not-a-real-token";
/** Well-formed 64-hex, guaranteed absent from any seeded DB. */
const UNKNOWN_TOKEN = "ab".repeat(32);

const optionsUrl = (token: string) => `/estimate/options/${token}`;
const approveUrl = (token: string) => `/estimate/options/${token}/approve`;

function mutationToken(kind: "revisable" | "commentable", workerIndex: number) {
  const pools = seedFixture().a.approvalTokens as unknown as Record<
    "revisable" | "commentable",
    string[]
  >;
  const pool = pools[kind] ?? [];
  const token = pool[workerIndex % pool.length];
  if (!token) {
    throw new Error(`No ${kind} canonical viewToken for worker ${workerIndex}.`);
  }
  return token;
}

async function isolateResponseRateBucket(
  page: Page,
  testInfo: TestInfo,
  mutationLane: number,
) {
  // Desktop and mobile projects share one local database. Give each mutating
  // test its own loopback identity so parallel E2E work does not exhaust the
  // real five-request portal limit. Vercel rewrites these headers in
  // production; this only isolates the local browser fixtures.
  const projectOctet = testInfo.project.name === "mobile-chromium" ? 2 : 1;
  const ip = `127.0.${projectOctet}.${mutationLane}`;
  await page.setExtraHTTPHeaders({
    "x-real-ip": ip,
    "x-forwarded-for": ip,
  });
}

test.describe("invalid token fails SAFE (runs unauthenticated today)", () => {
  test("malformed token renders the designed repair state, not a 500 or blank page", async ({
    page,
  }) => {
    const response = await page.goto(optionsUrl(BAD_TOKEN));
    expect(response, "the route must respond").toBeTruthy();
    expect(response!.status(), "never a raw 500").toBeLessThan(500);

    // The designed repair state: branded frame, plain-language notice, and a
    // human next step. Grounded in the EmptyState of
    // app/estimate/options/[token]/page.tsx.
    await expect(page.getByRole("heading", { name: "Estimate Options" })).toBeVisible();
    await expect(page.getByText("This estimate link is unavailable.")).toBeVisible();
    const contact = page.getByRole("link", { name: "Contact production team" });
    await expect(contact).toBeVisible();
    expect(await contact.getAttribute("href")).toMatch(/^mailto:/);

    // Not a raw framework error surface and not blank.
    const bodyText = await page.locator("body").innerText();
    expect(bodyText.trim().length, "page must not be blank").toBeGreaterThan(0);
    expect(bodyText).not.toMatch(/Application error|Internal Server Error/i);
    expect(bodyText).not.toContain("This page could not be found");
  });

  test("approve endpoint with a malformed token redirects to a designed error, never 5xx", async ({
    page,
  }) => {
    const response = await page.request.post(approveUrl(BAD_TOKEN), {
      form: { scenarioKey: "base", clientNote: "e2e safe-failure probe" },
    });
    expect(response.status(), "approve on garbage token must not 5xx").toBeLessThan(500);
    // The route 303s back to the options page with a designed error code
    // (app/estimate/options/[token]/approve/route.ts -> error=invalid-link).
    expect(response.url()).toContain("error=invalid-link");

    // And the page the client lands on is the designed repair state.
    await page.goto(`${optionsUrl(BAD_TOKEN)}?error=invalid-link`);
    await expect(page.getByText("This estimate link is unavailable.")).toBeVisible();
  });

  test("approve endpoint without a chosen option fails safe with designed copy", async ({
    page,
  }) => {
    const response = await page.request.post(approveUrl(BAD_TOKEN), {
      form: { clientNote: "no scenario chosen" },
    });
    expect(response.status()).toBeLessThan(500);
    expect(response.url()).toContain("error=missing-option");
  });

  test("well-formed unknown token renders the same designed repair state", async ({ page }) => {
    // A 64-hex token passes the shape check and reaches the DB lookup, so
    // this leg needs a live database to execute instead of throwing.
    skipUnless("testDb");

    const response = await page.goto(optionsUrl(UNKNOWN_TOKEN));
    expect(response!.status()).toBeLessThan(500);
    await expect(page.getByText("This estimate link is unavailable.")).toBeVisible();
  });
});

test.describe("decision interaction (capability-gated: seeded tokens + DB)", () => {
  test("accept: choose a path, comment, submit -> response recorded + handoff opened", async ({
    page,
  }, testInfo) => {
    skipUnless("testDb", "approvalPending", "seedFixture");
    await isolateResponseRateBucket(page, testInfo, 1);
    // This is the one test that CONSUMES its token, so it takes a one-shot
    // token of its own rather than the shared read-only pending one. Two
    // browser projects run in parallel against one database.
    const token = consumableApprovalToken(testInfo.workerIndex);

    await page.goto(optionsUrl(token));
    await expect(page.getByRole("heading", { name: "Estimate Options" })).toBeVisible();

    const scenarioCards = page.locator("article");
    expect(await scenarioCards.count()).toBeGreaterThanOrEqual(1);

    // Comment + submit on the chosen path.
    const chosen = scenarioCards.first();
    await chosen.locator('textarea[name="clientNote"]').fill("Looks right. Approved via e2e.");
    await chosen.getByRole("button", { name: /^Approve / }).click();

    // The accept creates a response (approved state, locked option) and the
    // handoff (project + budget seeded from the approved line items).
    await expect(page).toHaveURL(/approved=1/);
    await expect(page.getByText(/Approved\. The selected option is locked/)).toBeVisible();

    // The decision survives a reload: the token is consumed, not replayable.
    // The approved surface carries BOTH confirmations, the locked-option
    // notice and the handoff notice. The original single loose regex matched
    // both and died on strict mode the first time this test ever ran; assert
    // each one, which is what the surface actually promises.
    await page.reload();
    await expect(page.getByText(/Approved\. The selected option is locked/)).toBeVisible();
    await expect(page.getByText(/Approved path\. Project and budget have been created/)).toBeVisible();
  });

  test("revise: the request persists in Production Engine and survives reload", async ({
    page,
  }, testInfo) => {
    skipUnless("testDb", "seedFixture");
    await isolateResponseRateBucket(page, testInfo, 2);
    const token = mutationToken("revisable", testInfo.workerIndex);

    await page.goto(optionsUrl(token));
    await expect(page.getByRole("heading", { name: "Need a revision?" })).toBeVisible();
    const revisionPanel = page.locator("section").filter({
      has: page.getByRole("heading", { name: "Need a revision?" }),
    });
    await revisionPanel
      .locator('textarea[name="clientNote"]')
      .fill("Please separate the launch cut from the social deliverables.");
    await revisionPanel.getByRole("button", { name: "Request revision" }).click();
    await expect(page).toHaveURL(/revision=1/);
    await expect(page.getByText(/Revision request recorded/)).toBeVisible();

    // Query markers do not create state. Return on the clean URL and prove the
    // persisted snapshot/status still renders while approval remains open.
    await page.goto(optionsUrl(token));
    await expect(page.getByText(/Revision request recorded/)).toBeVisible();
    await expect(page.locator("article").first()).toBeVisible();
    await expect(page.locator("article").first().getByRole("button", { name: /^Approve / })).toBeVisible();
  });

  test("comment: a note persists without approving or requesting revision", async ({
    page,
  }, testInfo) => {
    skipUnless("testDb", "seedFixture");
    await isolateResponseRateBucket(page, testInfo, 3);
    const token = mutationToken("commentable", testInfo.workerIndex);

    await page.goto(optionsUrl(token));
    const commentPanel = page.locator("section").filter({
      has: page.getByRole("heading", { name: "Add a comment" }),
    });
    await commentPanel
      .locator('textarea[name="clientNote"]')
      .fill("Can you confirm the client review window?");
    await commentPanel.getByRole("button", { name: "Send comment" }).click();
    await expect(page).toHaveURL(/comment=1/);
    await expect(page.getByText(/Comment recorded for option/)).toBeVisible();

    await page.goto(optionsUrl(token));
    await expect(page.getByText(/Comment recorded for option/)).toBeVisible();
    await expect(page.locator("article").first().getByRole("button", { name: /^Approve / })).toBeVisible();
  });

  test("expired token fails safe with the designed expired state", async ({ page }) => {
    skipUnless("testDb", "approvalExpired");
    const token = requireEnv("E2E_APPROVAL_TOKEN_EXPIRED");

    const response = await page.goto(optionsUrl(token));
    expect(response!.status()).toBeLessThan(500);
    await expect(page.getByText(/This approval link has expired/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Contact production team" })).toBeVisible();
  });

  test("revoked/closed token fails safe with the designed closed state", async ({ page }) => {
    skipUnless("testDb", "approvalRevoked");
    const token = requireEnv("E2E_APPROVAL_TOKEN_REVOKED");

    const response = await page.goto(optionsUrl(token));
    expect(response!.status()).toBeLessThan(500);
    await expect(
      page.getByText(/This approval link is no longer open for a client decision/)
    ).toBeVisible();
  });

  test("token is scoped to one tenant: a tenant-B session gains nothing on tenant-A's link", async ({
    page,
  }) => {
    skipUnless("testDb", "approvalPending", "tenantB", "tenantBName");
    const token = requireEnv("E2E_APPROVAL_TOKEN_PENDING");

    // Anonymous render first: capture the public surface.
    await page.goto(optionsUrl(token));
    await expect(page.getByRole("heading", { name: "Estimate Options" })).toBeVisible();
    // textContent, not innerText: the heading is CSS-uppercased, so innerText
    // yields "ESTIMATE OPTIONS" while toHaveText below compares textContent
    // ("Estimate Options"). Capturing one and asserting the other is why this
    // failed the first time it ran.
    const anonymousHeading = await page
      .getByRole("heading", { name: "Estimate Options" })
      .textContent();

    // Signed in as tenant B, the same public token URL renders the same
    // buyer surface: no tenant-B chrome, no B workspace links, no extra
    // affordances. The token binds to tenant A's estimate only.
    await signIn(page, requireEnv("E2E_TENANT_B_EMAIL"), requireEnv("E2E_TENANT_B_PASSWORD"));
    await page.goto(optionsUrl(token));
    await expect(page.getByRole("heading", { name: "Estimate Options" })).toHaveText(
      anonymousHeading!
    );
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toContain(requireEnv("E2E_TENANT_B_NAME"));
    expect(await page.locator('a[href^="/app"]').count(), "no workspace nav on the buyer surface").toBe(0);
  });
});
