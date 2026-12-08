import { buildWorkspaceAiMeta } from "../../lib/project-engine/ai-meta";
import { resolve } from "node:path";
import { build } from "esbuild";
import { expect, test, type Page } from "@playwright/test";

test.use({ launchOptions: { executablePath: process.env.INTAKE_TEST_BROWSER } });

let script: string;
test.beforeAll(async () => {
  const result = await build({ entryPoints: [resolve("tests/e2e/helpers/render-intake-background-progress.tsx")],
    bundle: true, platform: "browser", format: "iife", write: false, jsx: "automatic",
    define: { "process.env.NODE_ENV": '"development"' },
    plugins: [{ name: "next-router-fixture", setup(builder) {
      builder.onResolve({ filter: /^next\/(navigation|link)$/ }, args => ({ path: args.path, namespace: "next-fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "next-fixture" }, args => ({ loader: "jsx", contents:
        args.path === "next/navigation" ? "export const useRouter = () => window.intakeRouter; export const usePathname = () => '/app/project-engine/briefs/synthetic-brief';" :
          "import React from 'react'; export default function Link({href, children, ...rest}) {return <a href={href} {...rest}>{children}</a>}", resolveDir: process.cwd() }));
    } }],
  });
  script = result.outputFiles[0].text;
});

async function load(page: Page) {
  const posts: string[] = [];
  page.on("request", request => { if (request.method() === "POST") posts.push(request.url()); });
  await page.route("**/*", route => route.fulfill(route.request().isNavigationRequest()
    ? { status: 200, contentType: "text/html", body: '<!doctype html><html><body><div id="root"></div></body></html>' }
    : { status: 503, body: "Synthetic transport disabled" }));
  await page.clock.install();
  await page.goto("http://intake.test/");
  await page.addScriptTag({ content: script });
  return posts;
}
// The router stub applies refreshed server props to the real component, without
// remounting it. All child components remain real; provider traffic is blocked.
async function fixture(page: Page, code: string) {
  return page.evaluate(code);
}

