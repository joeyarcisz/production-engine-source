import { expect, test, type Page } from "@playwright/test";
import { gotoApp, requireEnv, seedFixture, signIn, skipUnless } from "./helpers/env";

// Drive the real useChat transport with a controllable SDK stream. No model
// request or project mutation is needed to exercise the response lifecycle.
async function openAssistant(page: Page, deferHistory = false) {
  skipUnless("tenantA");
  skipUnless("seedFixture");
  await signIn(page, requireEnv("E2E_TENANT_A_EMAIL"), requireEnv("E2E_TENANT_A_PASSWORD"));
  let historyReads = 0;
  let historyLoaded!: () => void;
  const hydrated = new Promise<void>(resolve => { historyLoaded = resolve; });
  let releaseHistory!: () => void;
  const historyGate = new Promise<void>(resolve => { releaseHistory = resolve; });
  await page.route("**/chat/messages?*", async route => {
    if (deferHistory && historyReads === 0) {
      historyLoaded();
      await historyGate;
    }
    await route.fulfill(++historyReads === 1 ? { json: { messages: [] } } : { status: 503, json: { error: "Fixture does not persist streams" } });
    historyLoaded();
  });
  await page.addInitScript(() => {
    const original = window.fetch.bind(window);
    let controller: ReadableStreamDefaultController<Uint8Array>;
    const encoder = new TextEncoder();
    Object.assign(window, {
      assistantChunk: (chunk: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`)),
      assistantFinish: () => { controller.enqueue(encoder.encode("data: [DONE]\n\n")); controller.close(); },
    });
    window.fetch = async (...args) => {
      const url = String(args[0] instanceof Request ? args[0].url : args[0]);
      if (/\/api\/production\/projects\/[^/]+\/chat$/.test(url)) {
        return new Response(new ReadableStream({ start(c) { controller = c; } }), {
          headers: { "Content-Type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1" },
        });
      }
      return original(...args);
    };
  });
  await gotoApp(page, `/app/production/projects/${seedFixture().a.projectId}/creative-notes`);
  await hydrated;
  await page.getByRole("textbox", { name: "Ask Assistant Producer" }).fill("Show the open items");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  return releaseHistory;
}
async function chunk(page: Page, value: unknown) {
  await page.evaluate(value => (window as unknown as { assistantChunk(v: unknown): void }).assistantChunk(value), value);
}
async function finish(page: Page) {
  await chunk(page, { type: "finish", finishReason: "stop" });
  await page.evaluate(() => (window as unknown as { assistantFinish(): void }).assistantFinish());
}

test("assistant keeps progress visible through the preamble and opens the full answer", async ({ page }, testInfo) => {
  await openAssistant(page);
  const response = page.getByRole("region", { name: "Assistant Producer response" });
  await expect(response.getByRole("status")).toHaveText("Working...");
  await chunk(page, { type: "start", messageId: "fixture-answer" });
  await chunk(page, { type: "text-start", id: "text" });
  await chunk(page, { type: "text-delta", id: "text", delta: "Let me pull the open items.\n" });
  await expect(response).toContainText("Let me pull the open items.");
  await expect(response.getByRole("status")).toHaveText("Working...");
  const answer = Array.from({ length: 20 }, (_, i) => `Open item ${i + 1}: Confirm the shoot plan.`).join("\n");
  await chunk(page, { type: "text-delta", id: "text", delta: answer });
  await chunk(page, { type: "text-end", id: "text" });
  await finish(page);
  await expect(response.getByRole("status")).toHaveText("Response finished");
  await expect(response).toContainText("Open item 20");
  const collapse = response.getByRole("button", { name: "Collapse response" });
  await expect(collapse).toHaveAttribute("aria-expanded", "true");
  const content = response.getByRole("region", { name: "Response content" });
  await expect(content).toHaveCSS("overflow-y", "auto");
  expect(await content.evaluate(el => el.clientHeight <= window.innerHeight * 0.5)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("assistant-response.png") });
  await collapse.click();
  await expect(response.getByRole("button", { name: "Expand response" })).toHaveAttribute("aria-expanded", "false");
  await response.getByRole("button", { name: "Expand response" }).click();
  await response.getByRole("button", { name: "Dismiss response" }).click();
  await expect(response).toHaveCount(0);
  await page.getByRole("textbox", { name: "Ask Assistant Producer" }).fill("What should I do next?");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(response.getByRole("status")).toHaveText("Working...");
  await expect(response).not.toContainText("Open item 20");
  await chunk(page, { type: "start", messageId: "fixture-followup" });
  await chunk(page, { type: "text-start", id: "next" });
  await chunk(page, { type: "text-delta", id: "next", delta: "Confirm the crew call first." });
  await chunk(page, { type: "text-end", id: "next" });
  await finish(page);
  await expect(response.getByRole("button", { name: "Collapse response" })).toHaveAttribute("aria-expanded", "true");
  await expect(response).toContainText("Confirm the crew call first.");
});

test("assistant shows an interrupted state after a stream error instead of claiming completion", async ({ page }) => {
  await openAssistant(page);
  await chunk(page, { type: "start", messageId: "fixture-error" });
  await chunk(page, { type: "text-start", id: "text" });
  await chunk(page, { type: "text-delta", id: "text", delta: "Let me check." });
  await chunk(page, { type: "error", errorText: "Test stream interrupted" });
  await expect(page.getByRole("region", { name: "Assistant Producer response" }).getByRole("status")).toHaveText("Response interrupted");
  await expect(page.getByText("Response finished", { exact: true })).toHaveCount(0);
});

test("assistant reports an empty finished response explicitly", async ({ page }) => {
  await openAssistant(page);
  await chunk(page, { type: "start", messageId: "fixture-empty" });
  await finish(page);
  await expect(page.getByRole("region", { name: "Assistant Producer response" })).toContainText("No answer was returned.");
});


test("late history cannot erase an active answer", async ({ page }) => {
  const releaseHistory = await openAssistant(page, true);
  await chunk(page, { type: "start", messageId: "fixture-current" });
  await chunk(page, { type: "text-start", id: "text" });
  await chunk(page, { type: "text-delta", id: "text", delta: "Current answer is still running." });
  const response = page.getByRole("region", { name: "Assistant Producer response" });
  await expect(response).toContainText("Current answer is still running.");
  const historyFinished = page.waitForResponse(res => res.url().includes("/chat/messages?"));
  releaseHistory();
  await historyFinished;
  await chunk(page, { type: "text-delta", id: "text", delta: " Here are the results." });
  await chunk(page, { type: "text-end", id: "text" });
  await finish(page);
  await expect(response).toContainText("Current answer is still running. Here are the results.");
  await expect(response.getByRole("status")).toHaveText("Response finished");
});
