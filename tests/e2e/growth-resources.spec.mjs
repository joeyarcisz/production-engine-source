import { expect, test } from "@playwright/test";

test("buyer-intent resource has canonical metadata, structured data, and attributed estimator handoff", async ({
  page,
}) => {
  await page.goto(
    "/production-resources/production-estimate-version-control?utm_source=linkedin&utm_medium=founder_post&utm_campaign=estimate_control"
  );

  await expect(page).toHaveTitle(
    /Production Estimate Version Control Without Final-v7/
  );
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "An estimate version is a client promise, not a filename",
    })
  ).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    "https://production-engine.com/production-resources/production-estimate-version-control"
  );
  const structuredData = await page
    .locator('script[type="application/ld+json"]')
    .evaluate((script) => JSON.parse(script.textContent || "{}"));
  expect(
    structuredData["@graph"].some((node) => node["@type"] === "FAQPage")
  ).toBe(true);
  // The guides close the way the homepage does: the one plan's price from the
  // billing catalog, and a link to the plans (every new account is paid, so
  // signup starts on /pricing), never the retired paid offer.
  await expect(
    page.getByText(/\$\d+ a month for your whole team/).first()
  ).toBeVisible();
  await expect(page.getByText(/design[- ]partner/i)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Start free" })).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "See plans" }).first()
  ).toHaveAttribute("href", /^\/pricing/);

  await page
    .getByRole("link", { name: "Open the estimator" })
    .first()
    .click();
  await expect(page).toHaveURL(
    /\/estimator\?utm_source=linkedin&utm_medium=founder_post&utm_campaign=estimate_control/
  );
});

test("resource hub exposes all 15 non-duplicative guides and stays inside the mobile viewport", async ({
  page,
}) => {
  await page.goto("/production-resources");

  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Guides for the business side of production.",
    })
  ).toBeVisible();
  await expect(page.getByText("15 field guides")).toBeVisible();
  await expect(page.getByRole("link", { name: /^Read / })).toHaveCount(
    15
  );

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  );
  expect(overflow).toBeLessThanOrEqual(1);
});

test("the retired design-partner guide sends its visitors to pricing", async ({
  page,
}) => {
  await page.goto("/production-resources/design-partner");
  await expect(page).toHaveURL(/\/pricing$/);
});

test("a guide headline stays inside the content scale on the paper surface", async ({
  page,
}) => {
  await page.goto("/production-resources/production-estimate-version-control");

  const viewport = page.viewportSize();
  const title = page.getByRole("heading", {
    level: 1,
    name: "An estimate version is a client promise, not a filename",
  });
  const titleMetrics = await title.evaluate((heading) => {
    const style = window.getComputedStyle(heading);
    const bounds = heading.getBoundingClientRect();
    return {
      fontSize: Number.parseFloat(style.fontSize),
      height: bounds.height,
    };
  });
  expect(titleMetrics.fontSize).toBeLessThanOrEqual(
    viewport && viewport.width <= 640 ? 44 : 52
  );
  expect(titleMetrics.height).toBeLessThanOrEqual(
    viewport && viewport.width <= 640 ? 220 : 260
  );
  const pageSurface = await page.locator("main").evaluate((main) => {
    const root = main.parentElement;
    return root ? window.getComputedStyle(root).backgroundImage : null;
  });
  expect(pageSurface).toBe("none");
  await expect(
    page.getByRole("link", { name: "Production Engine home" })
  ).toBeVisible();
  await expect(
    page.locator('header a[aria-label="Production Engine home"] svg')
  ).toBeVisible();

  await expect(
    page.getByRole("link", { name: "Open the estimator" }).first()
  ).toBeVisible();
});
