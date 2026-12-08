import assert from "node:assert/strict";
import test from "node:test";

import { buildSitemap } from "../../app/sitemap";
import { NOT_PAYROLL } from "@/lib/production-calculators";
import {
  CLASSIFICATION_LABELS,
  CREW_DEPARTMENTS,
  CREW_RATES_BASE_PATH,
  DAY_LENGTHS,
  RATE_AREAS,
  SCALE,
  classifications,
  crewPositions,
  crewRateCanonical,
  crewRatePages,
  crewRatesHub,
  dailyDayPay,
  dayPay,
  formatCents,
  getClassification,
  type ClassificationId,
  type Scale,
} from "@/lib/production-crew-rates";

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MONEY = /\$[\d,]+\.\d{2}/g;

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

const ids = Object.keys(classifications) as ClassificationId[];

function near(actual: number, expected: number, label: string) {
  assert.ok(Math.abs(actual - expected) <= 1, `${label}: ${actual} vs ${expected}`);
}

/** Every dollar figure a page about these classifications may show. */
function allowedFigures(classificationIds: ClassificationId[]): Set<string> {
  const allowed = new Set<string>();
  for (const id of classificationIds) {
    for (const area of RATE_AREAS) {
      const scale = getClassification(id)[area];
      if (scale.basis === "hourly") {
        for (const cents of [
          scale.hourly,
          scale.minCall,
          scale.timeAndHalf,
          scale.double,
          scale.over15,
          scale.over18,
          scale.timeAndHalf * 2,
          ...DAY_LENGTHS.map((hours) => dayPay(scale, hours)),
        ]) {
          allowed.add(formatCents(cents));
        }
      } else {
        for (const cents of [
          scale.daily,
          scale.sixthDay,
          scale.seventhDay,
          scale.overtimeHourly,
          dailyDayPay(scale, 14),
        ]) {
          allowed.add(formatCents(cents));
        }
      }
    }
  }
  return allowed;
}

// ─── The chart table ───────────────────────────────────────

test("every chart row has the chart's own internal arithmetic", () => {
  for (const id of ids) {
    const { la, outside } = getClassification(id);
    assert.equal(la.basis, outside.basis, `${id} has one basis in both areas`);
    for (const [area, scale] of [["la", la], ["outside", outside]] as Array<[string, Scale]>) {
      const label = `${id} ${area}`;
      if (scale.basis === "hourly") {
        assert.equal(scale.minCall, scale.hourly * 8, `${label} minimum call is 8 hours`);
        near(scale.timeAndHalf, Math.round(scale.hourly * 1.5), `${label} time and a half`);
        near(scale.double, scale.hourly * 2, `${label} double time`);
        near(scale.over15, Math.round(scale.hourly * 2.5), `${label} after 15 hours`);
        near(scale.over18, scale.hourly * 3, `${label} after 18 hours`);
      } else {
        near(scale.sixthDay, Math.round(scale.daily * 1.5), `${label} 6th day`);
        near(scale.seventhDay, scale.daily * 2, `${label} 7th day`);
        near(scale.overtimeHourly, Math.round(scale.daily / 10), `${label} overtime is a tenth of the day`);
      }
    }
  }
});

test("no classification is paid more outside Los Angeles County", () => {
  for (const id of ids) {
    const { la, outside } = getClassification(id);
    const inside = la.basis === "hourly" ? la.hourly : la.daily;
    const away = outside.basis === "hourly" ? outside.hourly : outside.daily;
    assert.ok(away <= inside, id);
  }
});

test("spot figures match the October 1, 2026 chart", () => {
  // Read off the chart by eye, independent of the generating script.
  const gaffer = classifications.chiefLightingTechnician;
  assert.deepEqual(gaffer.la, {
    basis: "hourly",
    hourly: 6843,
    minCall: 54744,
    timeAndHalf: 10265,
    double: 13686,
    over15: 17108,
    over18: 20529,
  });
  assert.equal(gaffer.outside.hourly, 6329);
  assert.equal(classifications.directorOfPhotography.la.hourly, 15968);
  assert.equal(classifications.directorOfPhotography.outside.hourly, 15968);
  assert.equal(classifications.soundMixer.la.hourly, 10907);
  assert.equal(classifications.soundMixer.outside.hourly, 10084);
  assert.deepEqual(classifications.productionDesignerArtDirector.la, {
    basis: "daily",
    daily: 136153,
    sixthDay: 204230,
    seventhDay: 272306,
    overtimeHourly: 13615,
  });
  assert.equal(classifications.productionDesignerArtDirector.outside.daily, 125882);
  assert.equal(SCALE.effective, "October 1, 2026");
  assert.equal(SCALE.nextRaisePercent, 3);
});

