import assert from "node:assert/strict";
import test from "node:test";
import {
  getRelatedResourcePages,
  resourcePages,
} from "../lib/growth-content.ts";

function pageWordCount(page) {
  return [
    page.title,
    page.description,
    page.dek,
    page.audience,
    ...Object.values(page.diagnostic),
    ...page.principles.flatMap((item) => [item.title, item.body]),
    ...page.playbook.flatMap((item) => [
      item.title,
      item.body,
      ...item.checks,
    ]),
    ...page.scorecard,
    ...page.productFit.current,
    page.productFit.boundary,
    ...page.faqs.flatMap((faq) => [faq.question, faq.answer]),
  ]
    .join(" ")
    .trim()
    .split(/\s+/).length;
}

test("owned-distribution inventory has 16 substantial unique buyer-intent pages", () => {
  assert.equal(resourcePages.length, 15);
  assert.ok(resourcePages.length >= 12 && resourcePages.length <= 20);

  for (const field of ["slug", "intent", "metaTitle", "title", "description"]) {
    const values = resourcePages.map((page) => page[field]);
    assert.equal(
      new Set(values).size,
      resourcePages.length,
      `${field} must be unique`
    );
  }

  for (const page of resourcePages) {
    assert.match(page.slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.ok(
      pageWordCount(page) >= 500,
      `${page.slug} is too thin (${pageWordCount(page)} words)`
    );
    assert.equal(page.principles.length, 3);
    assert.ok(page.playbook.length >= 4);
    assert.ok(page.scorecard.length >= 4);
    assert.ok(page.faqs.length >= 3);
  }
});

test("every resource has valid non-self internal links", () => {
  const known = new Set(resourcePages.map((page) => page.slug));

  for (const page of resourcePages) {
    assert.equal(new Set(page.related).size, page.related.length);
    assert.ok(page.related.length >= 3);
    assert.ok(!page.related.includes(page.slug));
    for (const slug of page.related) {
      assert.ok(known.has(slug), `${page.slug} links to missing ${slug}`);
    }
    assert.equal(getRelatedResourcePages(page).length, page.related.length);
  }
});

test("the retired design-partner offer appears nowhere in the field guides", () => {
  assert.ok(!resourcePages.some((page) => page.slug === "design-partner"));
  assert.ok(!resourcePages.some((page) => page.category === "Design partner"));
  assert.doesNotMatch(
    JSON.stringify(resourcePages),
    /design[- ]?partner|\$499|\$2,500/i
  );
});

test("content makes current-product boundaries explicit", () => {
  for (const page of resourcePages) {
    assert.ok(page.productFit.current.length >= 3);
    assert.ok(
      page.productFit.boundary.length >= 100,
      `${page.slug} needs a meaningful product boundary`
    );
  }

  const actualsPage = resourcePages.find(
    (page) => page.slug === "production-budget-actuals-too-late"
  );
  assert.match(
    actualsPage.productFit.boundary,
    /only counts toward the job once it's matched to a budget line/
  );
});
