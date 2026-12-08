import { createHash, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { requireEnv, skipUnless } from "./helpers/env";

const callback = "https://chatgpt.com/connector_platform_oauth_redirect";
const verifier = "e".repeat(43);

test("an invalid OAuth callback never displays consent or redirects", async ({ page }) => {
  await page.goto("/oauth/authorize?redirect_uri=https://evil.example/callback");
  await expect(page.getByRole("heading", { name: "This connection can't continue" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Allow ChatGPT" })).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe("/oauth/authorize");
});

test("an admin explicitly consents before ChatGPT receives a workspace token", async ({ page, request }, testInfo) => {
  skipUnless("tenantA");
  const discovery = await request.get("/.well-known/oauth-protected-resource");
  expect(discovery.ok()).toBe(true);
  const { resource } = await discovery.json();
  // Each parallel browser gets its own visible connection row. The fixed
  // production client is exercised separately in the database lifecycle test.
  const clientName = `ChatGPT test ${randomUUID().slice(0, 8)}`;
  const registration = await request.post("/api/oauth/register", { data: { client_name: clientName, redirect_uris: [callback] } });
  expect(registration.ok()).toBe(true);
  const { client_id: clientId } = await registration.json();
  const allowButton = `Allow ${clientName}`;
  const query = new URLSearchParams({ client_id: clientId, redirect_uri: callback, resource, response_type: "code", scope: "read", state: "browser-test-state", code_challenge_method: "S256", code_challenge: createHash("sha256").update(verifier).digest("base64url") });
  await page.goto(`/oauth/authorize?${query}`);
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: allowButton })).toHaveCount(0);
  await page.locator('input[name="email"]').fill(requireEnv("E2E_TENANT_A_EMAIL"));
  await page.locator('input[name="password"]').fill(requireEnv("E2E_TENANT_A_PASSWORD"));
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: `Connect ${clientName} to Production Engine` })).toBeVisible();
  await expect(page.getByText(/The records you request will be shared with ChatGPT/)).toBeVisible();
  // A changed account/workspace cannot approve what an earlier consent page showed.
  let approvalBody: Record<string, unknown> | undefined;
  await page.route("**/api/admin/integrations/oauth/approve", async (route) => {
    approvalBody = route.request().postDataJSON();
    await route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "Test captured consent." }) });
  });
  await page.getByRole("button", { name: allowButton }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Test captured consent." })).toHaveText("Test captured consent.");
  await page.unroute("**/api/admin/integrations/oauth/approve");
  const approvalUrl = "/api/admin/integrations/oauth/approve";
  const changed = await page.evaluate(async (data) => {
    const response = await fetch("/api/admin/integrations/oauth/approve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    return { status: response.status, message: await response.text() };
  }, { ...approvalBody, expectedTenantId: "another-workspace" });
  expect(changed.status, changed.message).toBe(409);
  expect((await page.request.post(approvalUrl, { headers: { Origin: "https://evil.test" }, data: approvalBody })).status()).toBe(403);
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("chatgpt-consent.png"), fullPage: true });
  await page.route(`${callback}**`, (route) => route.fulfill({ contentType: "text/html", body: "<p>ChatGPT callback test stand-in</p>" }));
  await page.getByRole("button", { name: allowButton }).click();
  await page.waitForURL(`${callback}**`);
  const returned = new URL(page.url());
  expect(returned.searchParams.get("state")).toBe("browser-test-state");
  expect(returned.searchParams.get("iss")).toBe(new URL(resource).origin);
  const code = returned.searchParams.get("code");
  expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/);
  const token = await request.post("/api/oauth/token", { form: { client_id: clientId, resource, redirect_uri: callback, grant_type: "authorization_code", code: code!, code_verifier: verifier } });
  expect(token.ok()).toBe(true);
  const pair = await token.json();
  const tools = await request.post("/api/mcp", { headers: { Authorization: `Bearer ${pair.access_token}` }, data: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
  expect(tools.ok()).toBe(true);
  // ChatGPT gets the production questions and records, never the bank feed or estimates.
  const toolNames: string[] = (await tools.json()).result.tools.map((tool: { name: string }) => tool.name);
  expect(toolNames).toHaveLength(19);
  expect(toolNames).toEqual(expect.arrayContaining(["daily_brief", "job_health", "budget_status", "get_budget"]));
  for (const hidden of ["get_cash_position", "list_bank_transactions", "start_estimate", "get_estimate"]) expect(toolNames).not.toContain(hidden);
  await page.goto("/app/system/integrations");
  const connection = page.getByRole("listitem").filter({ has: page.getByText(clientName, { exact: true }) });
  await expect(connection.getByText(clientName, { exact: true })).toBeVisible();
  await connection.getByRole("button", { name: "Disconnect", exact: true }).click();
  await expect(connection).toHaveCount(0);
  expect((await request.post("/api/mcp", { headers: { Authorization: `Bearer ${pair.access_token}` }, data: { jsonrpc: "2.0", id: 2, method: "tools/list" } })).status()).toBe(401);
});
