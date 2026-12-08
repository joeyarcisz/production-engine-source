import assert from "node:assert/strict";
import test from "node:test";

import { buildSitemap } from "../../app/sitemap";
import { buildRobots } from "../../app/robots";

/**
 * A sitemap is a request to crawl. robots.txt is a refusal. The two files are
 * edited months apart by whoever is shipping the page in front of them, and
 * nothing has ever made them read each other.
 *
 * They had already drifted: the sitemap listed /estimator at priority 0.8
 * while robots.txt disallowed it unconditionally and app/estimator/page.tsx
 * set robots index:false follow:false, because it was then an unlisted beta
 * shared by hand. Three deliberate statements and one contradiction, and the
 * contradiction was the one addressed to Google. (/estimator has since become
 * a public page and all four now say "index it".)
 *
 * The cost is small but it is not zero: a disallowed URL in a sitemap is what
 * produces "Indexed, though blocked by robots.txt" in Search Console, which is
 * the state where a page you meant to keep private has a search result and no
 * description under it.
 *
 * This asserts the two files agree. It says nothing about which one is right,
 * because that is a decision per page, and it deliberately reads the built
 * output rather than the source text so a refactor of either file cannot
 * quietly opt out.
 */

function pathOf(url: string): string {
  return new URL(url).pathname;
}

/** The disallow list holds prefixes ("/api/") and exact paths ("/signup"). */
function isDisallowed(path: string, disallow: readonly string[]): boolean {
  return disallow.some((rule) =>
    rule.endsWith("/") ? path.startsWith(rule) : path === rule,
  );
}

test("no sitemap URL is a path robots.txt refuses to crawl", () => {
  const robots = buildRobots();
  const rules = Array.isArray(robots.rules) ? robots.rules[0] : robots.rules;
  const disallow = ([] as string[]).concat(rules?.disallow ?? []);

  // "/" is present whenever the marketing site is still gated, and it would
  // match every path. That is the gate doing its job, not a contradiction, so
  // the bare root rule is not what this test is about.
  const specific = disallow.filter((rule) => rule !== "/");

  const contradictions = buildSitemap()
    .map((entry) => pathOf(entry.url))
    .filter((path) => isDisallowed(path, specific));

  assert.deepEqual(
    contradictions,
    [],
    `app/sitemap.ts asks search engines to crawl paths that app/robots.ts ` +
      `refuses: ${contradictions.join(", ")}. Decide which file is right for ` +
      `each path and change that one. Leaving both is how a page nobody meant ` +
      `to publish ends up with a search result.`,
  );
});

test("the sitemap still lists the pages the marketing site is built on", () => {
  // Guards the lazy fix. Emptying the sitemap would satisfy the test above.
  const paths = buildSitemap().map((entry) => pathOf(entry.url));

  for (const required of ["/", "/pricing", "/production-resources"]) {
    assert.ok(
      paths.includes(required),
      `${required} is missing from the sitemap. If it was removed to settle a ` +
        `disagreement with robots.txt, the robots rule was the wrong side to keep.`,
    );
  }
});
