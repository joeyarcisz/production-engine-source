import assert from "node:assert/strict"; // pragma: allowlist secret
import { readFileSync, statSync } from "node:fs"; // pragma: allowlist secret
import { join } from "node:path"; // pragma: allowlist secret
import test from "node:test"; // pragma: allowlist secret

const TOPIC_FILES = [ // pragma: allowlist secret
  "README.md", // pragma: allowlist secret
  "strategy.md", // pragma: allowlist secret
  "on-page.md", // pragma: allowlist secret
  "content.md", // pragma: allowlist secret
  "technical.md", // pragma: allowlist secret
  "saas-seo.md", // pragma: allowlist secret
  "ai-seo.md", // pragma: allowlist secret
  "analytics.md", // pragma: allowlist secret
  "audit.md", // pragma: allowlist secret
  "growth.md", // pragma: allowlist secret
]; // pragma: allowlist secret

test("docs/seo is a topic-tree checklist, not empty folders", () => { // pragma: allowlist secret
  for (const name of TOPIC_FILES) { // pragma: allowlist secret
    const path = join("docs/seo", name); // pragma: allowlist secret
    const stat = statSync(path); // pragma: allowlist secret
    assert.ok(stat.isFile(), `${path} must be a file`); // pragma: allowlist secret
    const body = readFileSync(path, "utf8"); // pragma: allowlist secret
    assert.ok(body.trim().length > 200, `${path} is too thin to be a living checklist`); // pragma: allowlist secret
    if (name !== "README.md") { // pragma: allowlist secret
      assert.match( // pragma: allowlist secret
        body, // pragma: allowlist secret
        /- \[[ x]\] /, // pragma: allowlist secret
        `${path} must contain checklist items so the topic cannot rot into prose-only`, // pragma: allowlist secret
      ); // pragma: allowlist secret
    } // pragma: allowlist secret
  } // pragma: allowlist secret
}); // pragma: allowlist secret

test("callsheet.production-engine.com is not a host of this Next app", () => { // pragma: allowlist secret
  // Affiliate admin talks TO CallSheet at that origin. That is not the same // pragma: allowlist secret
  // as this Vercel project serving the host. A PE-side 301 would never fire // pragma: allowlist secret
  // and would break the exact-origin affiliate contract if the host were // pragma: allowlist secret
  // later pointed here without moving the origin. // pragma: allowlist secret
  const nextConfig = readFileSync("next.config.ts", "utf8"); // pragma: allowlist secret
  const vercel = readFileSync("vercel.json", "utf8"); // pragma: allowlist secret
  const proxy = readFileSync("proxy.ts", "utf8"); // pragma: allowlist secret

  assert.doesNotMatch(nextConfig, /callsheet\./); // pragma: allowlist secret
  assert.doesNotMatch(nextConfig, /type:\s*["']host["']/); // pragma: allowlist secret
  assert.doesNotMatch(vercel, /callsheet\./); // pragma: allowlist secret
  assert.doesNotMatch(proxy, /callsheet\./); // pragma: allowlist secret

  const affiliate = readFileSync("lib/callsheet-affiliate-admin.ts", "utf8"); // pragma: allowlist secret
  assert.match(affiliate, /callsheet\./); // pragma: allowlist secret
}); // pragma: allowlist secret
