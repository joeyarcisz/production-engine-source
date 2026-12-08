import assert from "node:assert/strict";
import test from "node:test";

import { crewRatePages } from "@/lib/production-crew-rates";
import { handbookArticles, getRelatedHandbookArticles } from "@/lib/production-handbook";
import { incentivePages } from "@/lib/production-incentives";

const MIN_INBOUND = 3;

type Entry = { slug: string; related: string[] };

function inboundCounts(entries: Entry[]): Map<string, number> {
  const counts = new Map(entries.map((entry) => [entry.slug, 0]));
  for (const entry of entries) {
    for (const slug of new Set(entry.related)) {
      counts.set(slug, (counts.get(slug) ?? 0) + 1);
    }
  }
  return counts;
}

function checkGroup(label: string, entries: Entry[]) {
  test(`${label}: every related slug resolves and is not a self-link or duplicate`, () => {
    const slugs = new Set(entries.map((entry) => entry.slug));
    for (const entry of entries) {
      assert.equal(new Set(entry.related).size, entry.related.length, `${entry.slug} repeats a slug`);
      for (const slug of entry.related) {
        assert.ok(slugs.has(slug), `${entry.slug} relates to missing ${slug}`);
        assert.notEqual(slug, entry.slug, `${entry.slug} relates to itself`);
      }
    }
  });

  test(`${label}: every page is related from at least ${MIN_INBOUND} other pages`, () => {
    for (const [slug, count] of inboundCounts(entries)) {
      assert.ok(count >= MIN_INBOUND, `${slug} has ${count} inbound related links`);
    }
  });
}

checkGroup("crew rates", crewRatePages);
checkGroup("film incentives", incentivePages);
checkGroup(
  "handbook (via getRelatedHandbookArticles)",
  handbookArticles.map((article) => ({
    slug: article.slug,
    related: getRelatedHandbookArticles(article).map((other) => other.slug),
  })),
);

test("handbook: the cost guide is reached from at least three other articles", () => {
  const slug = "how-much-does-a-commercial-cost";
  const inbound = handbookArticles.filter(
    (article) =>
      article.slug !== slug &&
      getRelatedHandbookArticles(article).some((other) => other.slug === slug),
  );
  assert.ok(inbound.length >= MIN_INBOUND, `${inbound.length} inbound`);
});

test("crew rates: same-crew roles come first in each related list", () => {
  const byCrew = (slug: string) =>
    slug.replace("-day-rate", "").match(/grip/) ? "grip" : null;
  const grip = crewRatePages.find((page) => page.slug === "grip-day-rate");
  assert.ok(grip);
  assert.deepEqual(
    grip.related.map(byCrew),
    ["grip", "grip", "grip"],
    "grip page relates to the grip crew",
  );
});
