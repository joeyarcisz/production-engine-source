import assert from "node:assert/strict";
import test from "node:test";
import { buildRobots } from "../app/robots.ts";
import { buildSitemap } from "../app/sitemap.ts";
import { MARKETING_INDEXABLE } from "../lib/seo.ts";
import {
  HANDBOOK_BASE_PATH,
  handbookArticles,
  handbookCanonical,
} from "../lib/production-handbook/index.ts";
import {
  TEMPLATES_BASE_PATH,
  productionTemplatePages,
  templateCanonical,
} from "../lib/production-templates/index.ts";
import { CALCULATORS_BASE_PATH } from "../lib/production-calculators/index.ts";
import { CREW_RATES_BASE_PATH } from "../lib/production-crew-rates/index.ts";
import { FILM_INCENTIVES_BASE_PATH } from "../lib/production-incentives/index.ts";
import {
  RESOURCE_BASE_PATH,
  resourcePages,
} from "../lib/growth-content.ts";

test("sitemap exposes the hub and all buyer-intent pages exactly once", () => {
  const entries = buildSitemap();
  const urls = entries.map((entry) => entry.url);

  assert.equal(new Set(urls).size, urls.length);
  assert.ok(urls.includes("https://production-engine.com"));
  assert.ok(
    urls.includes("https://production-engine.com/production-resources")
  );

  // The handbook, the templates, the calculators, the crew rates and the film
  // incentives live under /production-resources too and have their own tests,
  // so they are left out of this count.
  const ownSections = [
    HANDBOOK_BASE_PATH,
    TEMPLATES_BASE_PATH,
    CALCULATORS_BASE_PATH,
    CREW_RATES_BASE_PATH,
    FILM_INCENTIVES_BASE_PATH,
  ].map(
    (base) => `https://production-engine.com${base}`
  );
  const resourceUrls = urls.filter(
    (url) =>
      url.startsWith("https://production-engine.com/production-resources/") &&
      !ownSections.some(
        (prefix) => url === prefix || url.startsWith(`${prefix}/`)
      )
  );
  assert.equal(resourceUrls.length, resourcePages.length);
  for (const page of resourcePages) {
    assert.ok(
      resourceUrls.includes(
        `https://production-engine.com${RESOURCE_BASE_PATH}/${page.slug}`
      )
    );
  }
});

test("sitemap lists the handbook hub and every handbook article", () => {
  const urls = buildSitemap().map((entry) => entry.url);
  assert.ok(urls.includes(`https://production-engine.com${HANDBOOK_BASE_PATH}`));
  for (const article of handbookArticles) {
    assert.ok(urls.includes(handbookCanonical(article.slug)));
  }
});

test("sitemap lists the templates hub and every template page, but no downloads", () => {
  const urls = buildSitemap().map((entry) => entry.url);
  const prefix = `https://production-engine.com${TEMPLATES_BASE_PATH}`;
  assert.ok(urls.includes(prefix));
  for (const page of productionTemplatePages) {
    assert.ok(urls.includes(templateCanonical(page.slug)));
  }
  const templateUrls = urls.filter((url) => url === prefix || url.startsWith(`${prefix}/`));
  assert.equal(templateUrls.length, 1 + productionTemplatePages.length);
  assert.ok(templateUrls.every((url) => !url.endsWith("/download")));
});

test("robots allows acquisition pages and blocks private workflow surfaces", () => {
  const config = buildRobots();
  assert.equal(
    config.sitemap,
    "https://production-engine.com/sitemap.xml"
  );
  // buildRobots branches on MARKETING_INDEXABLE, so pinning one branch makes
  // this test a lie on the other side of the launch switch. It pinned the
  // flag-on branch and went red the day the owner gated the marketing site,
  // and nothing noticed because this file was outside the test glob.
  // /production-resources is indexed unconditionally; "/" is allowed only
  // once the gate opens, and is refused outright while it is shut.
  assert.ok(config.rules.allow.includes("/production-resources/"));
  assert.equal(config.rules.allow.includes("/"), MARKETING_INDEXABLE);
  assert.equal(config.rules.disallow.includes("/"), !MARKETING_INDEXABLE);
  for (const blocked of [
    "/api/",
    "/app/",
    "/estimate/",
    "/sign-in/",
    "/sign-up/",
  ]) {
    assert.ok(config.rules.disallow.includes(blocked));
  }
  // /estimator is a public page of sample estimates (PR #1087) and is listed in
  // the sitemap, so robots must not block it. Token share links under
  // /estimate/ stay blocked above.
  assert.ok(!config.rules.disallow.includes("/estimator"));
});
