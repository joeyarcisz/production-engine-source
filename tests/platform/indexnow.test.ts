import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildSitemap } from "../../app/sitemap";
import { handbookArticles, handbookCanonical } from "@/lib/production-handbook";
import { productionTemplatePages, templateCanonical } from "@/lib/production-templates";
import { calculatorCanonical, calculatorPages } from "@/lib/production-calculators";
import { crewRateCanonical, crewRatePages } from "@/lib/production-crew-rates";
import { incentiveCanonical, incentivePages } from "@/lib/production-incentives";
import { resourcePages } from "@/lib/growth-content";
import {
  buildIndexNowPayload,
  buildIndexNowSitemapPayload,
  INDEXNOW_ENDPOINT,
  INDEXNOW_HOST,
  INDEXNOW_KEY,
  INDEXNOW_KEY_LOCATION,
  INDEXNOW_ORIGIN,
  intendedResourceUrls,
  shouldPingIndexNowAfterBuild,
  validateResourceUrls,
  validateSitemapUrls,
} from "@/lib/indexnow";

test("IndexNow proof file matches the protocol key at the production host root", () => {
  const proof = readFileSync(
    new URL(`../../public/${INDEXNOW_KEY}.txt`, import.meta.url),
    "utf8",
  ).trim();

  assert.equal(proof, INDEXNOW_KEY);
  assert.match(INDEXNOW_KEY, /^[A-Za-z0-9-]{8,128}$/);
  assert.equal(INDEXNOW_KEY_LOCATION, `${INDEXNOW_ORIGIN}/${INDEXNOW_KEY}.txt`);
});

test("IndexNow submits only the canonical field guides, handbook, template and calculator pages", () => {
  const urls = intendedResourceUrls();
  const payload = buildIndexNowPayload(urls);

  assert.equal(INDEXNOW_ENDPOINT, "https://api.indexnow.org/indexnow");
  const expectedCount =
    resourcePages.length +
    1 +
    handbookArticles.length +
    1 +
    productionTemplatePages.length +
    1 +
    calculatorPages.length +
    1 +
    crewRatePages.length +
    1 +
    incentivePages.length;
  assert.equal(urls.length, expectedCount);
  assert.equal(new Set(urls).size, expectedCount);
  assert.ok(urls.includes(`${INDEXNOW_ORIGIN}/production-resources/handbook`));
  for (const article of handbookArticles) {
    assert.ok(urls.includes(handbookCanonical(article.slug)));
  }
  assert.ok(urls.includes(`${INDEXNOW_ORIGIN}/production-resources/templates`));
  for (const page of productionTemplatePages) {
    assert.ok(urls.includes(templateCanonical(page.slug)));
    // The .xlsx download is a file with X-Robots-Tag: noindex, never a submitted page.
    assert.ok(!urls.includes(`${templateCanonical(page.slug)}/download`));
  }
  assert.ok(urls.includes(`${INDEXNOW_ORIGIN}/production-resources/calculators`));
  for (const page of calculatorPages) {
    assert.ok(urls.includes(calculatorCanonical(page.slug)));
  }
  assert.ok(urls.includes(`${INDEXNOW_ORIGIN}/production-resources/crew-rates`));
  for (const page of crewRatePages) {
    assert.ok(urls.includes(crewRateCanonical(page.slug)));
  }
  assert.ok(urls.includes(`${INDEXNOW_ORIGIN}/production-resources/film-incentives`));
  for (const page of incentivePages) {
    assert.ok(urls.includes(incentiveCanonical(page.slug)));
  }
  assert.ok(urls.every((url) => url.startsWith(`${INDEXNOW_ORIGIN}/production-resources/`)));
  assert.ok(!urls.includes(`${INDEXNOW_ORIGIN}/production-resources`));
  // Retired on 2026-09-24; the URL now redirects to /pricing.
  assert.ok(!urls.includes(`${INDEXNOW_ORIGIN}/production-resources/design-partner`));
  assert.deepEqual(payload, {
    host: INDEXNOW_HOST,
    key: INDEXNOW_KEY,
    keyLocation: INDEXNOW_KEY_LOCATION,
    urlList: urls,
  });
});

