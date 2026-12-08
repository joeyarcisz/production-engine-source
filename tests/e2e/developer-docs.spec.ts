import { expect, test } from "@playwright/test";
import { DEVELOPER_DOC_PAGES, REST_DOC_PAGES, developerDocPath } from "../../lib/developer-docs/pages";

/**
 * The public developer docs: every page renders its heading and the shared
 * sidebar, marks itself current, and never scrolls sideways at phone width.
 */
test("every developer docs page renders, marks itself current and fits the viewport", async ({ page }) => {
  for (const doc of DEVELOPER_DOC_PAGES) {
    const path = developerDocPath(doc.slug);
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const nav = page.getByRole("navigation", { name: "Developer documentation" });
    await expect(nav.getByRole("link", { name: doc.title, exact: true })).toHaveAttribute("aria-current", "page");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(0);
  }
});

test("the MCP reference lists tools with a schema, an example call and a copy button", async ({ page }) => {
  await page.goto("/developers/mcp");
  const tool = page.locator("section#get_budget");
  await expect(tool.getByRole("heading", { name: "get_budget" })).toBeVisible();
  await expect(tool.getByText("Example call")).toBeVisible();
  await expect(tool.getByRole("button", { name: /Copy Example call/ })).toBeVisible();
  await expect(page.locator("section#start_estimate").getByText("Writes", { exact: true })).toBeVisible();
});

test("the REST pages render and fit the viewport, and the sidebar lists them only while the API is on", async ({ page }) => {
  const on = process.env.API_V1_ENABLED === "1";
  for (const doc of REST_DOC_PAGES) {
    const path = developerDocPath(doc.slug);
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(doc.title);
    const nav = page.getByRole("navigation", { name: "Developer documentation" });
    await expect(nav.getByRole("link", { name: doc.title, exact: true })).toHaveCount(on ? 1 : 0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(0);
  }
});
