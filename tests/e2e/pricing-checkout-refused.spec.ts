import { expect, test } from "@playwright/test";

// Pins the three checkout refusals a plan button can see on /pricing: an
// owner whose workspace already pays (409), a member who is not the owner
// (403), and any other refusal, each stubbed so nothing reaches Stripe.

test("an owner whose workspace already pays is sent to Plan & Billing", async ({ page }) => {
  await page.route("**/api/stripe/checkout", (route) =>
    route.fulfill({
      status: 409,
      contentType: "application/json",
      body: JSON.stringify({
        error: "This workspace already has a subscription. To change it, use Manage billing in Plan & Billing.",
      }),
    }),
  );
  await page.goto("/pricing");

  const button = page.getByRole("button", { name: /^Choose / }).first();
  // The markup ships before hydration, so click inside the poll.
  await expect(async () => {
    await button.click();
    await expect(
      page.getByRole("alert").filter({ hasText: "already has a subscription" }),
    ).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });

  const alert = page.getByRole("alert").filter({ hasText: "already has a subscription" });
  await expect(alert).toContainText("use Manage billing in Plan & Billing");
  await expect(alert.getByRole("link", { name: "Open Plan & Billing" })).toHaveAttribute(
    "href",
    "/app/settings",
  );
  await expect(button).toBeEnabled();
});

test("a member who is not the owner is told who chooses the plan", async ({ page }) => {
  await page.route("**/api/stripe/checkout", (route) =>
    route.fulfill({
      status: 403,
      contentType: "application/json",
      body: JSON.stringify({
        error: "This action requires the OWNER role (or higher) in this workspace.",
      }),
    }),
  );
  await page.goto("/pricing");

  const button = page.getByRole("button", { name: /^Choose / }).first();
  await expect(async () => {
    await button.click();
    await expect(
      page.getByRole("alert").filter({ hasText: "Only the workspace owner can choose the plan." }),
    ).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });

  const alert = page.getByRole("alert").filter({ hasText: "Only the workspace owner can choose the plan." });
  await expect(alert).not.toContainText("OWNER role");
  await expect(alert.getByRole("link", { name: "Go to your workspace" })).toHaveAttribute(
    "href",
    "/app",
  );
});

test("any other refusal shows its message without a link", async ({ page }) => {
  await page.route("**/api/stripe/checkout", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "Billing is not configured." }),
    }),
  );
  await page.goto("/pricing");

  const button = page.getByRole("button", { name: /^Choose / }).first();
  await expect(async () => {
    await button.click();
    await expect(
      page.getByRole("alert").filter({ hasText: "Billing is not configured." }),
    ).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });

  const alert = page.getByRole("alert").filter({ hasText: "Billing is not configured." });
  await expect(alert.getByRole("link")).toHaveCount(0);
});
