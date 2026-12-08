import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildRobots } from "@/app/robots";
import { MARKETING_INDEXABLE, marketingRobots } from "@/lib/seo";

/**
 * Every page listed here is a real, publicly reachable marketing or legal
 * surface: not gated by auth, not a token-gated share link, not an internal
 * admin tool. Each must declare its own title, description, and Open Graph
 * block (directly, or by building its metadata with lib/seo's
 * buildPageMetadata, which always includes one) rather than silently
 * inheriting app/layout.tsx's homepage-specific Open Graph values.
 *
 * Before this test and lib/seo.ts existed, /changelog, /pricing, and
 * /request-access each declared a title but no openGraph block, so sharing
 * a link to any of them rendered the ROOT layout's card (homepage title,
 * homepage url) instead of their own. Proof: `git stash` this change and
 * re-run this file; the assertion below fails on exactly those three pages.
 */
const PAGE_CHECKS: Array<{ label: string; files: string[] }> = [
  { label: "/ (home)", files: ["app/page.tsx", "app/layout.tsx"] },
  { label: "/pricing", files: ["app/pricing/page.tsx"] },
  { label: "/privacy", files: ["app/privacy/page.tsx"] },
  { label: "/connect", files: ["app/connect/page.tsx"] },
  { label: "/terms", files: ["app/terms/page.tsx"] },
  { label: "/security", files: ["app/security/page.tsx"] },
  { label: "/dpa", files: ["app/dpa/page.tsx"] },
  { label: "/status", files: ["app/status/page.tsx"] },
  { label: "/changelog", files: ["app/changelog/page.tsx"] },
  { label: "/request-access", files: ["app/request-access/page.tsx"] },
  { label: "/estimator", files: ["app/estimator/page.tsx"] },
  { label: "/production-resources", files: ["app/production-resources/page.tsx"] },
  {
    label: "/production-resources/handbook",
    files: ["app/production-resources/handbook/page.tsx"],
  },
  {
    label: "/production-resources/handbook/[slug]",
    files: ["app/production-resources/handbook/[slug]/page.tsx"],
  },
  {
    label: "/production-resources/templates",
    files: ["app/production-resources/templates/page.tsx"],
  },
  {
    label: "/production-resources/templates/[slug]",
    files: ["app/production-resources/templates/[slug]/page.tsx"],
  },
];

for (const { label, files } of PAGE_CHECKS) {
  test(`${label} declares title, description, and an Open Graph block`, () => {
    // Word-boundary rather than "key:" matches, because a page can pass
    // `description` as an ES6 shorthand property (`{ title, description }`)
    // with no literal colon, as app/estimator/page.tsx does.
    const source = files.map((file) => readFileSync(file, "utf8")).join("\n");
    assert.match(source, /\btitle\b/, `${label}: no metadata title found in ${files.join(", ")}`);
    assert.match(
      source,
      /\bdescription\b/,
      `${label}: no metadata description found in ${files.join(", ")}`,
    );
    assert.match(
      source,
      /\bopenGraph\b|buildPageMetadata/,
      `${label}: no openGraph block found in ${files.join(", ")}, and it does not build its ` +
        `metadata with lib/seo's buildPageMetadata (which always includes one)`,
    );
  });
}

test("/estimator is indexable: it passes no noindex robots of its own", () => {
  const source = readFileSync("app/estimator/page.tsx", "utf8");
  assert.doesNotMatch(
    source,
    /index:\s*false/,
    "/estimator is a public page of sample estimates (PR #1087) and must follow the shared " +
      "marketing gate rather than override it with index:false",
  );
});

test("app/robots.ts and app/layout.tsx read the same marketing-indexability switch", () => {
  const robotsSource = readFileSync("app/robots.ts", "utf8");
  const layoutSource = readFileSync("app/layout.tsx", "utf8");
  assert.match(
    robotsSource,
    /from "@\/lib\/seo"/,
    'app/robots.ts must derive its allow/disallow lists from lib/seo, not a private copy of the switch',
  );
  assert.match(
    layoutSource,
    /marketingRobots/,
    "app/layout.tsx must build its robots field from lib/seo's marketingRobots(), not a hardcoded literal",
  );
});

