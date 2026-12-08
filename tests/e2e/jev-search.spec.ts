import { expect, test } from "@playwright/test";
import { gotoApp, requireEnv, signIn, skipUnless } from "./helpers/env";

test("template search adds semantic matches without exposing a catalog before typing", async ({ page }) => {
  skipUnless("tenantA");
  await signIn(page, requireEnv("E2E_TENANT_A_EMAIL"), requireEnv("E2E_TENANT_A_PASSWORD"));
  let requests = 0;
  await page.route("**/api/app/search", async route => {
    requests++;
    const body = route.request().postDataJSON();
    expect(body.candidates.length).toBeLessThanOrEqual(200);
    for (const row of body.candidates) expect(Object.keys(row).sort()).toEqual(["description", "id", "title"]);
    const candidate = body.candidates.find((row: { title: string }) => row.title === "Location Agreement");
    expect(candidate).toBeTruthy();
    await route.fulfill({ json: { scores: { [candidate.id]: 0.97 } } });
  });
  await gotoApp(page, "/app/documents/templates");
  const search = page.getByRole("searchbox", { name: "Search templates" });
  await expect(page.locator("[data-template-slug]")).toHaveCount(0);
  expect(requests).toBe(0);
  await search.fill("permission to shoot on private property");
  await expect(page.getByRole("heading", { name: "Location Agreement", exact: true })).toBeVisible();
  await search.fill("");
  await expect(page.locator("[data-template-slug]")).toHaveCount(0);
  await expect(page.getByText("Start typing to find a template.")).toBeVisible();
});

test("failed or stale semantic responses never remove literal results or repopulate a cleared search", async ({ page }) => {
  skipUnless("tenantA");
  await signIn(page, requireEnv("E2E_TENANT_A_EMAIL"), requireEnv("E2E_TENANT_A_PASSWORD"));
  await page.route("**/api/app/search", route => route.fulfill({ status: 503, json: { error: "unavailable" } }));
  await gotoApp(page, "/app/documents/templates");
  const search = page.getByRole("searchbox", { name: "Search templates" });
  await search.fill("shot list");
  await expect(page.getByRole("heading", { name: "Shot List", exact: true })).toBeVisible();
  await page.unroute("**/api/app/search");
  let release: (() => void) | undefined;
  let received: (() => void) | undefined;
  const started = new Promise<void>(resolve => { received = resolve; });
  const wait = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/app/search", async route => {
    const body = route.request().postDataJSON();
    const candidate = body.candidates.find((row: { title: string }) => row.title === "Location Agreement");
    received!();
    await wait;
    await route.fulfill({ json: { scores: { [candidate.id]: 0.99 } } }).catch(() => undefined);
  });
  await search.fill("permission for a property");
  await started;
  await search.fill("");
  release!();
  await expect(page.locator("[data-template-slug]")).toHaveCount(0);
  await expect(page.getByText("Start typing to find a template.")).toBeVisible();
});


test("metadata search requires authentication and validates its bounded request", async ({ page, browser, baseURL }) => {
  skipUnless("tenantA");
  const anonymous = await browser.newContext({ baseURL });
  const denied = await anonymous.request.post("/api/app/search", { data: { query: "camera", candidates: [] } });
  expect([401, 403]).toContain(denied.status());
  await anonymous.close();
  await signIn(page, requireEnv("E2E_TENANT_A_EMAIL"), requireEnv("E2E_TENANT_A_PASSWORD"));
  // Production cookies are Secure. Use the browser's same-origin fetch, as
  // the product does, rather than Node's HTTP request cookie handling.
  const responses = await page.evaluate(async () => {
    const results = [];
    for (const candidates of [new Array(201).fill({ id: "x", title: "Camera" }), []]) {
      const response = await fetch("/api/app/search", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "camera", candidates }),
      });
      results.push({ status: response.status, body: await response.json(), cache: response.headers.get("cache-control") });
    }
    return results;
  });
  expect(responses[0].status).toBe(400);
  expect(responses[1].status).toBe(200);
  expect(responses[1].body).toEqual({ scores: {} });
  expect(responses[1].cache).toBe("private, no-store");
});