test("IndexNow rejects foreign, private, tracking, hub, and duplicate URLs", () => {
  const invalidCases = [
    ["https://example.com/production-resources/estimating"],
    [`${INDEXNOW_ORIGIN}/api/private`],
    [`${INDEXNOW_ORIGIN}/production-resources/estimating?utm_source=test`],
    [`${INDEXNOW_ORIGIN}/production-resources`],
    [`${INDEXNOW_ORIGIN}/production-resources/estimating`, `${INDEXNOW_ORIGIN}/production-resources/estimating`],
  ];

  for (const urls of invalidCases) {
    assert.throws(() => validateResourceUrls(urls));
  }
});

test("IndexNow sitemap ping uses the marketing sitemap and skips preview builds", () => {
  const urls = buildSitemap().map((entry) => entry.url);
  const payload = buildIndexNowSitemapPayload(urls);

  assert.ok(urls.length > 15);
  assert.ok(urls.includes(INDEXNOW_ORIGIN));
  assert.ok(urls.includes(`${INDEXNOW_ORIGIN}/pricing`));
  assert.ok(urls.includes(`${INDEXNOW_ORIGIN}/features`));
  assert.deepEqual(payload, {
    host: INDEXNOW_HOST,
    key: INDEXNOW_KEY,
    keyLocation: INDEXNOW_KEY_LOCATION,
    urlList: urls,
  });
  assert.equal(shouldPingIndexNowAfterBuild({}), false);
  assert.equal(
    shouldPingIndexNowAfterBuild({
      VERCEL: "1",
      VERCEL_ENV: "preview",
      VERCEL_URL: "preview.example.vercel.app",
    }),
    false,
  );
  assert.equal(
    shouldPingIndexNowAfterBuild({ VERCEL: "1", VERCEL_ENV: "production" }), // pragma: allowlist secret
    false,
  );
  assert.equal(
    shouldPingIndexNowAfterBuild({
      VERCEL_ENV: "production", // pragma: allowlist secret
      VERCEL_URL: "example.vercel.app",
    }),
    false,
  );
  assert.equal(
    shouldPingIndexNowAfterBuild({
      VERCEL: "1",
      VERCEL_ENV: "production", // pragma: allowlist secret
      VERCEL_URL: "example.vercel.app",
    }),
    true,
  );
});

test("IndexNow sitemap ping rejects private, foreign, and tracking URLs", () => {
  const invalidCases = [
    ["https://example.com/pricing"],
    [`${INDEXNOW_ORIGIN}/api/private`],
    [`${INDEXNOW_ORIGIN}/app/estimates`],
    [`${INDEXNOW_ORIGIN}/pricing?utm_source=test`],
    [`${INDEXNOW_ORIGIN}/pricing`, `${INDEXNOW_ORIGIN}/pricing`],
  ];

  for (const urls of invalidCases) {
    assert.throws(() => validateSitemapUrls(urls));
  }
});

test("production vercel-build pings IndexNow without a secret", () => { // pragma: allowlist secret
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
    scripts: Record<string, string>;
  };
  assert.match(pkg.scripts["indexnow:ping"], /ping-indexnow-after-build/);
  const vercel = readFileSync("vercel.json", "utf8");
  assert.match(vercel, /"buildCommand": "npm run vercel-build && npm run indexnow:ping"/);

  const script = readFileSync("scripts/ping-indexnow-after-build.ts", "utf8");
  assert.match(script, /buildSitemap/);
  assert.match(script, /INDEXNOW_ENDPOINT|api\.indexnow\.org/);
  assert.doesNotMatch(script, /INDEXNOW_SECRET|INDEXNOW_API_KEY/);
  assert.doesNotMatch(script, /process\.env\.[A-Z0-9_]*SECRET/);
});
