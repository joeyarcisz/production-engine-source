import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { safeReturnTo } from "../../lib/integrations/oauth";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("returnTo accepts only same-origin paths inside the app", () => {
  assert.equal(safeReturnTo("/app/crew"), "/app/crew");
  assert.equal(safeReturnTo("/app/crew?role=gaffer"), "/app/crew?role=gaffer");
  assert.equal(safeReturnTo("/app"), "/app");
  assert.equal(safeReturnTo("/app/production/../people"), "/app/people");
  for (const bad of [
    null,
    undefined,
    "",
    "https://evil.test/app/crew",
    "//evil.test/app",
    "/\\evil.test",
    "/app\\..\\evil",
    "/appx",
    "/api/admin/integrations",
    "/app/../api/secret",
    "/app/%2f%2fevil.test",
    "/app/\u0000",
    "/app/\nLocation: x",
    "javascript:alert(1)",
    `/app/${"a".repeat(600)}`,
  ]) {
    assert.equal(safeReturnTo(bad), null, `should reject ${JSON.stringify(bad)}`);
  }
});

test("the OAuth callback sends a finished connect back to the validated page", () => {
  const start = read("app/api/admin/integrations/mcp/[id]/oauth/start/route.ts");
  const callback = read("app/api/admin/integrations/mcp/[id]/oauth/callback/route.ts");
  assert.match(start, /safeReturnTo\(/);
  assert.match(start, /OAUTH_RETURN_COOKIE_PREFIX/);
  assert.match(callback, /safeReturnTo\(\s*cookieStore\.get\(`\$\{OAUTH_RETURN_COOKIE_PREFIX\}/);
  assert.match(callback, /`\$\{OAUTH_RETURN_COOKIE_PREFIX\}\$\{id\}`/);
});

test("connect prompts sit on the pages people work on", () => {
  const placements: Array<[string, string]> = [
    ["app/app/people/page.tsx", "google_people"],
    ["app/app/crew/page.tsx", "google_people"],
    ["app/app/production/calendar/CalendarPageClient.tsx", "google_calendar"],
    ["app/app/production/projects/[id]/ProjectDetailClient.tsx", "google_drive"],
    ["app/app/production/projects/[id]/ProjectDetailClient.tsx", "frameio"],
    ["app/app/production/deliverables/DeliverablesClient.tsx", "frameio"],
    ["app/app/production/deliverables/DeliverablesClient.tsx", "vimeo"],
    ["app/app/financials/invoices/page.tsx", "quickbooks"],
  ];
  for (const [file, provider] of placements) {
    assert.match(read(file), new RegExp(`<ConnectPrompt provider="${provider}"`), `${file} ${provider}`);
  }
});
