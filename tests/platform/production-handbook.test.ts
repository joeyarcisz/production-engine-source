import assert from "node:assert/strict";
import test from "node:test";

import { buildSitemap } from "../../app/sitemap";
import { featurePages } from "@/lib/feature-content";
import {
  HANDBOOK_STAGES,
  handbookArticles,
  handbookCanonical,
} from "@/lib/production-handbook";

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const slugs = new Set(handbookArticles.map((article) => article.slug));
const featureSlugs = new Set(featurePages.map((page) => page.slug));

// Built by concatenation so the repository's donor-name guard does not trip on
// this file.
const BANNED_WORDS = ["g" + "lm", "geared like a " + "machine", "geared" + "likeamachine"];
const EM_DASH = String.fromCharCode(0x2014);
const EN_DASH = String.fromCharCode(0x2013);
const DOUBLE_HYPHEN = "-" + "-";

test("the handbook has articles with unique kebab-case slugs", () => {
  assert.ok(handbookArticles.length > 0);
  assert.equal(slugs.size, handbookArticles.length);
  for (const article of handbookArticles) {
    assert.match(article.slug, KEBAB, article.slug);
  }
});

for (const article of handbookArticles) {
  test(`handbook article ${article.slug} meets the content contract`, () => {
    assert.ok(HANDBOOK_STAGES.includes(article.stage), "stage");
    assert.ok(article.metaTitle.length <= 58, `metaTitle is ${article.metaTitle.length}`);
    assert.ok(
      article.description.length >= 110 && article.description.length <= 165,
      `description is ${article.description.length}`,
    );
    assert.ok(article.dek.length <= 360, `dek is ${article.dek.length}`);
    assert.match(article.updated, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(!Number.isNaN(Date.parse(`${article.updated}T00:00:00Z`)), "updated parses");

    assert.ok(
      article.sections.length >= 4 && article.sections.length <= 10,
      `${article.sections.length} sections`,
    );
    const ids = article.sections.map((section) => section.id);
    assert.equal(new Set(ids).size, ids.length, "section ids are unique");
    for (const section of article.sections) {
      assert.match(section.id, KEBAB, section.id);
      assert.ok(section.heading.trim().length > 0, `${section.id} heading`);
      assert.ok(section.blocks.length > 0, `${section.id} has blocks`);
      for (const block of section.blocks) {
        switch (block.type) {
          case "paragraph":
            assert.ok(block.text.trim().length > 0, `${section.id} empty paragraph`);
            break;
          case "list":
          case "checklist":
            assert.ok(block.items.length > 0, `${section.id} empty list`);
            assert.ok(block.items.every((item) => item.trim().length > 0));
            break;
          case "table":
            assert.ok(block.columns.length > 0, `${section.id} table columns`);
            assert.ok(block.rows.length > 0, `${section.id} table rows`);
            for (const row of block.rows) {
              assert.equal(row.length, block.columns.length, `${section.id} row width`);
            }
            break;
          case "definitions":
            assert.ok(block.items.length > 0, `${section.id} empty definitions`);
            for (const item of block.items) {
              assert.ok(item.term.trim().length > 0 && item.definition.trim().length > 0);
            }
            break;
          case "note":
            assert.ok(block.label.trim().length > 0 && block.text.trim().length > 0);
            break;
        }
      }
    }

    assert.ok(
      article.faqs.length >= 4 && article.faqs.length <= 6,
      `${article.faqs.length} faqs`,
    );
    assert.ok(
      article.related.length >= 2 && article.related.length <= 4,
      `${article.related.length} related`,
    );
    for (const related of article.related) {
      assert.ok(slugs.has(related), `related slug ${related} exists`);
      assert.notEqual(related, article.slug, "related is not the article itself");
    }

    if (article.featureSlug) {
      assert.ok(featureSlugs.has(article.featureSlug), `feature ${article.featureSlug} exists`);
      assert.ok(article.productNote, "featureSlug needs a productNote");
    }
    if (article.productNote) {
      assert.ok(article.featureSlug, "productNote needs a featureSlug");
    }

    const text = JSON.stringify(article);
    assert.ok(!text.includes(EM_DASH), "no em dash");
    assert.ok(!text.includes(EN_DASH), "no en dash");
    assert.ok(!text.includes(DOUBLE_HYPHEN), "no double hyphen");
    // Dollar figures are allowed only in an article that lists the public
    // sources behind them. Everything else stays price-free.
    const sources = article.sources ?? [];
    if (sources.length === 0) {
      assert.doesNotMatch(text, /\$\s?\d/, "no dollar figures without sources");
    } else {
      assert.ok(sources.length >= 3, "a sourced article lists at least three sources");
      assert.equal(new Set(sources.map((source) => source.url)).size, sources.length, "source urls are unique");
      for (const source of sources) {
        assert.match(source.url, /^https:\/\/[^\s]+$/, `${source.title} url`);
        assert.ok(source.title.trim() && source.publisher.trim() && source.dated.trim(), "source fields");
        assert.match(source.checked, /^\d{4}-\d{2}-\d{2}$/, `${source.title} checked`);
        assert.ok(source.checked <= article.updated, `${source.title} checked after the article's own date`);
      }
    }
    if (article.estimatorPrompt !== undefined) {
      assert.ok(
        article.estimatorPrompt.trim().length > 0 && article.estimatorPrompt.length <= 320,
        `estimatorPrompt is ${article.estimatorPrompt.length}`,
      );
    }
    const lower = text.toLowerCase();
    for (const word of BANNED_WORDS) {
      assert.ok(!lower.includes(word), "banned donor name present");
    }
  });
}

test("every handbook canonical appears in the sitemap", () => {
  const urls = buildSitemap().map((entry) => entry.url);
  for (const article of handbookArticles) {
    assert.ok(urls.includes(handbookCanonical(article.slug)), article.slug);
  }
});
