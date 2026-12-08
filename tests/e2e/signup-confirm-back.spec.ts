import { expect, test } from "@playwright/test";

/**
 * Back from Stripe (or from the workspace) reloads the no-store confirm page
 * with a token that verify already spent. The client must remember the
 * successful confirm from sessionStorage instead of offering the button
 * again, which would answer 400 for a workspace that already exists.
 */

test("plan checkout: Back after leaving for Stripe shows the workspace panel, not the confirm button", async ({
  page,
}) => {
  const token = "e2e-back-token-" + Date.now();

  await page.route("**/api/auth/signup/verify", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, redirect: "/app" }),
    })
  );
  await page.route("**/api/stripe/checkout", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ url: "https://checkout.stripe.com/c/pay/cs_test_e2e" }),
    })
  );
  await page.route("https://checkout.stripe.com/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<p>stripe stand-in</p>",
    })
  );

  await page.goto(`/signup/verify/${token}?plan=SOLO&interval=monthly`);
  await page.getByRole("button", { name: "Confirm and go to checkout" }).click();
  await page.waitForURL(/checkout\.stripe\.com/);

  await page.goBack();

  await expect(page.getByText("This link has already created your workspace")).toBeVisible();
  await expect(page.getByRole("button", { name: "Go to checkout", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Go to your workspace" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Confirm and go to checkout" })
  ).toHaveCount(0);
});

test("no-plan confirm: Back after reaching the workspace shows the workspace panel, not the confirm button", async ({
  page,
}) => {
  const token = "e2e-back-token-" + Date.now();

  await page.route("**/api/auth/signup/verify", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, redirect: "/app" }),
    })
  );
  await page.route(
    (url) => url.pathname === "/app",
    (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/html",
        body: "<p>app stand-in</p>",
      })
  );

  await page.goto(`/signup/verify/${token}`);
  await page.getByRole("button", { name: "Confirm and open workspace" }).click();
  await page.waitForURL(/\/app$/);

  await page.goBack();

  await expect(page.getByText("This link has already created your workspace")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Confirm and open workspace" })
  ).toHaveCount(0);
});

test("a fresh confirm page with no prior record still offers the confirm button", async ({
  page,
}) => {
  const token = "e2e-back-token-" + Date.now();

  await page.goto(`/signup/verify/${token}?plan=SOLO&interval=monthly`);

  await expect(
    page.getByRole("button", { name: "Confirm and go to checkout" })
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Confirm and go to checkout" })
  ).toBeEnabled();
  await expect(page.getByText("Your workspace is open")).toHaveCount(0);
});
