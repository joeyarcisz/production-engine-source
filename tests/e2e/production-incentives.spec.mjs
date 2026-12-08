import { expect, test } from "@playwright/test";

// Self-contained: no lib/ imports (Playwright loads them as CommonJS).

const HUB = "/production-resources/film-incentives";
const ORIGIN = "https://production-engine.com";
const NEW_YORK = `${HUB}/new-york`;
const GEORGIA = `${HUB}/georgia`;
const CALIFORNIA = `${HUB}/california`;
const OHIO = `${HUB}/ohio`;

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

test("film incentives hub compares states, links each page and carries structured data", async ({ page }) => {
  const response = await page.goto(HUB);
  expect(response?.status()).toBe(200);
  await expect(
    page.getByRole("heading", { level: 1, name: "State film incentives for commercials" }),
  ).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${ORIGIN}${HUB}`);
  const types = await readGraph(page);
  for (const type of ["CollectionPage", "BreadcrumbList", "FAQPage"]) {
    expect(types).toContain(type);
  }
  for (const path of [NEW_YORK, GEORGIA, CALIFORNIA, OHIO]) {
    await expect(page.locator(`a[href="${path}"]`).first()).toBeVisible();
  }
  const table = page.locator("table").first();
  await expect(table).toContainText("New York");
  await expect(table).toContainText("Refundable tax credit");
  expect(await page.locator("#sources li").count()).toBeGreaterThanOrEqual(2);
  await expect(page.locator("#sources li").first()).toContainText("Last checked");
  await expect(page.locator("body")).toContainText("Not tax advice");
});

test("New York page shows the commercial credit, the state's wording and its sources", async ({ page }) => {
  const response = await page.goto(NEW_YORK);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("New York film incentive for commercials");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${ORIGIN}${NEW_YORK}`);
  const body = await page.locator("body").innerText();
  expect(body).toContain("$500,000");
  expect(body).toContain("$100,000");
  expect(body).toContain("$7 million");
  expect(body).toContain("In the state's words");
  expect(body).toContain("Not tax advice");
  const types = await readGraph(page);
  for (const type of ["WebPage", "BreadcrumbList", "FAQPage"]) {
    expect(types).toContain(type);
  }
  await expect(page.locator('a[href="/estimator"]').first()).toBeVisible();
  await expect(page.locator('#sources a[href^="https://esd.ny.gov/"]').first()).toBeVisible();
  await expect(page.locator("#sources li").first()).toContainText("Last checked");
});

test("Georgia page gives commercials the base credit and not the GEP uplift", async ({ page }) => {
  const response = await page.goto(GEORGIA);
  expect(response?.status()).toBe(200);
  const body = await page.locator("body").innerText();
  expect(body).toContain("Yes, with conditions.");
  expect(body).toContain("GEP uplift (not for commercials)");
});

test("California page says commercials do not qualify and where they do", async ({ page }) => {
  const response = await page.goto(CALIFORNIA);
  expect(response?.status()).toBe(200);
  const own = (await page.locator("article header, article section:not(#more-film-incentives)").allInnerTexts()).join(
    "\n",
  );
  expect(own).toContain("Commercial advertising");
  expect(own).toContain("Where commercials do qualify");
  await expect(page.locator(`#more-film-incentives a[href="${HUB}"]`)).toBeVisible();
});

test("Ohio page shows a minimum the spend has to go over", async ({ page }) => {
  const response = await page.goto(OHIO);
  expect(response?.status()).toBe(200);
  const body = await page.locator("body").innerText();
  expect(body).toContain("More than $300,000");
  expect(body).toContain("is greater than three hundred thousand dollars");
});

test("unknown state slug is a 404", async ({ page }) => {
  const missing = await page.goto(`${HUB}/not-a-state`);
  expect(missing?.status()).toBe(404);
});

test("hub and state pages have no sideways scroll", async ({ page }) => {
  for (const path of [HUB, NEW_YORK]) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, path).toBeLessThanOrEqual(1);
  }
});
