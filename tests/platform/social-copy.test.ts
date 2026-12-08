import assert from "node:assert/strict";
import test from "node:test";
import {
  ensureCanonicalBlogPostUrl,
  prepareBlogTweetForPosting,
  prepareTweetForPosting,
} from "../../lib/social-copy";

const CANONICAL = "https://production-engine.com/blog/glm/day-rates";

test("copy already inside the limit is returned normalized and unflagged", () => {
  const prepared = prepareTweetForPosting("A short post about rates.");
  assert.equal(prepared.text, "A short post about rates.");
  assert.equal(prepared.wasShortened, false);
  assert.equal(prepared.message, undefined);
});

test("collapsing whitespace can bring copy under the limit, and still reports it", () => {
  const padded = `${"word ".repeat(60)}   \n\n   end`;
  const prepared = prepareTweetForPosting(padded);
  assert.ok(prepared.originalLength > 280);
  assert.ok(prepared.length <= 280);
  assert.equal(prepared.wasShortened, true);
  assert.ok(prepared.message?.includes("shortened"));
});

test("a trailing URL survives shortening whole", () => {
  const long = `${"detail ".repeat(60)}${CANONICAL}`;
  const prepared = prepareTweetForPosting(long);
  assert.ok(prepared.length <= 280, `got ${prepared.length}`);
  assert.ok(
    prepared.text.endsWith(CANONICAL),
    `the link must not be truncated into: ${prepared.text}`,
  );
});

test("shortening cuts on a word boundary, not mid-word", () => {
  const prepared = prepareTweetForPosting(
    "supercalifragilistic ".repeat(40),
  );
  assert.ok(prepared.length <= 280);
  const body = prepared.text.replace(/\.\.\.$/, "").trimEnd();
  assert.ok(
    body.split(" ").every((word) => word === "" || word === "supercalifragilistic"),
    `a word was split: ${prepared.text}`,
  );
});

test("a URL longer than the limit still yields copy within the limit", () => {
  const monsterUrl = `https://production-engine.com/blog/glm/${"x".repeat(400)}`;
  const prepared = prepareTweetForPosting(`Read this ${monsterUrl}`);
  assert.ok(prepared.length <= 280, `got ${prepared.length}`);
});

test("the limit is configurable and respected", () => {
  const prepared = prepareTweetForPosting("word ".repeat(40), 50);
  assert.ok(prepared.length <= 50, `got ${prepared.length}`);
});

test("ensureCanonicalBlogPostUrl appends the link when the copy has none", () => {
  const out = ensureCanonicalBlogPostUrl("New post on day rates.", CANONICAL);
  assert.equal(out, `New post on day rates. ${CANONICAL}`);
});

test("ensureCanonicalBlogPostUrl rewrites a link to the wrong post", () => {
  const out = ensureCanonicalBlogPostUrl(
    "New post: https://production-engine.com/blog/glm/old-slug now live.",
    CANONICAL,
  );
  assert.ok(out.includes(CANONICAL));
  assert.ok(!out.includes("old-slug"));
});

test("ensureCanonicalBlogPostUrl rewrites a bare-host or www link", () => {
  for (const written of [
    "production-engine.com",
    "www.production-engine.com/blog",
    "https://www.production-engine.com/",
  ]) {
    const out = ensureCanonicalBlogPostUrl(`Up now at ${written}`, CANONICAL);
    assert.equal(out, `Up now at ${CANONICAL}`, `failed for: ${written}`);
  }
});

test("ensureCanonicalBlogPostUrl leaves a third-party link alone", () => {
  const out = ensureCanonicalBlogPostUrl(
    "Referenced in https://example.com/report",
    CANONICAL,
  );
  assert.ok(out.includes("https://example.com/report"));
  assert.ok(out.endsWith(CANONICAL));
});

test("prepareBlogTweetForPosting links first, then fits", () => {
  const prepared = prepareBlogTweetForPosting("rates ".repeat(60), CANONICAL);
  assert.ok(prepared.length <= 280, `got ${prepared.length}`);
  assert.ok(
    prepared.text.endsWith(CANONICAL),
    "appending the link after fitting would push the post back over",
  );
});
