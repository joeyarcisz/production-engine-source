import test from "node:test";
import assert from "node:assert/strict";

import { BLINKBID_ARCHETYPE_BANDS } from "../../lib/estimator-calibration-data";
import {
  calibrateEstimateTotal,
  matchCalibrationArchetypes,
} from "../../lib/estimator-calibration";

test("BLINKBID_ARCHETYPE_BANDS includes interview_broll with records >= 5", () => {
  const band = BLINKBID_ARCHETYPE_BANDS.interview_broll;
  assert.ok(band, "interview_broll band exists");
  assert.ok(band.records >= 5, `records=${band.records}`);
});

test("BLINKBID_ARCHETYPE_BANDS includes commercial_production with records >= 5", () => {
  const band = BLINKBID_ARCHETYPE_BANDS.commercial_production;
  assert.ok(band, "commercial_production band exists");
  assert.ok(band.records >= 5, `records=${band.records}`);
});

test("interview_broll medianTotal is a plausible whole-dollar figure", () => {
  const band = BLINKBID_ARCHETYPE_BANDS.interview_broll;
  assert.ok(band);
  assert.equal(band.medianTotal, Math.round(band.medianTotal));
  assert.ok(band.medianTotal > 0);
  assert.ok(
    band.medianTotal >= 100 && band.medianTotal <= 50000,
    `medianTotal=${band.medianTotal} should be hundreds to low tens of thousands`,
  );
});

test("matchCalibrationArchetypes matches interview + b-roll haystack", () => {
  const bands = matchCalibrationArchetypes(
    "Corporate Interview + B-roll",
    "CEO interview",
  );
  assert.ok(bands.length >= 1);
  assert.ok(
    bands.some((b) => b.archetype === "interview_broll"),
    `expected interview_broll in ${bands.map((b) => b.archetype).join(", ")}`,
  );
});

test("calibrateEstimateTotal at median is within_band", () => {
  const band = BLINKBID_ARCHETYPE_BANDS.interview_broll;
  assert.ok(band);
  const verdict = calibrateEstimateTotal(
    "Corporate Interview + B-roll",
    "CEO interview",
    band.medianTotal,
  );
  assert.ok(verdict);
  assert.equal(verdict.position, "within_band");
  assert.equal(verdict.archetype, "interview_broll");
  assert.equal(verdict.multipleOfMedian, 1);
  assert.match(verdict.note, /sits inside that experience band/);
  assert.doesNotMatch(verdict.note, /\u2014/);
});

test("calibrateEstimateTotal at 10x median is above_band", () => {
  const band = BLINKBID_ARCHETYPE_BANDS.interview_broll;
  assert.ok(band);
  const verdict = calibrateEstimateTotal(
    "Corporate Interview + B-roll",
    "CEO interview",
    band.medianTotal * 10,
  );
  assert.ok(verdict);
  assert.equal(verdict.position, "above_band");
  assert.equal(verdict.multipleOfMedian, 10);
  assert.match(verdict.note, /10x the historical median/);
});

test("calibrateEstimateTotal at median/20 is below_band", () => {
  const band = BLINKBID_ARCHETYPE_BANDS.interview_broll;
  assert.ok(band);
  const verdict = calibrateEstimateTotal(
    "Corporate Interview + B-roll",
    "CEO interview",
    band.medianTotal / 20,
  );
  assert.ok(verdict);
  assert.equal(verdict.position, "below_band");
  assert.match(verdict.note, /sits far below that mid-band/);
});

test("commercial production regression describes a total above the mid-band", () => {
  const verdict = calibrateEstimateTotal(
    "Commercial Production",
    "Brand anthem spot",
    9000,
  );
  assert.ok(verdict);
  assert.equal(verdict.archetype, "commercial_production");
  assert.equal(verdict.position, "within_band");
  assert.match(verdict.note, /sits above that mid-band/);
  assert.doesNotMatch(verdict.note, /sits inside/);
  assert.doesNotMatch(verdict.note, /\u2014/);
});

test("within_band above the interview_broll mid-band is described accurately", () => {
  const band = BLINKBID_ARCHETYPE_BANDS.interview_broll;
  assert.ok(band);
  const grandTotal = band.p75Total + 1;
  assert.ok(grandTotal < band.p75Total * 3);
  const verdict = calibrateEstimateTotal(
    "Corporate Interview + B-roll",
    "CEO interview",
    grandTotal,
  );
  assert.ok(verdict);
  assert.equal(verdict.position, "within_band");
  assert.match(verdict.note, /sits above that mid-band/);
});

test("within_band below the interview_broll mid-band is described accurately", () => {
  const band = BLINKBID_ARCHETYPE_BANDS.interview_broll;
  assert.ok(band);
  const grandTotal = band.p25Total - 1;
  assert.ok(grandTotal > band.p25Total * 0.5);
  const verdict = calibrateEstimateTotal(
    "Corporate Interview + B-roll",
    "CEO interview",
    grandTotal,
  );
  assert.ok(verdict);
  assert.equal(verdict.position, "within_band");
  assert.match(verdict.note, /sits below that mid-band/);
});

test("interview_broll mid-band boundaries are inclusive", () => {
  const band = BLINKBID_ARCHETYPE_BANDS.interview_broll;
  assert.ok(band);

  for (const grandTotal of [band.p25Total, band.p75Total]) {
    const verdict = calibrateEstimateTotal(
      "Corporate Interview + B-roll",
      "CEO interview",
      grandTotal,
    );
    assert.ok(verdict);
    assert.equal(verdict.position, "within_band");
    assert.match(verdict.note, /sits inside that experience band/);
  }
});

test("unmatched project falls back to general_commercial_service", () => {
  const bands = matchCalibrationArchetypes("zzz", "zzz");
  assert.equal(bands.length, 1);
  assert.equal(bands[0].archetype, "general_commercial_service");
  assert.ok(bands[0].records >= 5);

  const fallbackBand = BLINKBID_ARCHETYPE_BANDS.general_commercial_service;
  assert.ok(fallbackBand);

  const verdict = calibrateEstimateTotal("zzz", "zzz", fallbackBand.medianTotal);
  assert.ok(verdict, "fallback verdict must be non-null");
  assert.equal(verdict.archetype, "general_commercial_service");
  assert.equal(verdict.position, "within_band");
  assert.equal(verdict.records, fallbackBand.records);
});

test("reference stats match independently computed bands", () => {
  const interview = BLINKBID_ARCHETYPE_BANDS.interview_broll;
  assert.ok(interview);
  assert.equal(interview.records, 26);
  assert.equal(interview.minTotal, 450);
  assert.equal(interview.p25Total, 1522);
  assert.equal(interview.medianTotal, 2225);
  assert.equal(interview.p75Total, 3519);
  assert.equal(interview.maxTotal, 7578);

  const commercial = BLINKBID_ARCHETYPE_BANDS.commercial_production;
  assert.ok(commercial);
  assert.equal(commercial.records, 46);
  assert.equal(commercial.minTotal, 450);
  assert.equal(commercial.p25Total, 1818);
  assert.equal(commercial.medianTotal, 3050);
  assert.equal(commercial.p75Total, 7797);
  assert.equal(commercial.maxTotal, 66215);

  const general = BLINKBID_ARCHETYPE_BANDS.general_commercial_service;
  assert.ok(general);
  assert.equal(general.records, 66);
  assert.equal(general.minTotal, 300);
  assert.equal(general.p25Total, 1086);
  assert.equal(general.medianTotal, 1975);
  assert.equal(general.p75Total, 3873);
  assert.equal(general.maxTotal, 15805);
});
