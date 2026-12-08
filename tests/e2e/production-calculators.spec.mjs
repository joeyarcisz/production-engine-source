import { expect, test } from "@playwright/test";

// Self-contained: no lib/ imports (Playwright loads them as CommonJS).

const HUB = "/production-resources/calculators";
const ORIGIN = "https://production-engine.com";
const OVERTIME = `${HUB}/film-crew-overtime-calculator`;
const MEAL = `${HUB}/meal-penalty-calculator`;
const CREW = `${HUB}/crew-cost-calculator`;
const NO_DAILY_OVERTIME =
  "No daily overtime under this rule. Federal law counts overtime by the week, after 40 hours, which this calculator doesn't add up.";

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

const total = (page) => page.getByTestId("calculator-total");

test("calculators hub links every calculator", async ({ page }) => {
  const response = await page.goto(HUB);
  expect(response?.status()).toBe(200);
  await expect(
    page.getByRole("heading", { level: 1, name: "Free crew calculators" }),
  ).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${ORIGIN}${HUB}`);
  expect(await readGraph(page)).toContain("CollectionPage");
  for (const path of [OVERTIME, MEAL, CREW]) {
    await expect(page.locator(`a[href="${path}"]`).first()).toBeVisible();
  }
});

test("each calculator page has metadata, sources and the estimator handoff", async ({ page }) => {
  for (const path of [OVERTIME, MEAL, CREW]) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle(/\| Production Engine$/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${ORIGIN}${path}`);
    const types = await readGraph(page);
    for (const type of ["WebPage", "BreadcrumbList", "FAQPage"]) {
      expect(types).toContain(type);
    }
    await expect(page.locator("#sources li").first()).toContainText("Last checked");
    await expect(page.locator('a[href="/estimator"]').first()).toBeVisible();
    // Nothing is computed until the reader enters numbers.
    await expect(total(page)).toHaveCount(0);
  }
});

test("unknown calculator slug is a 404", async ({ page }) => {
  const missing = await page.goto(`${HUB}/not-a-calculator`);
  expect(missing?.status()).toBe(404);
});

test("overtime: the worked example pays $960 under California daily overtime", async ({ page }) => {
  await page.goto(OVERTIME);
  await page.getByRole("button", { name: "Try the worked example" }).click();
  await expect(total(page)).toHaveText("$960.00");
  await expect(page.getByText("The day rate works out to $60.00 an hour")).toBeVisible();
});

test("overtime: no daily overtime pays every hour at straight time and says why", async ({ page }) => {
  await page.goto(OVERTIME);
  await page.locator("#ot-rate").fill("660");
  await page.locator("#ot-hours-covered").fill("10");
  await page.locator("#ot-hours-worked").fill("13");
  await page.locator("#ot-rule").selectOption("none");
  await expect(total(page)).toHaveText("$858.00");
  await expect(page.getByText(NO_DAILY_OVERTIME).first()).toBeVisible();
});

test("overtime: a bad entry marks the field instead of showing a total", async ({ page }) => {
  await page.goto(OVERTIME);
  await page.locator("#ot-rate").fill("660");
  await page.locator("#ot-hours-covered").fill("10");
  await page.locator("#ot-hours-worked").fill("30");
  await expect(page.locator("#ot-hours-worked")).toHaveAttribute("aria-invalid", "true");
  await expect(total(page)).toHaveCount(0);
});

test("meal: the worked example owes $150 for three people", async ({ page }) => {
  await page.goto(MEAL);
  await page.getByRole("button", { name: "Try the worked example" }).click();
  await expect(total(page)).toHaveText("$150.00");
  await expect(page.getByText("$50.00 a person.")).toBeVisible();
});

test("meal: California pays one premium per workday", async ({ page }) => {
  await page.goto(MEAL);
  await page.getByRole("button", { name: "Try the worked example" }).click();
  await page.getByLabel("Penalty rule").selectOption("california");
  await page.getByLabel("Regular hourly rate, one person").fill("40");
  await expect(total(page)).toHaveText("$40.00");
});

test("crew: the worked example totals $4,080 with a 20% fringe", async ({ page }) => {
  await page.goto(CREW);
  await page.getByRole("button", { name: "Try the worked example" }).click();
  await expect(total(page)).toHaveText("$4,080.00");
});

test("calculators send nothing the reader types", async ({ page }) => {
  const SENTINEL = "777313";
  const seen = [];
  page.on("request", (request) => {
    seen.push(`${request.url()}\n${request.postData() ?? ""}`);
  });
  await page.goto(CREW);
  await page.locator("#line-0-position").fill("Gaffer");
  await page.locator("#line-0-people").fill("1");
  await page.locator("#line-0-dayRate").fill(SENTINEL);
  await page.locator("#line-0-days").fill("1");
  await expect(total(page)).toHaveText("$777,313.00");
  await page.waitForTimeout(500);
  expect(seen.some((entry) => entry.includes(SENTINEL))).toBe(false);
});

test("calculator pages have no horizontal overflow at 390px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of [HUB, OVERTIME, MEAL, CREW]) {
    await page.goto(path);
    const button = page.getByRole("button", { name: "Try the worked example" });
    if (await button.count()) await button.click();
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(fits, path).toBe(true);
  }
});
