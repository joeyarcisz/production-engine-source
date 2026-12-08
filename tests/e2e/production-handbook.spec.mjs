import { expect, test } from "@playwright/test";

// Self-contained like the other e2e specs: they import nothing from lib/,
// because Playwright loads lib/*.ts as CommonJS and named imports fail. The
// unit test tests/platform/production-handbook.test.ts ties each article
// record to its metadata; this spec checks what the browser actually renders.

const HUB = "/production-resources/handbook";
const ORIGIN = "https://production-engine.com";
const CALL_SHEET = "how-to-make-a-call-sheet";
const GLOSSARY = "film-production-glossary";
const COST_GUIDE = "how-much-does-a-commercial-cost";
const ARTICLES = [
  "video-production-brief-questions",
  COST_GUIDE,
  "video-usage-rights-and-buyouts",
  "commercial-pre-production-timeline",
  "film-crew-positions",
  "certificate-of-insurance-for-film-shoots",
  CALL_SHEET,
  "change-orders-and-revision-rounds",
  "ad-id-and-commercial-delivery-specs",
  GLOSSARY,
];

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

test("handbook hub links every guide", async ({ page }) => {
  const response = await page.goto(HUB);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${ORIGIN}${HUB}`);
  expect(await readGraph(page)).toContain("CollectionPage");

  for (const slug of ARTICLES) {
    await expect(page.locator(`a[href="${HUB}/${slug}"]`).first()).toBeVisible();
  }
});

test("handbook article has canonical metadata, structured data and working anchors", async ({
  page,
}) => {
  const response = await page.goto(`${HUB}/${CALL_SHEET}`);
  expect(response?.status()).toBe(200);

  await expect(page).toHaveTitle(/\| Production Engine$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/call sheet/i);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    `${ORIGIN}${HUB}/${CALL_SHEET}`
  );
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /index/);

  const types = await readGraph(page);
  for (const type of ["Article", "BreadcrumbList", "FAQPage"]) {
    expect(types).toContain(type);
  }

  const hrefs = await page
    .locator('nav[aria-label="On this page"] a[href^="#"]')
    .evaluateAll((links) => links.map((a) => a.getAttribute("href")));
  expect(hrefs.length).toBeGreaterThan(0);
  for (const href of hrefs) {
    await expect(page.locator(`[id="${href.slice(1)}"]`)).toHaveCount(1);
  }
});

// The cost guide carries the widest tables and the only sources list.
for (const slug of [CALL_SHEET, COST_GUIDE]) {
  test(`handbook article ${slug} stays inside a 390px viewport`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${HUB}/${slug}`);
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth);

    // Each table restacks at this width. A stacked row wider than its box
    // clips the text inside the scroll wrapper, which the page-level check
    // above cannot see, and every stacked cell must name its column.
    const tables = await page.evaluate(() =>
      Array.from(document.querySelectorAll("main table"), (table) => ({
        width: table.getBoundingClientRect().width,
        box: table.parentElement.clientWidth,
        unlabeled: Array.from(table.querySelectorAll("tbody td")).filter(
          (cell) => !cell.getAttribute("data-label"),
        ).length,
      })),
    );
    expect(tables.length).toBeGreaterThan(0);
    for (const table of tables) {
      expect(table.width).toBeLessThanOrEqual(table.box);
      expect(table.unlabeled).toBe(0);
    }
  });
}

test("a sourced guide lists its sources and hands off to the estimator", async ({ page }) => {
  const response = await page.goto(`${HUB}/${COST_GUIDE}`);
  expect(response?.status()).toBe(200);

  // The contents link reaches a sources list whose every entry links out
  // and carries the date it was last checked.
  await expect(
    page.locator('nav[aria-label="On this page"] a[href="#sources"]'),
  ).toHaveCount(1);
  const entries = page.locator("#sources ol > li");
  expect(await entries.count()).toBeGreaterThanOrEqual(3);
  const rows = await entries.evaluateAll((items) =>
    items.map((item) => {
      const link = item.querySelector("a");
      return {
        href: link?.getAttribute("href") || "",
        checked: item.querySelector("time")?.getAttribute("datetime") || "",
        // A block-like link (the CTA style is inline-flex with a 48px
        // floor) strands the following period on its own line.
        display: link ? getComputedStyle(link).display : "",
      };
    }),
  );
  for (const row of rows) {
    expect(row.href).toMatch(/^https:\/\//);
    expect(row.checked).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(row.display).toBe("inline");
  }
  expect(
    await page.locator("#sources ol").evaluate((list) => getComputedStyle(list).listStyleType),
  ).toBe("decimal");

  // The same sources reach search engines as citations on the Article.
  const citations = await page
    .locator('script[type="application/ld+json"]')
    .evaluateAll((nodes) =>
      nodes.flatMap((node) => {
        const parsed = JSON.parse(node.textContent || "{}");
        const graph = Array.isArray(parsed["@graph"]) ? parsed["@graph"] : [parsed];
        return graph.filter((item) => item["@type"] === "Article").flatMap((item) => item.citation || []);
      }),
    );
  expect(citations.length).toBe(rows.length);

  const aside = page.locator('aside[aria-labelledby="handbook-estimator-title"]');
  await expect(aside).toBeVisible();
  await expect(aside.locator('a[href="/estimator"]')).toBeVisible();
});

test("the glossary publishes a DefinedTermSet", async ({ page }) => {
  const response = await page.goto(`${HUB}/${GLOSSARY}`);
  expect(response?.status()).toBe(200);
  expect(await readGraph(page)).toContain("DefinedTermSet");
});
