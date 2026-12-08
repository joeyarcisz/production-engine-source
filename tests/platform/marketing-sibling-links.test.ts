import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildSitemap } from "@/lib/marketing-sitemap";
import { MARKETPLACE_DOWNLOADS, downloadPagePath } from "@/lib/marketplace/downloads";
import { availableConnections, connectionPath } from "@/lib/marketplace/listings";
import { productionTemplatePages, templatePath } from "@/lib/production-templates";

// Pages that only the hub (or nothing) linked to get sibling links, so crawlers
// find and weigh them.

const read = (file: string) => readFileSync(file, "utf8");
const sitemapPaths = () =>
  new Set(buildSitemap().map((entry) => new URL(entry.url).pathname));

test("connection pages list every other connection", () => {
  const source = read("app/marketplace/[slug]/page.tsx");
  assert.match(source, /Other connections/);
  assert.match(source, /availableConnections\(\)\s*\.filter/);
  assert.match(source, /connectionPath\(other\.slug\)/);
  const paths = sitemapPaths();
  for (const listing of availableConnections()) {
    assert.ok(paths.has(connectionPath(listing.slug)), connectionPath(listing.slug));
  }
});

test("download pages link the other downloads", () => {
  const source = read("app/marketplace/downloads/[slug]/page.tsx");
  assert.match(source, /MARKETPLACE_DOWNLOADS\.filter/);
  assert.match(source, /downloadPagePath\(other\.slug\)/);
  const paths = sitemapPaths();
  for (const entry of MARKETPLACE_DOWNLOADS) {
    assert.ok(paths.has(downloadPagePath(entry.slug)), entry.slug);
  }
});

test("template pages link the other templates", () => {
  const source = read("app/production-resources/templates/[slug]/page.tsx");
  assert.match(source, /productionTemplatePages\s*\.filter/);
  assert.match(source, /templatePath\(other\.slug\)/);
  const paths = sitemapPaths();
  for (const page of productionTemplatePages) {
    assert.ok(paths.has(templatePath(page.slug)), page.slug);
  }
});

test("the footer links the demo page", () => {
  assert.match(read("components/marketing/SiteChrome.tsx"), /\["\/demo", "Book a demo"\]/);
  assert.ok(sitemapPaths().has("/demo"));
});

test("the estimator page links the cost article", () => {
  const target = "/production-resources/handbook/how-much-does-a-commercial-cost";
  const source = read("app/estimator/page.tsx");
  assert.ok(source.includes(target));
  assert.match(source, /How much does a commercial cost\?/);
  assert.ok(sitemapPaths().has(target));
});