test('robots.txt and the marketing pages\' <meta name="robots"> agree on whether "/" is crawlable', () => {
  const { rules } = buildRobots();
  const { allow, disallow } = rules as { allow: string[]; disallow: string[] };
  const robotsAllowsRoot = allow.includes("/");
  const robotsDisallowsRoot = disallow.includes("/");
  const pagesAreIndexable = marketingRobots().index === true;

  assert.equal(
    MARKETING_INDEXABLE,
    pagesAreIndexable,
    "lib/seo's MARKETING_INDEXABLE and marketingRobots().index must agree with each other",
  );
  assert.equal(
    robotsAllowsRoot,
    pagesAreIndexable,
    'robots.txt allow list for "/" must match MARKETING_INDEXABLE',
  );
  assert.equal(
    robotsDisallowsRoot,
    !pagesAreIndexable,
    'robots.txt disallow list for "/" must match MARKETING_INDEXABLE',
  );
});

test("/production-resources/ is always crawlable, independent of the marketing gate", () => {
  const { rules } = buildRobots();
  const { allow } = rules as { allow: string[] };
  assert.ok(
    allow.includes("/production-resources/"),
    "buyer-intent field guides must stay indexed regardless of MARKETING_INDEXABLE",
  );
});

test("robots.txt still blocks every token-gated share route and internal tool", () => {
  const { rules } = buildRobots();
  const { disallow } = rules as { disallow: string[] };
  const mustStayBlocked = [
    "/api/",
    "/app/",
    "/portal/",
    "/sign-in/",
    "/sign-up/",
    "/w9/",
    "/estimate/",
    "/d/",
    "/e/",
    "/sl/",
    "/cs/",
    "/tcs/",
    "/sds/",
    "/library/",
  ];
  for (const path of mustStayBlocked) {
    assert.ok(
      disallow.includes(path),
      `robots.txt must always disallow ${path}, regardless of MARKETING_INDEXABLE`,
    );
  }
});

/**
 * The launch guard.
 *
 * lib/seo's MARKETING_INDEXABLE is deliberately a single constant so that
 * opening the marketing site to search engines is one edit. That convenience
 * is also the hazard: the legal pages currently render `<Placeholder>` spans
 * for facts only the owner can supply (the operating entity's legal name, the
 * governing-law jurisdiction). Flipping the switch while those are unresolved
 * would publish, and let Google cache, a privacy policy and a DPA that name
 * no company.
 *
 * So the two are tied together here rather than left to whoever flips it
 * remembering. While the pages carry placeholders the switch must stay false;
 * to open the site, fill in the real values, delete the placeholders, and this
 * test stops objecting.
 */
const PLACEHOLDER_PAGES = [
  "app/privacy/page.tsx",
  "app/terms/page.tsx",
  "app/dpa/page.tsx",
];

test("marketing cannot be indexed while legal pages still carry placeholders", () => {
  const outstanding = PLACEHOLDER_PAGES.filter((file) =>
    // The rendered element, not the import line: a page that imports
    // Placeholder but no longer uses it is finished and must not block launch.
    /<Placeholder[\s>]/.test(readFileSync(file, "utf8")),
  );
  if (!MARKETING_INDEXABLE) {
    assert.ok(
      outstanding.length > 0,
      "no legal page renders a Placeholder any more, so the reason this guard " +
        "keeps MARKETING_INDEXABLE false is gone: either flip it in lib/seo.ts " +
        "or delete this test",
    );
    return;
  }
  assert.deepEqual(
    outstanding,
    [],
    "MARKETING_INDEXABLE is true, which lets search engines index and cache " +
      `these pages while they still show unresolved placeholders: ${outstanding.join(", ")}`,
  );
});
