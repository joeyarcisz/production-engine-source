import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { buildRobots } from "../../app/robots";
import {
  MARKETING_INDEXABLE,
  buildPageMetadata,
  marketingRobots,
  tenantContentRobots,
} from "../../lib/seo";

/**
 * A workspace blog post is the customer's page, not ours.
 *
 * It shipped on the shared MARKETING_INDEXABLE gate, so a customer could write
 * a post, press publish, and have Production Engine serve
 * `noindex, nofollow` on it while robots.txt answered `Disallow: /` for the
 * same URL. Two independent refusals to index something the customer had
 * decided to publish, neither of which was their decision to make.
 *
 * The gate itself is correct and stays: it is about when OUR marketing and
 * legal pages enter search. These hold the line between the two, in both
 * directions, so flipping the gate later cannot re-entangle them.
 */

function read(path: string): string {
  return readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
}

const INDEX = "app/blog/[tenant]/page.tsx";
const POST = "app/blog/[tenant]/[slug]/page.tsx";

test("a customer's content is indexable whatever the marketing gate says", () => {
  assert.deepEqual(tenantContentRobots(), { index: true, follow: true });
});

test("the marketing gate still governs our own pages", () => {
  assert.deepEqual(marketingRobots(), {
    index: MARKETING_INDEXABLE,
    follow: MARKETING_INDEXABLE,
  });
});

test("both blog pages opt out of the marketing gate explicitly", () => {
  for (const path of [INDEX, POST]) {
    const code = read(path);
    assert.match(
      code,
      /robots: tenantContentRobots\(\)/,
      `${path} inherits marketingRobots() and will noindex a published post`,
    );
  }
});

test("robots.txt allows /blog/ whether or not the gate is open", () => {
  const rules = buildRobots().rules;
  const first = Array.isArray(rules) ? rules[0] : rules;
  const allow = ([] as string[]).concat(first?.allow ?? []);
  assert.ok(
    allow.includes("/blog/"),
    "Disallow: / covers /blog/, and a URL that is not crawled never has its page-level robots tag read",
  );
});

test("a share card for a post names the workspace, not the platform", () => {
  const meta = buildPageMetadata({
    title: "How we scope a two day shoot | Northwind Pictures",
    description: "What we ask before quoting.",
    path: "/blog/northwind/scoping-a-two-day-shoot",
    robots: tenantContentRobots(),
    siteName: "Northwind Pictures",
    article: { publishedTime: "2026-08-01" },
  });
  const og = meta.openGraph as {
    siteName?: string;
    type?: string;
    publishedTime?: string;
  };
  assert.equal(og.siteName, "Northwind Pictures");
  assert.equal(og.type, "article", "a post is a story with a date, not a site");
  assert.equal(og.publishedTime, "2026-08-01");
});

test("our own pages keep the platform name and the website type", () => {
  const meta = buildPageMetadata({
    title: "Pricing | Production Engine",
    description: "Plans.",
    path: "/pricing",
  });
  const og = meta.openGraph as { siteName?: string; type?: string };
  assert.equal(og.siteName, "Production Engine");
  assert.equal(og.type, "website");
});

test("the post carries BlogPosting structured data crediting the workspace", () => {
  const code = read(POST);
  assert.match(code, /application\/ld\+json/, "no structured data on the one page that earns it");
  assert.match(code, /"@type": "BlogPosting"/);
  assert.match(
    code,
    /author: \{ "@type": "Organization", name: tenant\.companyName \}/,
    "the author is the workspace; crediting Production Engine would claim their writing",
  );
  assert.match(
    code,
    /serializeJsonLd\(jsonLd\)/,
    "post titles are author supplied, so the JSON must not be able to close the script tag",
  );
});
