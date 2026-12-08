import assert from "node:assert/strict";
import test from "node:test";

import { buildSitemap } from "../../app/sitemap";
import {
  FILM_INCENTIVES_BASE_PATH,
  NOT_TAX_ADVICE,
  formatDollars,
  formatRate,
  getIncentivePage,
  incentiveCanonical,
  incentivePages,
  incentivesHub,
  isQualifying,
  states,
  type Quote,
  type StateIncentive,
} from "@/lib/production-incentives";

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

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

// ─── Figure parser ─────────────────────────────────────────

const SMALL: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const SCALES: Record<string, number> = { thousand: 1_000, million: 1_000_000, billion: 1_000_000_000 };
const NUMBER_WORD = `(?:${[...Object.keys(SMALL), "hundred", ...Object.keys(SCALES)].join("|")})`;

/** "one hundred fifty thousand" is 150000; "twenty-five" is 25. */
function wordsToNumber(phrase: string): number {
  let total = 0;
  let current = 0;
  for (const word of phrase.toLowerCase().split(/[\s-]+/).filter(Boolean)) {
    if (word in SMALL) current += SMALL[word];
    else if (word === "hundred") current *= 100;
    else if (word in SCALES) {
      total += current * SCALES[word];
      current = 0;
    } else throw new Error(`not a number word: ${word}`);
  }
  return total + current;
}

interface Figures {
  dollars: Set<number>;
  percents: Set<number>;
}

