import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// The shoot-day page adds inventory with a rate the picker shows, but the row
// landed with no rate: the page posted `dailyRateCents` while the route reads
// a dollar `dailyRate` and converts it once at the boundary. A null rate zeroes
// the planned day cost and the call sheet's equipment column.
const read = (path: string) => readFileSync(resolve(path), "utf8");

test("the shoot-day page posts the rate under the name the route reads", () => {
  const page = read(
    "app/app/production/projects/[id]/schedule/[scheduleDayId]/ScheduleDayDetailClient.tsx",
  );
  const route = read("app/api/production/schedule/[id]/equipment/route.ts");

  const post = page.slice(
    page.indexOf("async function handleEquipmentSelectMultiple"),
    page.indexOf("async function handleManualEquipmentSubmit"),
  );
  assert.match(post, /dailyRate: item\.dailyRate,/);
  assert.doesNotMatch(post, /dailyRateCents/);

  assert.match(route, /body\.dailyRate != null \? Math\.round\(Number\(body\.dailyRate\) \* 100\)/);
});