test("day math follows the chart's hour bands", () => {
  const gaffer = classifications.chiefLightingTechnician.la;
  assert.equal(dayPay(gaffer, 6), 54744, "a short day still pays the minimum call");
  assert.equal(dayPay(gaffer, 8), 54744);
  assert.equal(dayPay(gaffer, 10), 54744 + 2 * 10265);
  assert.equal(dayPay(gaffer, 12), 54744 + 4 * 10265);
  assert.equal(dayPay(gaffer, 14), 54744 + 4 * 10265 + 2 * 13686);
  assert.equal(dayPay(gaffer, 19), 54744 + 4 * 10265 + 3 * 13686 + 3 * 17108 + 20529);
  assert.throws(() => dayPay(gaffer, 10.5), RangeError);
  const designer = classifications.productionDesignerArtDirector.la;
  assert.equal(dailyDayPay(designer, 13), 136153);
  assert.equal(dailyDayPay(designer, 14), 136153 + 13615);
  assert.equal(formatCents(136153), "$1,361.53");
});

// ─── Positions ─────────────────────────────────────────────

test("every chart classification is on exactly one position page", () => {
  const used = crewPositions.flatMap((position) => position.classificationIds);
  assert.equal(new Set(used).size, used.length, "no classification on two pages");
  assert.deepEqual([...used].sort(), [...ids].sort());
  for (const id of ids) assert.ok(CLASSIFICATION_LABELS[id].trim().length > 0, id);
});

test("positions have unique kebab-case slugs, known departments and no figures in hand-written copy", () => {
  assert.equal(crewPositions.length, 19);
  const slugs = crewPositions.map((position) => position.slug);
  assert.equal(new Set(slugs).size, slugs.length);
  for (const position of crewPositions) {
    assert.match(position.slug, KEBAB, position.slug);
    assert.ok(position.slug.endsWith("-day-rate"), position.slug);
    assert.ok(CREW_DEPARTMENTS.includes(position.department), position.department);
    const handWritten = JSON.stringify([
      position.name,
      position.noun,
      position.metaName,
      position.alsoCalled,
      position.role,
      position.reportsTo,
      position.billedSeparately,
      position.chartNote ?? "",
    ]);
    assert.ok(!handWritten.includes("$"), `${position.slug}: no dollar figure typed by hand`);
    assert.doesNotMatch(handWritten, /\d+\.\d{2}/, `${position.slug}: no amount typed by hand`);
    const basis = getClassification(position.classificationIds[0]).la.basis;
    for (const id of position.classificationIds) {
      assert.equal(getClassification(id).la.basis, basis, `${position.slug} does not mix daily and hourly`);
    }
  }
});

// ─── Pages ─────────────────────────────────────────────────

test("there is one page per position, in the same order", () => {
  assert.deepEqual(
    crewRatePages.map((page) => page.slug),
    crewPositions.map((position) => position.slug),
  );
});