test("background scope and estimate arrive without reload and preserve unsaved edits, stage and focus", async ({ page }) => {
  const posts = await load(page);
  await expect(page.getByRole("status").filter({ hasText: "Generating" })).toBeVisible();
  const agency = page.getByRole("textbox", { name: "Leave blank for direct-to-brand" });
  await agency.fill("Unsaved agency");
  await fixture(page, "window.intakeFixture.next = {hasSnapshot: true}");
  await page.clock.runFor(3500);
  await expect(agency).toHaveValue("Unsaved agency");
  await expect(agency).toBeFocused();
  await expect(page.getByText("Generating the estimate. Scope is saved.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Show all stages/ }).click();
  await page.getByRole("button", { name: /02.*Scope/ }).click();
  await page.getByRole("button", { name: /Scope correction/ }).first().click();
  const correction = page.locator("textarea").first();
  await correction.fill("Unsaved correction about production");
  await fixture(page, "window.intakeFixture.next = {status: 'ready', hasSnapshot: true, primaryEstimateId: 'synthetic-estimate'}");
  await page.clock.runFor(3500);
  await expect(page.getByRole("link", { name: "Open saved estimate", exact: true })).toHaveAttribute("href", "/app/estimates/synthetic-estimate");
  await expect(correction).toHaveValue("Unsaved correction about production");
  await expect(correction).toBeFocused();
  const count = await fixture(page, "window.intakeFixture.refreshes");
  await page.clock.runFor(10000);
  expect(await fixture(page, "window.intakeFixture.refreshes")).toBe(count);
  expect(posts).toEqual([]);
  await page.getByRole("button", { name: /01.*Intake/ }).click();
  await expect(agency).toHaveValue("Unsaved agency");
});

test("failure and timeout expose recovery without starting generation, including a partial snapshot", async ({ page }) => {
  const posts = await load(page);
  await page.getByRole("button", { name: /Show all stages/ }).click();
  await page.getByRole("button", { name: /02.*Scope/ }).click();
  await fixture(page, "window.intakeFixture.next = {status: 'draft'}");
  await page.clock.runFor(3500);
  await expect(page.getByText("Generation stopped. Your brief is saved.", { exact: true })).toBeVisible();
  const count = await fixture(page, "window.intakeFixture.refreshes");
  await page.clock.runFor(10000);
  expect(await fixture(page, "window.intakeFixture.refreshes")).toBe(count);
  expect(posts).toEqual([]);
  await fixture(page, "window.intakeFixture.render({status: 'analyzing', hasSnapshot: true, updatedAt: new Date(Date.now() - 301000).toISOString()}); window.intakeFixture.next = {};");
  await page.clock.runFor(3500);
  await expect(page.getByText(/Taking longer than expected/)).toBeVisible();
  const stopped = await fixture(page, "window.intakeFixture.refreshes");
  await page.clock.runFor(10000);
  expect(await fixture(page, "window.intakeFixture.refreshes")).toBe(stopped);
  expect(posts).toEqual([]);
});

test("transient observation failure retains progress and unmount clears the timer", async ({ page }) => {
  const posts = await load(page);
  await fixture(page, "window.intakeFixture.failRefresh = true");
  await page.clock.runFor(7000);
  await expect(page.getByRole("status").filter({ hasText: "Generating" })).toBeVisible();
  expect(await fixture(page, "window.intakeFixture.refreshes")).toBeGreaterThan(0);
  await fixture(page, "window.intakeFixture.unmount()");
  const count = await fixture(page, "window.intakeFixture.refreshes");
  await page.clock.runFor(10000);
  expect(await fixture(page, "window.intakeFixture.refreshes")).toBe(count);
  expect(posts).toEqual([]);
});

// The existing integration fixture covers the real PATCH timestamp rules. Here
// the real Save intake handler sends PATCH; its response makes new server props
// available, and only router.refresh may apply them to the mounted workspace.
test("saving changed intake immediately shows refreshed stale output and preserves edits made while saving", async ({ page }) => {
  const parsedBriefAt = new Date("2026-09-13T04:00:00Z");
  const snapshotCreatedAt = new Date("2026-09-13T04:00:01Z");
  const estimateCreatedAt = new Date("2026-09-13T04:00:02Z");
  const fresh = buildWorkspaceAiMeta({ parsedBriefAt, snapshotCreatedAt, estimateCreatedAt,
    inputsChangedAt: null, scopeCorrectionAt: null });
  const stale = buildWorkspaceAiMeta({ parsedBriefAt, snapshotCreatedAt, estimateCreatedAt,
    inputsChangedAt: new Date("2026-09-13T04:01:00Z"), scopeCorrectionAt: null });
  const posts = await load(page);
  await fixture(page, `window.intakeFixture.render(${JSON.stringify({ status: "ready", hasSnapshot: true, aiMeta: fresh })})`);
  await expect(page.getByText("Scope may need review", { exact: true })).toHaveCount(0);
  const agency = page.getByRole("textbox", { name: "Leave blank for direct-to-brand" });
  await agency.fill("Agency being saved");
  let releasePatch!: () => Promise<void>;
  const requested = new Promise<void>(resolveRequested => {
    void page.route("**/api/scope-engine/briefs/synthetic-brief", async route => {
      expect(route.request().method()).toBe("PATCH");
      expect(route.request().postDataJSON()).toEqual({ agency: "Agency being saved", targetStartDate: null, targetEndDate: null });
      releasePatch = async () => {
        await fixture(page, `window.intakeFixture.next = ${JSON.stringify({ agency: "Agency being saved", aiMeta: stale })}`);
        await route.fulfill({ status: 200, contentType: "application/json", body: '{"id":"synthetic-brief"}' });
      };
      resolveRequested();
    });
  });
  await page.getByRole("button", { name: "Save intake", exact: true }).click();
  await requested;
  await agency.fill("New unsaved agency edit");
  await page.getByRole("button", { name: "Show all stages", exact: true }).click();
  await page.getByRole("button", { name: /02.*Scope/ }).click();
  await page.getByRole("button", { name: /Scope correction/ }).first().click();
  const correction = page.locator("textarea").first();
  await correction.fill("Correction drafted while intake saves");
  await releasePatch();
  await expect(page.getByText("Scope may need review", { exact: true })).toBeVisible();
  expect(await fixture(page, "window.intakeFixture.refreshes")).toBe(1);
  await expect(page.getByText("Scope stage", { exact: true })).toBeVisible();
  await expect(correction).toHaveValue("Correction drafted while intake saves");
  await expect(correction).toBeFocused();
  await page.getByRole("button", { name: /01.*Intake/ }).click();
  await expect(agency).toHaveValue("New unsaved agency edit");
  expect(posts).toEqual([]);
});

for (const succeeds of [true, false]) {
  test(`${succeeds ? "no-op intake save refreshes and remains fresh" : "failed intake save does not refresh or discard the edit"}`, async ({ page }) => {
    const posts = await load(page);
    await fixture(page, "window.intakeFixture.render({status: 'ready', hasSnapshot: true})");
    const agency = page.getByRole("textbox", { name: "Leave blank for direct-to-brand" });
    if (!succeeds) await agency.fill("Keep this failed edit");
    let finishSave!: () => Promise<void>;
    let received!: () => void;
    const requestReceived = new Promise<void>(resolveReceived => { received = resolveReceived; });
    await page.route("**/api/scope-engine/briefs/synthetic-brief", route => {
      expect(route.request().method()).toBe("PATCH");
      expect(route.request().postDataJSON().agency).toBe(succeeds ? null : "Keep this failed edit");
      finishSave = () => route.fulfill({ status: succeeds ? 200 : 500, contentType: "application/json",
        body: succeeds ? '{"id":"synthetic-brief"}' : '{"error":"Synthetic save failed"}' });
      received();
    });
    const save = page.getByRole("button", { name: "Save intake", exact: true });
    await save.click();
    await requestReceived;
    await agency.focus();
    await finishSave();
    await expect(page.getByText(succeeds ? "Saved" : "Synthetic save failed", { exact: true })).toBeVisible();
    expect(await fixture(page, "window.intakeFixture.refreshes")).toBe(succeeds ? 1 : 0);
    await expect(page.getByText("Scope may need review", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Intake stage", { exact: true })).toBeVisible();
    await expect(agency).toHaveValue(succeeds ? "" : "Keep this failed edit");
    await expect(agency).toBeFocused();
    expect(posts).toEqual([]);
  });
}
