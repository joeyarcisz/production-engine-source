import assert from "node:assert/strict";
import test from "node:test";
import { EXAMPLE_GUIDE_CONTENT, EXAMPLE_GUIDE_DESTINATIONS } from "../../lib/example-project-guide";
import { PROJECT_NAV_DESTINATIONS } from "../../lib/project-nav";

test("guided example covers every available Projects destination", () => {
  const available = PROJECT_NAV_DESTINATIONS
    .filter((destination) => destination.key !== "guided-tour" && destination.status !== "phase-2-stub")
    .map((destination) => destination.key)
    .sort();
  const covered = EXAMPLE_GUIDE_DESTINATIONS.map((destination) => destination.key).sort();

  assert.deepEqual(covered, available);
  assert.deepEqual(Object.keys(EXAMPLE_GUIDE_CONTENT).sort(), available);

  for (const item of EXAMPLE_GUIDE_DESTINATIONS) {
    assert.ok(item.learn.length > 20, `${item.key} needs learning copy`);
    assert.ok(item.example.length > 20, `${item.key} needs example copy`);
    assert.ok(item.try.length > 20, `${item.key} needs a concrete exercise`);
  }
});
