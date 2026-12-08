import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import EquipmentSelector from "../../components/admin/production/EquipmentSelector";
import { parseMoney, MONEY_INPUT_PROPS } from "../../lib/money-input";

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const crew = source("components/admin/production/CrewSelector.tsx");
const equipment = source("components/admin/production/EquipmentSelector.tsx");
const day = source("app/app/production/projects/[id]/schedule/[scheduleDayId]/ScheduleDayDetailClient.tsx");

test("an empty equipment library offers manual entry only when supported", () => {
  const props = { inventory: [], onClose() {} };
  const without = renderToStaticMarkup(createElement(EquipmentSelector, props));
  const withManual = renderToStaticMarkup(createElement(EquipmentSelector, { ...props, onAddManually() {} }));
  assert.match(withManual, /No equipment in your gear list yet/);
  assert.match(withManual, /Add equipment manually/);
  assert.doesNotMatch(without, /Add equipment manually/);
  assert.doesNotMatch(withManual, /Clear filters/);
});

test("selectors distinguish empty sources from search misses and retain retry", () => {
  assert.match(crew, /crew\.length === 0/);
  assert.match(crew, /No crew in your directory yet/);
  assert.match(crew, /No crew match these filters/);
  assert.match(equipment, /inventory\.length === 0/);
  assert.match(equipment, /No equipment matches these filters/);
  for (const text of [crew, equipment]) {
    assert.match(text, /Clear filters/);
    assert.match(text, /setSearch\(""\)/);
    assert.match(text, /onAddManually\?\.\(\)/);
  }
  assert.match(crew, /loadError \? \(/);
  assert.match(crew, /onRetry=\{\(\) => void fetchCrew\(\)\}/);
});

test("manual forms keep visible labels and picker transitions focus the first input", () => {
  for (const id of ["manual-crew-name", "manual-crew-role", "manual-crew-call-time", "manual-crew-rate", "manual-crew-notes", "manual-equipment-name", "manual-equipment-category", "manual-equipment-quantity", "manual-equipment-rate", "manual-equipment-notes"]) {
    assert.ok(day.includes(`htmlFor="${id}"`), `visible label for ${id}`);
    assert.ok(day.includes(`id="${id}"`), `input target for ${id}`);
  }
  assert.match(day, /onAddManually=\{openManualCrew\}/);
  assert.match(day, /onAddManually=\{openManualEquipment\}/);
  assert.match(day, /manualCrewNameRef\.current\?\.focus\(\)/);
  assert.match(day, /manualEquipmentNameRef\.current\?\.focus\(\)/);
});

test("manual daily rate keeps decimal dollars for the existing cents boundary", () => {
  assert.match(day, /dailyRate: parseMoney\(manualEqRate\)/);
  assert.equal(parseMoney("125.50"), 125.5);
  assert.equal(parseMoney(""), null);
  assert.equal(MONEY_INPUT_PROPS.step, "0.01");
  const route = source("app/api/production/schedule/[id]/equipment/route.ts");
  assert.match(route, /Math\.round\(Number\(body.dailyRate\) \* 100\)/);
  const field = day.slice(day.indexOf('id="manual-equipment-rate"'), day.indexOf('id="manual-equipment-notes"'));
  assert.match(field, /MONEY_INPUT_PROPS/);
  assert.match(field, /min=\{0\}/);
});
