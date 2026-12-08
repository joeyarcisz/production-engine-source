import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

test("public estimate generation applies burst and daily rate limits", () => {
  const source = readFileSync(
    resolve(process.cwd(), "app/api/estimates/ai/route.ts"),
    "utf8",
  );
  // Marketing stack: limits ride the raw-pool helper, never the scoped
  // Prisma client (marketing-estimator-isolation guards the closure).
  assert.match(source, /marketingRateLimitGuard/);
  assert.match(source, /ai_estimate_public/);
  assert.match(source, /estimator_daily/);
  assert.match(source, /marketingGlobalDailyCount/);
  assert.doesNotMatch(source, /@\/lib\/prisma/);
  assert.doesNotMatch(source, /@\/lib\/rate-limit/);
});

test("estimator shares use unguessable platform tokens", () => {
  const source = readFileSync(
    resolve(process.cwd(), "app/api/estimator/share/route.ts"),
    "utf8",
  );
  assert.match(source, /randomBytes\(24\)/);
  assert.match(source, /base64url/);
  assert.doesNotMatch(source, /withTenantRoute/);
});

test("shared estimate pages validate tokens and stay out of search", () => {
  const source = readFileSync(
    resolve(process.cwd(), "app/e/[token]/page.tsx"),
    "utf8",
  );
  assert.match(source, /A-Za-z0-9_-\]\{20,64\}/);
  assert.match(source, /index:\s*false/);
});

test("estimate email capture uses the dedicated rate limit", () => {
  const source = readFileSync(
    resolve(process.cwd(), "app/api/estimator/email/route.ts"),
    "utf8",
  );
  assert.match(source, /estimatorEmailShare/);
});

test("the estimator conversion seam preserves its campaign source", () => {
  const source = readFileSync(
    resolve(process.cwd(), "app/estimator/EstimatorClient.tsx"),
    "utf8",
  );
  assert.match(source, /from=estimator/);
});

test("the shared estimate panel stays byte-independent of growth wiring", () => {
  const source = readFileSync(
    resolve(process.cwd(), "components/AIEstimatePanel.tsx"),
    "utf8",
  );
  assert.doesNotMatch(source, /posthog/i);
  assert.doesNotMatch(source, /\/api\/estimator\//);
});
