import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { getRelatedPosts, rankRelatedPosts } from "@/lib/blog-related";
import type { PublicBlogPostMeta } from "@/lib/blog";

/**
 * Every post page was a dead end: it ended at the tag list, and the only way
 * onward was the nav link back to the index.
 *
 * `now` is passed explicitly in every test here. The donor reads Date.now()
 * inside its loop and calls itself deterministic; it is not, and a test that
 * did not pin the clock would start failing the day its fixtures aged past the
 * recency window.
 */

const NOW = Date.parse("2026-08-11T00:00:00Z");

function post(over: Partial<PublicBlogPostMeta>): PublicBlogPostMeta {
  return {
    slug: "a-post",
    title: "A post",
    date: "2026-08-01",
    excerpt: "",
    category: "Production",
    tags: [],
    socialImage: null,
    ...over,
  };
}

test("a post does not recommend itself", () => {
  const self = post({ slug: "self" });
  assert.deepEqual(getRelatedPosts(self, [self], 3, NOW), []);
});

test("shared tags outrank a shared category", () => {
  const current = post({ slug: "current", category: "Gear", tags: ["lighting", "night"] });
  const catalog = [
    post({ slug: "same-category", category: "Gear", date: "2020-01-01" }),
    post({ slug: "two-tags", category: "Clients", tags: ["Lighting", "NIGHT"], date: "2020-01-01" }),
  ];
  const ranked = rankRelatedPosts(current, catalog, 3, NOW);
  assert.equal(ranked[0].post.slug, "two-tags", "two shared tags is 6, a category is 5");
  assert.deepEqual(ranked[0].reasons, ["2 shared tags"]);
});

test("tag matching ignores case and surrounding space", () => {
  const current = post({ slug: "current", category: "X", tags: ["  Night Exterior "] });
  const catalog = [post({ slug: "other", category: "Y", tags: ["night exterior"], date: "2020-01-01" })];
  assert.equal(rankRelatedPosts(current, catalog, 3, NOW)[0].score, 3);
});

test("a recent post gets a bump, an old one does not", () => {
  const current = post({ slug: "current", category: "X" });
  const recent = post({ slug: "recent", category: "Y", date: "2026-08-01" });
  const old = post({ slug: "old", category: "Y", date: "2020-01-01" });
  const ranked = rankRelatedPosts(current, [recent, old], 3, NOW);
  const byslug = Object.fromEntries(ranked.map((r) => [r.post.slug, r]));
  assert.equal(byslug.recent.score, 1);
  assert.ok(byslug.recent.reasons.includes("recent"));
  // The old post scores nothing on merit and only appears as a filler.
  assert.equal(byslug.old.score, 0);
  assert.deepEqual(byslug.old.reasons, ["newest remaining"]);
});

test("a blog with nothing topical in common still sends the reader somewhere", () => {
  const current = post({ slug: "current", category: "X", tags: ["unique"] });
  const catalog = [
    post({ slug: "older", category: "Y", date: "2019-01-01" }),
    post({ slug: "newer", category: "Z", date: "2020-01-01" }),
  ];
  const related = getRelatedPosts(current, catalog, 3, NOW);
  assert.deepEqual(related.map((p) => p.slug), ["newer", "older"]);
});

test("the limit is honoured", () => {
  const current = post({ slug: "current" });
  const catalog = Array.from({ length: 9 }, (_, i) =>
    post({ slug: `p${i}`, date: `2026-0${(i % 8) + 1}-01` }),
  );
  assert.equal(getRelatedPosts(current, catalog, 3, NOW).length, 3);
});

test("the same catalog and clock always rank the same way", () => {
  const current = post({ slug: "current", category: "X", tags: ["a"] });
  // Every post here ties on score, so only the tiebreakers decide the order.
  const catalog = [
    post({ slug: "zulu", category: "Q", date: "2026-08-01" }),
    post({ slug: "alpha", category: "Q", date: "2026-08-01" }),
    post({ slug: "mike", category: "Q", date: "2026-08-01" }),
  ];
  const once = getRelatedPosts(current, catalog, 3, NOW).map((p) => p.slug);
  const again = getRelatedPosts(current, [...catalog].reverse(), 3, NOW).map((p) => p.slug);
  assert.deepEqual(once, ["alpha", "mike", "zulu"]);
  assert.deepEqual(again, once, "catalog order must not change the ranking");
});

test("dates are read as UTC, not as the server's local day", () => {
  // A bare "2026-08-01T00:00:00" is local time. West of Greenwich that is the
  // 31st, which shifts both the recency window and the date tiebreaker.
  const current = post({ slug: "current", category: "X" });
  const boundary = post({ slug: "boundary", category: "Y", date: "2026-06-12" });
  // 60 days before NOW exactly. Read as UTC this is 60.0 days old and outside
  // the window; read as local time west of UTC it would fall inside.
  assert.equal(rankRelatedPosts(current, [boundary], 3, NOW)[0].score, 0);
});

test("the post page renders the module rather than only computing it", () => {
  const page = readFileSync("app/blog/[tenant]/[slug]/page.tsx", "utf8");
  assert.match(page, /getRelatedPosts\(/);
  assert.match(page, /related\.map\(/, "computed and never rendered is still a dead end");
  assert.match(page, /related\.length > 0/, "a one-post blog gets no empty module");
});
