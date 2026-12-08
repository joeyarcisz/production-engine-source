import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  "app/app/production/projects/[id]/tabs/LocationsTab.tsx",
  "utf8",
);

// The amenity switches were a hand-rolled pill: a clickable div with a
// `bg-white` knob. On paper `--color-white` is ink and `bg-steel` is the same
// ink, so a switch that was on showed no knob at all. The paper system already
// has a switch that paints both ends; the amenities use it.
test("the location amenity switches are paper-toggle buttons", () => {
  const start = source.indexOf("{/* Amenities */}");
  assert.notEqual(start, -1, "Amenities block not found in LocationsTab");
  const block = source.slice(start, source.indexOf("Parking Spots", start));

  assert.match(block, /<button[\s\S]*?type="button"/);
  assert.match(block, /aria-pressed=\{Boolean\(editAmenities\[key\]\)\}/);
  assert.match(block, /className="paper-toggle"/);
  assert.doesNotMatch(
    block,
    /rounded-full bg-white/,
    "a bg-white knob is ink on paper and disappears into an ink track",
  );
});