for (const page of crewRatePages) {
  const position = crewPositions.find((candidate) => candidate.slug === page.slug)!;

  test(`crew rate page ${page.slug} meets the content contract`, () => {
    assert.ok(page.metaTitle.length <= 58, `metaTitle is ${page.metaTitle.length}`);
    assert.ok(
      page.description.length >= 110 && page.description.length <= 165,
      `description is ${page.description.length}`,
    );
    assert.ok(page.dek.length <= 360, `dek is ${page.dek.length}`);
    assert.match(page.updated, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(page.searchIntents.length >= 3, "search intents");

    assert.ok(page.sections.length >= 3 && page.sections.length <= 8, `${page.sections.length} sections`);
    const sectionIds = page.sections.map((section) => section.id);
    assert.equal(new Set(sectionIds).size, sectionIds.length, "section ids are unique");
    for (const reserved of ["questions", "sources", "more-crew-rates", "estimator"]) {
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

    assert.ok(
      JSON.stringify(page.sections).includes(JSON.stringify(NOT_PAYROLL.text)),
      "carries the calculators' not-payroll note",
    );
    assert.ok(page.faqs.length >= 4 && page.faqs.length <= 6, `${page.faqs.length} faqs`);
    assert.ok(page.estimatorPrompt.trim().length > 0 && page.estimatorPrompt.length <= 320);

    assert.ok(page.sources.length >= 2, "sources");
    assert.equal(new Set(page.sources.map((source) => source.url)).size, page.sources.length, "unique urls");
    for (const source of page.sources) {
      assert.match(source.url, /^https:\/\/[^\s]+$/, `${source.title} url`);
      assert.match(source.checked, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(source.checked <= page.updated, `${source.title} checked after the page's review date`);
    }

    assert.equal(page.related.length, 3);
    for (const slug of page.related) {
      assert.notEqual(slug, page.slug);
      assert.ok(crewRatePages.some((other) => other.slug === slug), slug);
    }

    assert.ok(JSON.stringify(page).includes(SCALE.effective), "names the schedule date");
    assertCopyRules(page.slug, page);
  });

  test(`every dollar figure on ${page.slug} comes from its chart rows`, () => {
    const allowed = allowedFigures(position.classificationIds);
    const shown = JSON.stringify(page).match(MONEY) ?? [];
    assert.ok(shown.length > 0, "the page quotes figures");
    for (const figure of shown) assert.ok(allowed.has(figure), `${figure} is not from the chart`);
  });
}

test("the area comparison is computed per page, not shared", () => {
  const text = (slug: string) => JSON.stringify(crewRatePages.find((page) => page.slug === slug));
  for (const slug of [
    "director-of-photography-day-rate",
    "camera-operator-day-rate",
    "first-assistant-camera-day-rate",
    "second-assistant-camera-day-rate",
    "dit-day-rate",
  ]) {
    assert.match(text(slug), /same .* scale within and outside Los Angeles County/, slug);
    assert.doesNotMatch(text(slug), /scale is lower/, slug);
  }
  assert.match(text("gaffer-day-rate"), /gaffer scale is lower: \$63\.29 an hour, against \$68\.43/);
  assert.match(text("makeup-artist-day-rate"), /each of these classifications lower/);
});

test("the daily-rate page never reaches hourly math", () => {
  const designer = crewRatePages.find((page) => page.slug === "production-designer-day-rate")!;
  const text = JSON.stringify(designer);
  for (const phrase of ["10-hour", "12-hour", "minimum call", "Hourly scale", "Time and a half"]) {
    assert.ok(!text.includes(phrase), `production designer page says "${phrase}"`);
  }
  assert.ok(text.includes("$1,361.53"));
  assert.ok(text.includes("$136.15"));
});

test("multi-classification pages list every classification with a label column", () => {
  const makeup = crewRatePages.find((page) => page.slug === "makeup-artist-day-rate")!;
  const table = makeup.sections[0].blocks.find((block) => block.type === "table");
  assert.ok(table && table.type === "table");
  assert.equal(table.columns[0], "Classification");
  assert.equal(table.rows.length, 6, "three classifications in two areas");
});

// ─── Hub ───────────────────────────────────────────────────

test("the hub shows every classification once, with chart figures only", () => {
  const hubText = JSON.stringify(crewRatesHub);
  const tables = crewRatesHub.sections
    .flatMap((section) => section.blocks)
    .filter((block) => block.type === "table");
  assert.equal(tables.length, CREW_DEPARTMENTS.length);
  const rows = tables.flatMap((table) => (table.type === "table" ? table.rows : []));
  assert.equal(rows.length, ids.length);
  for (const table of tables) {
    if (table.type !== "table") continue;
    for (const row of table.rows) assert.equal(row.length, table.columns.length);
  }
  const designerRow = rows.find((row) => row[0] === CLASSIFICATION_LABELS.productionDesignerArtDirector);
  assert.ok(designerRow);
  assert.equal(designerRow[3], "Flat daily rate");

  const allowed = allowedFigures(ids);
  for (const figure of hubText.match(MONEY) ?? []) assert.ok(allowed.has(figure), `${figure} is not from the chart`);

  assert.ok(crewRatesHub.metaTitle.length <= 58);
  assert.ok(crewRatesHub.description.length >= 110 && crewRatesHub.description.length <= 165);
  assert.ok(crewRatesHub.dek.length <= 360);
  assert.ok(crewRatesHub.faqs.length >= 4 && crewRatesHub.faqs.length <= 6);
  assert.ok(crewRatesHub.sources.length >= 2);
  assert.ok(hubText.includes(JSON.stringify(NOT_PAYROLL.text)));
  const sameAnswer = crewRatesHub.faqs.find((faq) => faq.question.includes("outside Los Angeles County"));
  assert.ok(sameAnswer);
  assert.match(sameAnswer.answer, /director of photography/);
  assert.doesNotMatch(sameAnswer.answer, /gaffer/);
  assertCopyRules("hub", crewRatesHub);
});

test("the sitemap lists the crew rates hub and every position page", () => {
  const urls = new Set(buildSitemap().map((entry) => entry.url));
  assert.ok(urls.has(`https://production-engine.com${CREW_RATES_BASE_PATH}`), "hub");
  for (const page of crewRatePages) assert.ok(urls.has(crewRateCanonical(page.slug)), page.slug);
});
