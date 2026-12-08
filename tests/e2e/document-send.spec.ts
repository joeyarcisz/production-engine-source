/**
 * The full producer path, through the real UI:
 *   sign in -> create a document on the real form -> send it ->
 *   the signer reaches the page -> fills the template's own fields -> signs ->
 *   the record reads COMPLETED with the signer's actual answers.
 *
 * Every step here was broken before this spec existed:
 *   - create 400'd on the form's own payload (crewMemberId: null),
 *   - nothing moved a document out of DRAFT so the signer link 404'd,
 *   - the signer page collected no template fields, so a signed NDA read
 *     "Receiving party: Not provided".
 *
 * Capability-gated like the rest of tests/e2e: it needs a seeded tenant login
 * and a real database, so it SKIPS (never silently passes) in an environment
 * without E2E_TENANT_A_EMAIL / E2E_TENANT_A_PASSWORD. It is not a CI gate
 * today; tests/platform/module6-document-send.test.ts is.
 *
 * Native auth, not Clerk. This spec used to carry its own signInNative()
 * because the shared helper still drove the removed Clerk identifier-first
 * form. That has been fixed (#157), so it now uses the shared signIn(), which
 * additionally REPLAYS a session primed once per run by
 * tests/e2e/auth.setup.ts rather than logging in again: /api/auth/login
 * throttles, and a throttled login is served the sign-in page instead of an
 * error, which reads as "the tenant has no data".
 */
import { expect, test } from "@playwright/test";
import { gotoApp, requireEnv, signIn, skipUnless } from "./helpers/env";

const PREFIX = "zze2e";

/**
 * Dev-mode route compilation is slow enough to blow the default 30s navigation
 * budget on the heavier app routes; domcontentloaded is enough for every
 * assertion here since each one waits on its own element.
 */
const NAV = { timeout: 120_000, waitUntil: "domcontentloaded" as const };

test("a producer creates, sends, and a signer signs a real document", async ({
  page,
  context,
}) => {
  skipUnless("tenantA", "testDb");
  // Dev-mode route compilation on a cold server can exceed the default budget;
  // this spec walks five distinct routes.
  test.setTimeout(180_000);

  await signIn(page, requireEnv("E2E_TENANT_A_EMAIL"), requireEnv("E2E_TENANT_A_PASSWORD"));

  // --- create, on the real form -------------------------------------------
  await gotoApp(page, "/app/documents/new");
  await page.getByText("Non-Disclosure Agreement", { exact: false }).first().click();

  const recipient = `${PREFIX} Signer`;
  await page.getByLabel(/recipient name/i).fill(recipient);
  await page.getByLabel(/recipient email/i).fill(`${PREFIX}@example.invalid`);

  await page.getByRole("button", { name: /create document/i }).click();

  // The create must succeed. Before the schema fix this rendered
  // "Invalid input: expected string, received null" and went no further.
  await expect(page.locator("#doc-create-error")).toHaveCount(0);
  await expect(page.getByText(/expected string, received null/i)).toHaveCount(0);

  // --- send ----------------------------------------------------------------
  const share = page.getByRole("button", { name: /mark sent/i }).first();
  await expect(share).toBeVisible({ timeout: 15_000 });
  await share.click();
  await page.getByRole("button", { name: /^(confirm|ok|yes)$/i }).click();

  // Honest copy: the producer is told the link is live and NO email went out.
  await expect(page.getByText(/no email went out/i)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/email accepted for/i)).toHaveCount(0);

  const link = await page.getByRole("link", { name: /view|open/i }).first().getAttribute("href");
  expect(link, "the producer must be given a public link").toBeTruthy();

  // --- the signer, in a clean anonymous context ----------------------------
  const signerPage = await context.browser()!.newContext().then((c) => c.newPage());
  const response = await signerPage.goto(new URL(link!, page.url()).toString(), NAV);
  expect(response!.status(), "the signer link must not 404").toBe(200);

  // The template's own declared fields must be present as INPUTS, not as a
  // read-only "Not provided" grid.
  for (const label of [/effective date/i, /receiving party/i, /confidential information/i]) {
    await expect(signerPage.getByText(label).first()).toBeVisible();
  }
  await expect(signerPage.locator('input[type="date"]')).toHaveCount(1);
  await expect(signerPage.locator("textarea")).toHaveCount(1);
  await expect(signerPage.getByText(/not provided/i)).toHaveCount(0);

  // Signing empty must be refused, per field.
  //
  // The refusal is client-side React state (PublicDocumentForm holds `errors`),
  // so a click landing before hydration does nothing and this reads as "the
  // product does not validate". Wait for the page to go quiet first.
  //
  // Exactly ONE submit, deliberately. POST /api/doc/[token]/sign is guarded by
  // RATE_LIMITS.signature, 10 per 15 minutes per IP (lib/rate-limit.ts). A
  // retry loop here silently burns that budget and the signing step then fails
  // with "element(s) not found" while the page quietly shows "Too many
  // requests"; two runs of this spec plus a few retries is enough to exhaust
  // it. Same trap as the login throttle, different endpoint.
  await signerPage.waitForLoadState("networkidle").catch(() => {});
  await signerPage.getByRole("button", { name: /agree and sign/i }).click();
  await expect(
    signerPage.getByText(/is required/i).first(),
    "signing with empty fields must be refused"
  ).toBeVisible({ timeout: 20_000 });

  // Fill the signer's own fields, then sign.
  await signerPage.locator('input[type="date"]').first().fill("2026-08-15");
  const texts = signerPage.locator('input[type="text"]');
  await texts.nth(0).fill("Northfork Post House");
  await signerPage.locator("textarea").first().fill("Unreleased campaign footage.");
  await signerPage.getByLabel(/full legal name/i).fill(recipient);
  await signerPage.locator('input[type="checkbox"]').first().check();
  await signerPage.getByRole("button", { name: /agree and sign/i }).click();

  // --- the completed record carries the signer's real answers --------------
  await expect(signerPage.getByText(/electronically signed by/i)).toBeVisible({
    timeout: 20_000,
  });
  await expect(signerPage.getByText("Northfork Post House")).toBeVisible();
  await expect(signerPage.getByText(/not provided/i)).toHaveCount(0);
});
