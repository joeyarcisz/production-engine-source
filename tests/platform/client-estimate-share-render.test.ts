/**
 * A client estimate link must never white-screen.
 *
 * `share.payload` is untyped JSON written by an AI generation path, and the
 * page used to cast it straight to a storage type. A missing `recommendedPath`,
 * an incomplete `paths` map, or a non-array `lineItems` threw a TypeError
 * PARTWAY THROUGH the streamed render, after the shell had already flushed.
 * A post-flush throw cannot become an error page: the flight stream aborts and
 * the browser is left with truncated HTML, which React reports as the
 * hydration-mismatch class and recovers from by rendering nothing. That is the
 * blank page a client saw on a link the producer had already sent.
 *
 * The fix has two halves that only work together, so both are pinned here:
 *
 *   a) the payload is read into VIEW types before any JSX touches it, so an
 *      unreadable one becomes a readable card instead of a truncated stream;
 *   b) generateMetadata and the page body share one cache()d lookup, and that
 *      lookup returns a status rather than rejecting. generateMetadata runs
 *      FIRST, so a Prisma failure there killed the route before the page body
 *      ran at all: hardening only (a) would have been dead code.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const SHARE_PAGE = "app/e/[token]/page.tsx";
const source = readFileSync(join(process.cwd(), SHARE_PAGE), "utf8");

test("the stored payload is never cast straight into JSX", () => {
  assert.doesNotMatch(
    source,
    /share\.payload as /,
    "casting untrusted JSON to a storage type is the defect itself",
  );
  assert.match(
    source,
    /function readEstimateView\(payload: unknown\)/,
    "the payload must be read defensively into a view type",
  );
  // Every scalar reader has to tolerate the wrong type rather than trusting it.
  for (const reader of ["readText", "readTextList", "readNumber", "readLineItems"]) {
    assert.match(source, new RegExp(`function ${reader}\\(`), `${reader} is missing`);
  }
  assert.match(
    source,
    /if \(!Array\.isArray\(value\)\) return \[\]/,
    "a non-array lineItems must degrade, not throw",
  );
});

test("shape decides which card renders, not a version marker", () => {
  assert.doesNotMatch(
    source,
    /version === 2/,
    "a three-path row that lost its version marker still has three paths; " +
      "routing on `version` sends it to the single-path reader and renders an empty estimate",
  );
  assert.match(source, /if \(isRecord\(payload\.paths\)\)/);
});

test("an unreadable payload becomes a card, decided before any JSX returns", () => {
  assert.match(source, /function UnreadableCard\(/);
  assert.match(source, /function UnavailableCard\(/);

  const body = source.slice(source.indexOf("export default async function SharedEstimatePage"));
  const readIndex = body.indexOf("readEstimateView(share.payload)");
  const returnIndex = body.indexOf("return (");
  assert.ok(readIndex > -1 && returnIndex > -1);
  assert.ok(
    readIndex < returnIndex,
    "the whole payload has to be read BEFORE the first JSX return; a throw " +
      "after the stream opens cannot be turned into an error page",
  );
});

test("one memoized lookup feeds both generateMetadata and the page, and it cannot reject", () => {
  assert.match(source, /const getShare = cache\(async \(token: string\): Promise<ShareLookup>/);
  assert.match(
    source,
    /catch \(error\) \{[\s\S]{0,200}return \{ status: "unavailable" \}/,
    "a Prisma failure must become a status, not a rejection out of generateMetadata",
  );
  assert.match(source, /lookup\.status === "ok"/, "generateMetadata reads the status union");
  assert.equal(
    (source.match(/prisma\.estimatorShare\.findUnique/g) ?? []).length,
    1,
    "exactly one lookup, or generateMetadata and the body can disagree",
  );
});

test("the view-count write is not a floating promise on the render path", () => {
  assert.match(source, /import \{ after \} from "next\/server"/);
  assert.match(
    source,
    /after\(async \(\) => \{[\s\S]{0,400}viewCount: \{ increment: 1 \}/,
    "an unawaited update during render races the response and can be torn down before it lands",
  );
});
