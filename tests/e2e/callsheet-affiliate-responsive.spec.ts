import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

const markup = execFileSync(
  process.execPath,
  [
    "--import",
    "tsx",
    resolve(process.cwd(), "tests/e2e/helpers/render-callsheet-affiliate-control.tsx"),
  ],
  { cwd: process.cwd(), encoding: "utf8" },
);

test("owner affiliate control stays contained at mobile and desktop widths", async ({ page }) => {
  for (const width of [320, 375, 390, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.setContent(`<!doctype html><html><head>
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <style>
      * { box-sizing: border-box; }
      html, body { margin: 0; min-width: 0; }
      button, input, textarea { font: inherit; }
    </style></head><body>${markup}</body></html>`);

    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      page: document.documentElement.scrollWidth,
    }));
    expect(dimensions.page, `route overflow at ${width}px`).toBeLessThanOrEqual(dimensions.viewport);

    const records = page.getByLabel("Creator affiliate records");
    await expect(records).toBeVisible();
    await expect(page.getByRole("button", { name: "Retry same transfer" })).toBeVisible();
    const regionBox = await records.boundingBox();
    expect(regionBox?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((regionBox?.x ?? 0) + (regionBox?.width ?? width)).toBeLessThanOrEqual(width);
  }
});
