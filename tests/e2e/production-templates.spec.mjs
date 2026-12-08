import { expect, test } from "@playwright/test";

// Self-contained: no lib/ imports (Playwright loads them as CommonJS).

const HUB = "/production-resources/templates";
const ORIGIN = "https://production-engine.com";
const CALL_SHEET = "call-sheet-template";
const SLUGS = [
  CALL_SHEET,
  "creative-brief-template",
  "change-order-template",
  "certificate-of-insurance-request-template",
];
const SENTINEL = "Sentinel Pictures 7731";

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

test("templates hub links every template", async ({ page }) => {
  const response = await page.goto(HUB);
  expect(response?.status()).toBe(200);
  await expect(
    page.getByRole("heading", { level: 1, name: "Free production templates" }),
  ).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    `${ORIGIN}${HUB}`,
  );
  expect(await readGraph(page)).toContain("CollectionPage");
  for (const slug of SLUGS) {
    await expect(page.locator(`a[href="${HUB}/${slug}"]`).first()).toBeVisible();
  }
});

test("call sheet template page metadata and download link", async ({ page }) => {
  const url = `${HUB}/${CALL_SHEET}`;
  const response = await page.goto(url);
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle(/\| Production Engine$/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    `${ORIGIN}${url}`,
  );
  const types = await readGraph(page);
  for (const type of ["WebPage", "BreadcrumbList", "FAQPage", "DigitalDocument"]) {
    expect(types).toContain(type);
  }
  const link = page.getByRole("link", { name: "Download the Excel file" });
  const href = await link.getAttribute("href");
  expect(href?.endsWith("/call-sheet-template/download")).toBe(true);
  expect(await link.getAttribute("download")).not.toBeNull();

  const html = await page.content();
  expect(html).not.toContain("PRODUCTION_DOCUMENTS__");
  expect(html).not.toContain("sha256");
});

test("call sheet download is an xlsx attachment", async ({ page }) => {
  const res = await page.request.get(`${HUB}/${CALL_SHEET}/download`);
  expect(res.status()).toBe(200);
  const headers = res.headers();
  expect(headers["content-type"]).toContain("spreadsheetml");
  expect(headers["content-disposition"]).toContain("attachment");
  expect(headers["content-disposition"]).toContain("call-sheet-template.xlsx");
  expect(headers["x-robots-tag"]).toBe("noindex");
  const body = await res.body();
  expect(body.subarray(0, 2).toString("latin1")).toBe("PK");
});

test("unknown template slug is a 404 for page and download", async ({ page }) => {
  const missing = await page.goto(`${HUB}/not-a-template`);
  expect(missing?.status()).toBe(404);
  const res = await page.request.get(`${HUB}/not-a-template/download`);
  expect(res.status()).toBe(404);
});

test("fill-in prints locally and sends nothing", async ({ page }) => {
  await page.addInitScript(() => {
    window.__printedSrcdoc = [];
    const desc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "srcdoc");
    if (desc?.set) {
      Object.defineProperty(HTMLIFrameElement.prototype, "srcdoc", {
        configurable: true,
        get: desc.get,
        set(value) {
          window.__printedSrcdoc.push(String(value));
          desc.set.call(this, value);
        },
      });
    }
  });
  const seen = [];
  page.on("request", (request) => {
    seen.push(`${request.url()}\n${request.postData() ?? ""}`);
  });

  await page.goto(`${HUB}/${CALL_SHEET}`);
  await page.getByLabel("Production company").first().fill(SENTINEL);
  await page.getByRole("button", { name: "Print or save as PDF" }).click();

  await expect
    .poll(() => page.evaluate(() => window.__printedSrcdoc.length))
    .toBeGreaterThan(0);
  const captured = await page.evaluate(() => window.__printedSrcdoc.join("\n"));
  expect(captured).toContain(SENTINEL);
  expect(captured).toContain("Free template from production-engine.com");

  expect(seen.some((entry) => entry.includes(SENTINEL))).toBe(false);
  const stored = await page.evaluate(() =>
    JSON.stringify([
      Object.entries(localStorage),
      Object.entries(sessionStorage),
    ]),
  );
  expect(stored).not.toContain(SENTINEL);
});

test("call sheet page has no horizontal overflow at 390px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${HUB}/${CALL_SHEET}`);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );
  expect(overflow).toBe(true);
});
