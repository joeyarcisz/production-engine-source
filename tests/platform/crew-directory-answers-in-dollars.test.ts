import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { withCrewRateAliases } from "../../lib/crew-rate-aliases";

/**
 * The crew directory list must answer in the dollar keys its readers use.
 *
 * CrewMember stores dayRateCents and kitFeeCents. The roster's "+ From CRM"
 * picker, the call sheet's crew picker and the document creator's rate
 * prefill all read `dayRate` and `kitFee`, the donor's column names, from
 * GET /api/people/crew. The route returned the raw rows, so a crew member
 * with a $950 day rate in the directory arrived on the roster with no rate,
 * got no budget line when the deal memo booked them, and the memo and
 * invoice forms had nothing to prefill. Walked locally on 2026-09-06.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("a cents row gains dollar keys and keeps everything else", () => {
  const row = withCrewRateAliases({
    id: "c1",
    name: "Jordan Lee",
    dayRateCents: 95000,
    kitFeeCents: 35000,
    dayRateLowCents: null,
    dayRateHighCents: 120050,
  });
  assert.equal(row.dayRate, 950);
  assert.equal(row.kitFee, 350);
  assert.equal(row.dayRateLow, null);
  assert.equal(row.dayRateHigh, 1200.5);
  assert.equal(row.dayRateCents, 95000);
  assert.equal(row.name, "Jordan Lee");
  assert.equal(withCrewRateAliases({ dayRateCents: null, kitFeeCents: null }).dayRate, null);
});

test("the directory list route answers through the aliases", () => {
  const route = read("app/api/people/crew/route.ts");
  assert.match(route, /import \{ withCrewRateAliases \} from "@\/lib\/crew-rate-aliases"/);
  assert.match(route, /NextResponse\.json\(crew\.map\(withCrewRateAliases\)\)/);
  assert.doesNotMatch(route, /NextResponse\.json\(crew\);/);
});

test("the roster picker carries the directory's day rate and kit fee onto the line", () => {
  const selector = read("components/admin/production/CrewSelector.tsx");
  assert.match(selector, /dayRate: c\.dayRate,\s*(?:\/\/[^\n]*\n\s*)?\.\.\.\(c\.kitFee != null \? \{ kitFee: c\.kitFee \} : \{\}\),/, "the picker carries a kit fee only when the row has one, so legacy callers keep their exact item shape");
  const tab = read("app/app/production/projects/[id]/tabs/CrewTab.tsx");
  assert.match(tab, /dayRate: item\.dayRate \?\? null,\s*kitFee: item\.kitFee \?\? null,/);
});
