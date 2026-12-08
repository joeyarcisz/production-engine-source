import assert from "node:assert/strict"; // pragma: allowlist secret
import { readFileSync } from "node:fs"; // pragma: allowlist secret
import test from "node:test"; // pragma: allowlist secret
import { // pragma: allowlist secret
  CALLSHEET_BOUNDARY, // pragma: allowlist secret
  CALLSHEET_CANONICAL_URL, // pragma: allowlist secret
  ENTITY_DESCRIPTION, // pragma: allowlist secret
  STUDIO_PRODUCTS, // pragma: allowlist secret
  STUDIOBINDER_BOUNDARY, // pragma: allowlist secret
} from "@/lib/entity"; // pragma: allowlist secret
import { SITE_URL } from "@/lib/seo"; // pragma: allowlist secret
import { buildLlmsTxt, KEY_PUBLIC_PAGES } from "@/lib/llms-txt"; // pragma: allowlist secret
import { buildSitemap } from "@/lib/marketing-sitemap"; // pragma: allowlist secret

test("/llms.txt states the studio entity, products, and the two boundaries", () => { // pragma: allowlist secret
  const body = buildLlmsTxt(); // pragma: allowlist secret
  assert.match(body, new RegExp(`^# Production Engine`, "m")); // pragma: allowlist secret
  assert.match(body, new RegExp(ENTITY_DESCRIPTION)); // pragma: allowlist secret
  assert.match(body, /PE OS/); // pragma: allowlist secret
  assert.match(body, /CallSheet/); // pragma: allowlist secret
  assert.match(body, /GLM Rentals/); // pragma: allowlist secret
  assert.match(body, /DP Career Coach/); // pragma: allowlist secret
  assert.ok(body.includes(CALLSHEET_CANONICAL_URL)); // pragma: allowlist secret
  assert.match(body, new RegExp(CALLSHEET_BOUNDARY)); // pragma: allowlist secret
  assert.match(body, /StudioBinder owns breakdown, stripboard, and sides/); // pragma: allowlist secret
  assert.match(body, new RegExp(STUDIOBINDER_BOUNDARY)); // pragma: allowlist secret
  assert.doesNotMatch(body, /best call sheet/i); // pragma: allowlist secret
  assert.doesNotMatch(body, /pragma: allowlist secret/); // pragma: allowlist secret
  assert.doesNotMatch(body, /\b\d+% of (users|crews|producers)\b/); // pragma: allowlist secret
}); // pragma: allowlist secret

test("products without an official URL are named and not given a fake one", () => { // pragma: allowlist secret
  const unnamed = STUDIO_PRODUCTS.filter((product) => product.url === null); // pragma: allowlist secret
  assert.deepEqual( // pragma: allowlist secret
    unnamed.map((product) => product.name), // pragma: allowlist secret
    ["GLM Rentals", "DP Career Coach"], // pragma: allowlist secret
  ); // pragma: allowlist secret
  const body = buildLlmsTxt(); // pragma: allowlist secret
  for (const product of unnamed) { // pragma: allowlist secret
    const line = body // pragma: allowlist secret
      .split("\n") // pragma: allowlist secret
      .find((row) => row.startsWith(`- ${product.name}`)); // pragma: allowlist secret
    assert.ok(line, `${product.name} missing from /llms.txt`); // pragma: allowlist secret
    assert.doesNotMatch(line, /https?:\/\//); // pragma: allowlist secret
  } // pragma: allowlist secret
}); // pragma: allowlist secret

test("the route file serves the builder, not a second copy of the text", () => { // pragma: allowlist secret
  const source = readFileSync("app/llms.txt/route.ts", "utf8"); // pragma: allowlist secret
  assert.match(source, /buildLlmsTxt/); // pragma: allowlist secret
  assert.match(source, /text\/plain/); // pragma: allowlist secret
  assert.doesNotMatch(source, /Production Engine is the software studio/); // pragma: allowlist secret
}); // pragma: allowlist secret

test("/llms.txt lists key pages and stays free of assistant-product names", () => { // pragma: allowlist secret
  const body = buildLlmsTxt(); // pragma: allowlist secret
  assert.match(body, /^## Pages$/m); // pragma: allowlist secret
  assert.ok(KEY_PUBLIC_PAGES.includes("/")); // pragma: allowlist secret
  assert.ok(KEY_PUBLIC_PAGES.includes("/features")); // pragma: allowlist secret
  assert.ok(KEY_PUBLIC_PAGES.includes("/pricing")); // pragma: allowlist secret
  for (const path of KEY_PUBLIC_PAGES) { // pragma: allowlist secret
    const url = path === "/" ? SITE_URL : `${SITE_URL}${path}`; // pragma: allowlist secret
    assert.ok(body.includes(url), `${url} missing from /llms.txt`); // pragma: allowlist secret
  } // pragma: allowlist secret
  assert.doesNotMatch(body, /\bAI\b/); // pragma: allowlist secret
  // URLs are slugs, not prose: /marketplace/claude-and-chatgpt is a real page.
  const prose = body.replace(/https?:\/\/\S+/g, ""); // pragma: allowlist secret
  assert.doesNotMatch(prose, /Claude|ChatGPT|OpenAI/i); // pragma: allowlist secret
  assert.doesNotMatch(body, /\u2014/); // pragma: allowlist secret
}); // pragma: allowlist secret

test("/llms.txt lists every URL in the sitemap and contains no em dash", () => { // pragma: allowlist secret
  const body = buildLlmsTxt(); // pragma: allowlist secret
  const sitemap = buildSitemap(); // pragma: allowlist secret
  assert.ok(sitemap.length > 0); // pragma: allowlist secret
  for (const entry of sitemap) { // pragma: allowlist secret
    assert.ok(body.includes(entry.url), `${entry.url} is in the sitemap but missing from /llms.txt`); // pragma: allowlist secret
  } // pragma: allowlist secret
  assert.doesNotMatch(body, /\u2014/); // pragma: allowlist secret
  assert.equal(buildLlmsTxt(), body); // pragma: allowlist secret
}); // pragma: allowlist secret
