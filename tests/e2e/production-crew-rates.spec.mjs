import { expect, test } from "@playwright/test";

// Self-contained: no lib/ imports (Playwright loads them as CommonJS).

const HUB = "/production-resources/crew-rates";
const ORIGIN = "https://production-engine.com";
const GAFFER = `${HUB}/gaffer-day-rate`;
const DP = `${HUB}/director-of-photography-day-rate`;
const DESIGNER = `${HUB}/production-designer-day-rate`;

async function readGraph(page) {
  const scripts = await page
    .locator('script[type="application/ld+json"]')
    .evaluateAll((nodes) => nodes.map((node) => node.textContent || ""));
  const types = [];
  for (const raw of scripts) {
    const parsed = JSON.parse(raw);
    const nodes = Array.isArray(parsed["@graph"]) ? parsed["@graph"] : [parsed];
    for (const node of nodes) {
      const type = node["@type"];
      types.push(...(Array.isArray(type) ? type : [type]));
    }
  }
  return types;
}

test("crew rates hub links positions, cites sources and carries structured data", async ({ page }) => {
  const response = await page.goto(HUB);
  expect(response?.status()).toBe(200);
  await expect(
    page.getByRole("heading", { level: 1, name: "Crew day rates for commercials" }),
  ).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${ORIGIN}${HUB}`);
  const types = await readGraph(page);
  for (const type of ["CollectionPage", "BreadcrumbList", "FAQPage"]) {
    expect(types).toContain(type);
  }
  for (const path of [GAFFER, DESIGNER]) {
    await expect(page.locator(`a[href="${path}"]`).first()).toBeVisible();
  }
  expect(await page.locator("#sources li").count()).toBeGreaterThanOrEqual(2);
  await expect(page.locator("#sources li").first()).toContainText("Last checked");
});

test("gaffer page shows scale, structured data, sources and the estimator handoff", async ({ page }) => {
  const response = await page.goto(GAFFER);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Gaffer day rate");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${ORIGIN}${GAFFER}`);
  const body = await page.locator("body").innerText();
  expect(body).toContain("$68.43");
  expect(body).toContain("$752.74");
  const types = await readGraph(page);
  for (const type of ["WebPage", "BreadcrumbList", "FAQPage"]) {
    expect(types).toContain(type);
  }
  await expect(page.locator('a[href="/estimator"]').first()).toBeVisible();
  await expect(page.locator("#sources li").first()).toContainText("Last checked");
});

test("director of photography page says the scale is the same in and out of Los Angeles County", async ({ page }) => {
  const response = await page.goto(DP);
  expect(response?.status()).toBe(200);
  const body = await page.locator("body").innerText();
  expect(body).toContain("same director of photography scale within and outside Los Angeles County");
});

test("production designer page shows the daily rate and no 10-hour day", async ({ page }) => {
  const response = await page.goto(DESIGNER);
  expect(response?.status()).toBe(200);
  const body = await page.locator("body").innerText();
  expect(body).toContain("$1,361.53");
  // The related links quote other positions' 10-hour days, so check only this page's own text.
  const own = (
    await page.locator("article header, article section:not(#more-crew-rates)").allInnerTexts()
  ).join("\n");
  expect(own).toContain("$1,361.53");
  expect(own).not.toContain("10-hour day");
});

test("unknown crew rate slug is a 404", async ({ page }) => {
  const missing = await page.goto(`${HUB}/not-a-position`);
  expect(missing?.status()).toBe(404);
});

test("gaffer page has no sideways scroll", async ({ page }) => {
  await page.goto(GAFFER);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
