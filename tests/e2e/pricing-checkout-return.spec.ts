import { expect, test } from "@playwright/test";

// Coming back to /pricing from Stripe Checkout without paying, by either door:
// Stripe's own cancel link (cancel_url in lib/billing/checkout.ts), or the
// browser's Back button.

test("a canceled checkout says nothing was charged and links back to the workspace", async ({
  page,
}) => {
  await page.goto("/pricing?billing=canceled");

  const notice = page.getByRole("status").filter({ hasText: "Checkout closed before payment" });
  await expect(notice).toBeVisible();
  await expect(notice).toContainText("Nothing was charged");
  await expect(notice.getByRole("link", { name: /Back to your workspace/ })).toHaveAttribute(
    "href",
    "/app",
  );
  await expect(notice.getByRole("link", { name: "Compare plans" })).toHaveAttribute(
    "href",
    "#plans-title",
  );
});

test("plain /pricing shows no checkout notice", async ({ page }) => {
  await page.goto("/pricing");
  await expect(page.getByRole("heading", { name: /Standard plans|Pricing/ }).first()).toBeVisible();
  await expect(page.getByText("Checkout closed before payment")).toHaveCount(0);
});

test("a plan button restored from the back-forward cache is ready again", async ({ page }) => {
  // Safari restores /pricing from its back-forward cache when the customer
  // presses Back on Stripe Checkout, and fires pageshow with persisted set.
  // Playwright's browsers reload instead, so the restore is replayed here:
  // hold the checkout request so the button stays mid-flight, then send the
  // event Safari sends.
  await page.route("**/api/stripe/checkout", () => {});
  await page.goto("/pricing");

  const button = page.getByRole("button", { name: /^Choose / }).first();
  const label = (await button.innerText()).trim();
  await button.click();
  const leaving = page.getByRole("button", { name: "Opening checkout" });
  await expect(leaving).toBeDisabled();

  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });

  await expect(leaving).toHaveCount(0);
  await expect(page.getByRole("button", { name: label }).first()).toBeEnabled();
});
