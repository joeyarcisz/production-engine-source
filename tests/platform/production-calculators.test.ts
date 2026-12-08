import assert from "node:assert/strict";
import test from "node:test";

import { buildSitemap } from "../../app/sitemap";
import {
  CALCULATORS_BASE_PATH,
  MEAL_RULE_OPTIONS,
  NO_DAILY_OVERTIME_NOTE,
  OVERTIME_PRESETS,
  calculatorCanonical,
  calculatorPages,
} from "@/lib/production-calculators";

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Built by concatenation so the repository's donor-name guard does not trip on
// this file.
const BANNED_WORDS = ["g" + "lm", "geared like a " + "machine", "geared" + "likeamachine"];
const EM_DASH = String.fromCharCode(0x2014);
const EN_DASH = String.fromCharCode(0x2013);
const DOUBLE_HYPHEN = "-" + "-";

function assertCopyRules(label: string, value: unknown) {
  const text = JSON.stringify(value);
  assert.ok(!text.includes(EM_DASH), `${label}: no em dash`);
  assert.ok(!text.includes(EN_DASH), `${label}: no en dash`);
  assert.ok(!text.includes(DOUBLE_HYPHEN), `${label}: no double hyphen`);
  const lower = text.toLowerCase();
  for (const word of BANNED_WORDS) {
    assert.ok(!lower.includes(word), `${label}: banned donor name present`);
  }
}

test("there are three calculators, one of each kind, with unique kebab-case slugs", () => {
  assert.equal(calculatorPages.length, 3);
  assert.deepEqual(calculatorPages.map((page) => page.kind).sort(), ["crew", "meal", "overtime"]);
  const slugs = calculatorPages.map((page) => page.slug);
  assert.equal(new Set(slugs).size, slugs.length);
  for (const slug of slugs) assert.match(slug, KEBAB, slug);
});

for (const page of calculatorPages) {
  test(`calculator ${page.slug} meets the content contract`, () => {
    assert.ok(page.metaTitle.length <= 58, `metaTitle is ${page.metaTitle.length}`);
    assert.ok(
      page.description.length >= 110 && page.description.length <= 165,
      `description is ${page.description.length}`,
    );
    assert.ok(page.dek.length <= 360, `dek is ${page.dek.length}`);
    assert.match(page.updated, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(page.searchIntents.length >= 3, "search intents");

    assert.ok(page.sections.length >= 3 && page.sections.length <= 8, `${page.sections.length} sections`);
    const ids = page.sections.map((section) => section.id);
    assert.equal(new Set(ids).size, ids.length, "section ids are unique");
    // The page's own anchors must not collide with a section id.
    for (const reserved of ["calculator", "questions", "sources", "more-calculators"]) {
      assert.ok(!ids.includes(reserved), `section id ${reserved} is reserved`);
    }
    for (const section of page.sections) {
      assert.match(section.id, KEBAB, section.id);
      assert.ok(section.blocks.length > 0, `${section.id} has blocks`);
      for (const block of section.blocks) {
        if (block.type === "table") {
          for (const row of block.rows) assert.equal(row.length, block.columns.length, `${section.id} row width`);
        }
      }
    }

    // Every page says the result is an estimate, not payroll.
    assert.match(JSON.stringify(page.sections), /not payroll or legal advice/, "not-payroll note");

    assert.ok(page.faqs.length >= 4 && page.faqs.length <= 6, `${page.faqs.length} faqs`);
    assert.ok(page.estimatorPrompt.trim().length > 0 && page.estimatorPrompt.length <= 320);

    // Every calculator quotes figures, so every one lists the public pages behind them.
    assert.ok(page.sources.length >= 2, "sources");
    assert.equal(new Set(page.sources.map((source) => source.url)).size, page.sources.length, "unique urls");
    for (const source of page.sources) {
      assert.match(source.url, /^https:\/\/[^\s]+$/, `${source.title} url`);
      assert.ok(source.title.trim() && source.publisher.trim() && source.dated.trim(), "source fields");
      assert.match(source.checked, /^\d{4}-\d{2}-\d{2}$/, `${source.title} checked`);
      assert.ok(source.checked <= page.updated, `${source.title} checked after the page's own date`);
    }

    assertCopyRules(page.slug, page);
  });
}

test("every rule preset cites a source the page lists", () => {
  const overtime = calculatorPages.find((page) => page.kind === "overtime");
  const meal = calculatorPages.find((page) => page.kind === "meal");
  assert.ok(overtime && meal);
  const overtimeUrls = overtime.sources.map((source) => source.url);
  const mealUrls = meal.sources.map((source) => source.url);
  for (const preset of OVERTIME_PRESETS) {
    if (preset.rule === null) continue;
    assert.ok(preset.source, `${preset.id} has a source`);
    assert.ok(overtimeUrls.includes(preset.source.url), `${preset.id} source is listed`);
  }
  for (const option of MEAL_RULE_OPTIONS) {
    if (option.source) assert.ok(mealUrls.includes(option.source.url), `${option.id} source is listed`);
  }
  assertCopyRules("presets", { OVERTIME_PRESETS, MEAL_RULE_OPTIONS });
});

test("picking no daily overtime says federal overtime is weekly", () => {
  const none = OVERTIME_PRESETS.find((preset) => preset.id === "none");
  assert.equal(none?.summary, NO_DAILY_OVERTIME_NOTE);
  assert.equal(
    NO_DAILY_OVERTIME_NOTE,
    "No daily overtime under this rule. Federal law counts overtime by the week, after 40 hours, which this calculator doesn't add up.",
  );
});

test("the hub and every calculator are in the sitemap", () => {
  const urls = buildSitemap().map((entry) => entry.url);
  assert.ok(urls.includes(`https://production-engine.com${CALCULATORS_BASE_PATH}`), "hub");
  for (const page of calculatorPages) {
    assert.ok(urls.includes(calculatorCanonical(page.slug)), page.slug);
  }
});
