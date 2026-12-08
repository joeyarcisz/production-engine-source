import { expect, test } from "@playwright/test";
import { requireEnv, signIn, skipUnless } from "./helpers/env";

/**
 * Back from Stripe Checkout reloads the no-store sign-in page, which asked a
 * signed-in customer to sign in again. A signed-in customer who backs out of
 * Checkout is now offered checkout again, not the email/password form.
 */

test("a signed-in owner who backs out of Checkout is offered checkout again", async ({ page }) => {
  skipUnless("tenantA");
  await signIn(page, requireEnv("E2E_TENANT_A_EMAIL"), requireEnv("E2E_TENANT_A_PASSWORD"));

  await page.route("**/api/stripe/checkout", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ url: "https://checkout.stripe.com/c/pay/cs_test_e2e" }),
    }),
  );
  await page.route("https://checkout.stripe.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<p>stripe stand-in</p>" }),
  );

  await page.goto("/sign-in?plan=SOLO&interval=monthly");

  await expect(page.getByText("You are signed in")).toBeVisible();
  await expect(page.getByRole("button", { name: "Go to checkout", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in and go to checkout" })).toHaveCount(0);

  // The markup ships before hydration, so an early click lands on a dead
  // button; retry the click until the navigation actually happens.
  await expect(async () => {
    await page.getByRole("button", { name: "Go to checkout", exact: true }).click();
    await page.waitForURL(/checkout\.stripe\.com/, { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });

  await page.goBack();
  await expect(page.getByRole("button", { name: "Go to checkout", exact: true })).toBeVisible();

  await expect(async () => {
    await page.getByRole("button", { name: "Sign in with a different account" }).click();
    await page.locator('input[name="email"]').waitFor({ state: "visible", timeout: 3_000 });
  }).toPass({ timeout: 30_000 });

  await expect(page.locator('input[name="email"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in and go to checkout" })).toBeVisible();
});

test("signed out, a plan still shows the sign-in form", async ({ page }) => {
  await page.goto("/sign-in?plan=SOLO&interval=yearly");

  await expect(page.getByRole("button", { name: "Sign in and go to checkout" })).toBeVisible();
  await expect(page.getByText("You are signed in")).toHaveCount(0);
});

test("signed in without a plan, sign-in is the page it was", async ({ page }) => {
  skipUnless("tenantA");
  await signIn(page, requireEnv("E2E_TENANT_A_EMAIL"), requireEnv("E2E_TENANT_A_PASSWORD"));

  await page.goto("/sign-in");

  await expect(page.locator('input[name="email"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  await expect(page.getByText("You are signed in")).toHaveCount(0);
});
