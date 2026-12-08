/**
 * The closeouts page's crew panel shows the same money as the wrap page.
 *
 * Both pages render CrewPaymentPanel for the same roster. The wrap page
 * handed it day rates, kit fees and the call-sheet day count; the closeouts
 * page selected none of those, so the panel there read "Listed rates $0 / $0"
 * and a gaffer just recorded paid at $2,600 on the wrap page showed $0 one
 * click later. Walked 2026-09-06. This pins the closeouts page to the wrap
 * page's serialization.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("the closeouts page feeds the crew panel rates and the call-sheet day count", () => {
  const page = read("app/app/production/projects/[id]/wrap/closeouts/page.tsx");
  assert.match(page, /dayRateCents: true,\s*kitFeeCents: true,/, "the roster query must select the rates");
  assert.match(page, /dayRate: crew\.dayRateCents === null \? null : crew\.dayRateCents \/ 100,/);
  assert.match(page, /kitFee: crew\.kitFeeCents === null \? null : crew\.kitFeeCents \/ 100,/);
  assert.match(page, /daysWorked: countCrewDaysWorked\(sheetDays, crew\.crewMemberId\),/, "the closeouts page must feed the panel its day count, like the wrap page");
  assert.match(page, /crewCalls: \{ select: \{ crewMemberId: true \} \}/, "the day count comes from the project's call sheets");
});

test("both wrap pages serialize the roster the same way", () => {
  const pick = (file: string) => {
    const src = read(file);
    const start = src.indexOf("dayRate: crew.dayRateCents");
    return src.slice(start, src.indexOf("}));", start));
  };
  assert.equal(
    pick("app/app/production/projects/[id]/wrap/closeouts/page.tsx"),
    pick("app/app/production/projects/[id]/wrap/page.tsx"),
  );
});