/** Every dollar amount and percentage in a piece of text, in figures or words. */
function parseFigures(text: string): Figures {
  const dollars = new Set<number>();
  const percents = new Set<number>();
  for (const match of text.matchAll(/\$\s?(\d[\d,]*(?:\.\d+)?)(?:\s*(million|billion))?/gi)) {
    const base = Number(match[1].replace(/,/g, "").replace(/\.$/, ""));
    const scale = match[2] ? SCALES[match[2].toLowerCase()] : 1;
    dollars.add(Math.round(base * scale));
  }
  const wordDollars = new RegExp(`((?:${NUMBER_WORD}[\\s-]+)+)dollars`, "gi");
  for (const match of text.matchAll(wordDollars)) dollars.add(wordsToNumber(match[1]));

  for (const match of text.matchAll(/(\d+(?:\.\d+)?)\s*(?:%|percent\b|per cent\b)/gi)) {
    percents.add(Number(match[1]));
  }
  for (const match of text.matchAll(/(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*%/g)) {
    percents.add(Number(match[1]));
    percents.add(Number(match[2]));
  }
  const wordPercents = new RegExp(`((?:${NUMBER_WORD}[\\s-]+)+)(?:percent|per cent)\\b`, "gi");
  for (const match of text.matchAll(wordPercents)) percents.add(wordsToNumber(match[1]));
  return { dollars, percents };
}

test("the figure parser reads figures the way the states write them", () => {
  const cases: Array<[string, number[], number[]]> = [
    ["$100,000 and $50,000.00", [100_000, 50_000], []],
    ["$1 million, $7.5 million, $ 4 million and $100 Million", [1_000_000, 7_500_000, 4_000_000, 100_000_000], []],
    ["exceed $100,000,000", [100_000_000], []],
    ["one hundred thousand dollars", [100_000], []],
    ["five hundred thousand dollars or one million dollars", [500_000, 1_000_000], []],
    ["One hundred fifty thousand dollars for a television commercial", [150_000], []],
    ["Fifty Thousand Dollars ($50,000.00)", [50_000], []],
    ["the sum of fifty million dollars and", [50_000_000], []],
    ["20%, 20 percent and thirty per cent", [], [20, 30]],
    ["Twenty-five percent (25%)", [], [25]],
    ["Additional Grant Awards 1 - 2.5%", [], [1, 2.5]],
    ["a 20% - 25% post performance incentive", [], [20, 25]],
    ["75%* or more", [], [75]],
  ];
  for (const [text, dollars, percents] of cases) {
    const figures = parseFigures(text);
    assert.deepEqual([...figures.dollars].sort((a, b) => a - b), [...dollars].sort((a, b) => a - b), text);
    assert.deepEqual([...figures.percents].sort((a, b) => a - b), [...percents].sort((a, b) => a - b), text);
  }
});

// ─── State records ─────────────────────────────────────────

/** Every quote a state record carries, with the field it sits in. */
function quotesOf(state: StateIncentive): Array<{ field: string; quote: Quote }> {
  const quotes: Array<{ field: string; quote: Quote }> = [{ field: "rule", quote: state.rule.quote }];
  for (const [index, note] of (state.notes ?? []).entries()) {
    quotes.push({ field: `notes[${index}]`, quote: note.quote });
  }
  if (isQualifying(state)) {
    for (const figure of state.minimums) quotes.push({ field: figure.label, quote: figure.quote });
    for (const rate of state.rates) quotes.push({ field: rate.label, quote: rate.quote });
    for (const cap of state.caps) quotes.push({ field: cap.label, quote: cap.quote });
    if (state.minimumTest) quotes.push({ field: "minimumTest", quote: state.minimumTest.quote });
    if (state.aggregation) quotes.push({ field: "aggregation", quote: state.aggregation.quote });
    if (state.noCap) quotes.push({ field: "noCap", quote: state.noCap.quote });
    if (state.status) quotes.push({ field: "status", quote: state.status.quote });
    quotes.push({ field: "labor", quote: state.labor.quote }, { field: "timing", quote: state.timing.quote });
  } else if (state.commercials === "excluded") {
    quotes.push({ field: "covers", quote: state.covers.quote }, { field: "status", quote: state.status.quote });
  } else if (state.offers) {
    quotes.push({ field: "offers", quote: state.offers.quote });
  }
  return quotes;
}

/** The figures in every quote a state carries. */
function quotedFigures(state: StateIncentive): Figures {
  const all = quotesOf(state).map(({ quote }) => quote.text).join(" \n ");
  return parseFigures(all);
}

/** Page text with the quoted wording and the urls taken out, so only our own
 * words remain. A url such as ".../2021-22%20ENR/..." is not a 22% figure. */
function ownWords(value: unknown): string {
  return JSON.stringify(value)
    .replace(/“[^”]*”/g, " ")
    .replace(/https?:\/\/[^\s"]+/g, " ");
}

test("states are listed once each, in alphabetical order", () => {
  const slugs = states.map((state) => state.slug);
  assert.equal(new Set(slugs).size, slugs.length);
  assert.deepEqual(slugs, [...slugs].sort());
  assert.ok(states.length >= 12, `${states.length} states`);
  assert.ok(states.some((state) => !isQualifying(state)), "the pages say where commercials do not qualify too");
});

for (const state of states) {
  test(`${state.slug} cites only its own sources, and every source`, () => {
    assert.match(state.slug, KEBAB);
    assert.match(state.checked, DATE);
    const urls = new Set(state.sources.map((source) => source.url));
    assert.equal(urls.size, state.sources.length, "unique source urls");
    const cited = new Set<string>();
    for (const { field, quote } of quotesOf(state)) {
      assert.ok(urls.has(quote.url), `${field}: ${quote.url} is not one of the sources`);
      assert.ok(quote.text.trim().length > 0, `${field}: empty quote`);
      assert.ok(!quote.text.includes("“") && !quote.text.includes("”"), `${field}: curly quotes inside a quote`);
      cited.add(quote.url);
    }
    for (const source of state.sources) {
      assert.ok(cited.has(source.url), `${source.title} is listed but never quoted`);
      assert.equal(source.checked, state.checked, `${source.title} checked date`);
      assert.ok(source.dated.trim().length > 0, `${source.title} dated`);
    }
  });

  if (isQualifying(state)) {
    test(`${state.slug}: each figure is in its own supporting quote`, () => {
      for (const figure of [...state.minimums, ...state.caps]) {
        const found = parseFigures(figure.quote.text).dollars;
        assert.ok(found.has(figure.dollars), `${figure.label}: ${figure.dollars} not in "${figure.quote.text}"`);
      }
      for (const rate of state.rates) {
        const found = parseFigures(rate.quote.text).percents;
        assert.ok(found.has(rate.percent), `${rate.label}: ${rate.percent}% not in "${rate.quote.text}"`);
        if (rate.from !== undefined) assert.ok(found.has(rate.from), `${rate.label}: from ${rate.from}%`);
      }
      assert.ok(state.rates.some((rate) => rate.forCommercials && !rate.uplift), "a base rate for commercials");
      assert.ok(state.minimums.length > 0 || state.minimumTest, "a minimum, or the test in its place");
    });

    test(`${state.slug}: a minimum the state words as "more than" is shown that way`, () => {
      const page = JSON.stringify(getIncentivePage(state.slug));
      for (const figure of state.minimums) {
        if (/exceed|greater than|more than/i.test(figure.quote.text)) {
          assert.equal(figure.moreThan, true, `${figure.label}: the state's wording sets a floor the spend must exceed`);
        }
        if (figure.moreThan) {
          assert.ok(page.includes(`More than ${formatDollars(figure.dollars)}`), `${figure.label} shown as more than`);
        }
      }
      for (const rate of state.rates) {
        if (/up to|maximum of/i.test(rate.quote.text)) {
          assert.equal(rate.upTo, true, `${rate.label}: the state gives this rate as a ceiling`);
        }
      }
    });
  }
}

// ─── Pages ─────────────────────────────────────────────────

test("there is one page per state, in the same order", () => {
  assert.deepEqual(
    incentivePages.map((page) => page.slug),
    states.map((state) => state.slug),
  );
});

const NOT_TAX_ADVICE_JSON = JSON.stringify(NOT_TAX_ADVICE.text);

for (const page of incentivePages) {
  const state = states.find((candidate) => candidate.slug === page.slug)!;

  test(`incentive page ${page.slug} meets the content contract`, () => {
    assert.ok(page.metaTitle.length <= 58, `metaTitle is ${page.metaTitle.length}`);
    assert.ok(
      page.description.length >= 110 && page.description.length <= 165,
      `description is ${page.description.length}`,
    );
    assert.ok(page.dek.length <= 360, `dek is ${page.dek.length}`);
    assert.match(page.updated, DATE);
    assert.ok(page.searchIntents.length >= 3, "search intents");

    assert.ok(page.sections.length >= 3 && page.sections.length <= 8, `${page.sections.length} sections`);
    const sectionIds = page.sections.map((section) => section.id);
    assert.equal(new Set(sectionIds).size, sectionIds.length, "section ids are unique");
    for (const reserved of ["questions", "sources", "more-film-incentives", "estimator"]) {
      assert.ok(!sectionIds.includes(reserved), `section id ${reserved} is reserved`);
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

    assert.ok(JSON.stringify(page.sections).includes(NOT_TAX_ADVICE_JSON), "carries the not-tax-advice note");
    assert.ok(page.faqs.length >= 4 && page.faqs.length <= 6, `${page.faqs.length} faqs`);
    assert.ok(page.estimatorPrompt.trim().length > 0 && page.estimatorPrompt.length <= 320);

    assert.ok(page.sources.length >= 2, "sources");
    for (const source of page.sources) {
      assert.match(source.url, /^https:\/\/[^\s]+$/, `${source.title} url`);
      assert.match(source.checked, DATE);
      assert.ok(source.checked <= page.updated, `${source.title} checked after the page's review date`);
    }

    assert.equal(page.related.length, 3);
    for (const slug of page.related) {
      assert.notEqual(slug, page.slug);
      assert.ok(getIncentivePage(slug), slug);
    }
    assertCopyRules(page.slug, page);
  });

  test(`every figure on ${page.slug} is in ${state.name}'s own wording`, () => {
    const quoted = quotedFigures(state);
    const shown = parseFigures(ownWords(page));
    for (const dollars of shown.dollars) {
      assert.ok(quoted.dollars.has(dollars), `${formatDollars(dollars)} is in no ${state.name} quote`);
    }
    for (const percent of shown.percents) {
      assert.ok(quoted.percents.has(percent), `${percent}% is in no ${state.name} quote`);
    }
  });

  test(`${page.slug} gives the verdict the record holds`, () => {
    const opening = page.sections[0].blocks[0];
    assert.equal(opening.type, "paragraph");
    if (opening.type !== "paragraph") return;
    if (isQualifying(state)) {
      assert.match(opening.text, /^Yes/);
      const sections = JSON.stringify(page.sections).toLowerCase();
      for (const rate of state.rates) {
        assert.ok(sections.includes(formatRate(rate).toLowerCase()), `${rate.label} rate shown`);
      }
    } else {
      assert.match(opening.text, /^No\./);
      assert.ok(page.sections.some((section) => section.id === "where-commercials-qualify"));
    }
  });
}

test("no page falls back on a claim none of its sources makes", () => {
  const everything = JSON.stringify([incentivePages, incentivesHub]);
  for (const phrase of [
    "sources on this page sets a dollar cap",
    "will not earn a state film credit",
    "while the year's funds last",
  ]) {
    assert.ok(!everything.includes(phrase), phrase);
  }
});

test("an uplift commercials cannot get is marked as such", () => {
  const georgia = JSON.stringify(getIncentivePage("georgia"));
  assert.match(georgia, /GEP uplift \(not for commercials\)/);
  assert.match(georgia, /The GEP uplift does not apply to commercials/);
});

// ─── Hub ───────────────────────────────────────────────────

test("the hub lists every state once, with figures from the states' wording only", () => {
  const table = incentivesHub.sections
    .flatMap((section) => section.blocks)
    .find((block) => block.type === "table");
  assert.ok(table && table.type === "table");
  assert.equal(table.rows.length, states.length);
  for (const row of table.rows) assert.equal(row.length, table.columns.length);
  assert.deepEqual(
    table.rows.map((row) => row[0]),
    states.map((state) => state.name),
  );

  const quoted: Figures = { dollars: new Set(), percents: new Set() };
  for (const state of states) {
    const figures = quotedFigures(state);
    for (const value of figures.dollars) quoted.dollars.add(value);
    for (const value of figures.percents) quoted.percents.add(value);
  }
  const shown = parseFigures(ownWords(incentivesHub));
  for (const dollars of shown.dollars) assert.ok(quoted.dollars.has(dollars), formatDollars(dollars));
  for (const percent of shown.percents) assert.ok(quoted.percents.has(percent), `${percent}%`);

  assert.ok(incentivesHub.metaTitle.length <= 58);
  assert.ok(incentivesHub.description.length >= 110 && incentivesHub.description.length <= 165);
  assert.ok(incentivesHub.dek.length <= 360);
  assert.ok(incentivesHub.faqs.length >= 4 && incentivesHub.faqs.length <= 6);
  assert.ok(incentivesHub.sources.length >= 2);
  assert.ok(JSON.stringify(incentivesHub).includes(NOT_TAX_ADVICE_JSON));
  for (const state of states.filter((candidate) => !isQualifying(candidate))) {
    assert.ok(
      JSON.stringify(incentivesHub.sections).includes(`${state.name}: `),
      `${state.name} is in the not-qualifying list`,
    );
  }
  assertCopyRules("hub", incentivesHub);
});

test("the sitemap lists the film incentives hub and every state page", () => {
  const urls = new Set(buildSitemap().map((entry) => entry.url));
  assert.ok(urls.has(`https://production-engine.com${FILM_INCENTIVES_BASE_PATH}`), "hub");
  for (const page of incentivePages) assert.ok(urls.has(incentiveCanonical(page.slug)), page.slug);
});
