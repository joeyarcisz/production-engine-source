import { test, expect } from "@playwright/test";

test("the marketplace offers three fillable templates and each page fits the viewport", async ({ page }) => {
  await page.goto("/marketplace");
  const shelf = page.locator("#downloads");
  await expect(shelf.getByRole("heading", { name: "Downloads" })).toBeVisible();
  for (const [name, slug] of [["Call sheet", "call-sheet"], ["Budget top sheet", "budget-top-sheet"], ["Shot list", "shot-list"]]) {
    await expect(shelf.getByRole("link", { name: new RegExp(name) })).toHaveAttribute("href", `/marketplace/downloads/${slug}`);
    await page.goto(`/marketplace/downloads/${slug}`);
    await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
    await expect(page.getByText("This does not subscribe you to marketing emails.", { exact: false })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.goto("/marketplace");
  }
});

test("the form recovers from capture failure and focuses its ready download link (mocked API)", async ({ page }) => {
  await page.goto("/marketplace/downloads/call-sheet");
  let attempts = 0;
  await page.route("**/api/marketing/downloads", async (route) => {
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON()).toEqual({ email: "producer@example.com", slug: "call-sheet" });
    attempts++;
    await route.fulfill({
      status: attempts === 1 ? 503 : 200,
      contentType: "application/json",
      body: JSON.stringify(attempts === 1
        ? { error: "We could not prepare your download. Please try again." }
        : { downloadUrl: "/api/marketing/downloads/call-sheet?grant=mock-browser-check", expiresIn: 900 }),
    });
  });
  await page.getByRole("textbox", { name: "Email address" }).fill("producer@example.com");
  await page.getByRole("button", { name: "Get the PDF", exact: true }).click();
  await expect(page.locator("form").getByRole("alert")).toContainText("Please try again");
  await expect(page.getByRole("link", { name: "Download Call sheet PDF" })).toHaveCount(0);
  await page.getByRole("button", { name: "Get the PDF", exact: true }).click();
  const download = page.getByRole("link", { name: "Download Call sheet PDF" });
  await expect(download).toHaveAttribute("href", "/api/marketing/downloads/call-sheet?grant=mock-browser-check");
  await expect(download).toBeFocused();
  await expect(page.locator("form").getByRole("alert")).toHaveCount(0);
  await expect(page.getByText("Your PDF is ready.")).toBeVisible();
});
