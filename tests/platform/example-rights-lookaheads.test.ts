import { strict as assert } from "node:assert";
import { test } from "node:test";
import { harborPineJob } from "@/lib/example-jobs/harbor-pine";
import { mesquiteMainJob } from "@/lib/example-jobs/mesquite-main";
import { northstarJobExtras } from "@/lib/example-jobs/northstar";
import { ridgelineJob } from "@/lib/example-jobs/ridgeline";
import {
  EXAMPLE_JOB_MODEL_ORDER,
  type ExampleJobContext,
  type ExampleJobSpec,
} from "@/lib/example-jobs/types";
import { RIGHTS_LOOKAHEAD_DAYS } from "@/lib/traffic-guards";

/**
 * Every example rights window carries the alerts a real one does.
 *
 * The example specs wrote rights windows and no ExpirationEvent rows, while
 * opening a window in the app always writes three, at 60, 30 and 7 days
 * before it ends. So every example window's page read "Expiration alerts (0)"
 * and nothing on it could ever fall due, which is the one thing a rights
 * window is for.
 *
 * Each window now gets the same three rows, through
 * lib/example-jobs/rights-lookaheads. A row carries only its window and its
 * lookahead. The writer re-asserts every field of `create` on a reseed, so a
 * `firedAt`, `acknowledgedAt` or `acknowledgedByUserId` in it would clear the
 * nightly sweep's stamp or a producer's acknowledgment every time pe-demo is
 * reseeded.
 */

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

function exampleContext(): ExampleJobContext {
  const weekStart = new Date("2026-09-21T00:00:00.000Z");
  let tokens = 0;
  return {
    id: (key) => `ex-${key}`,
    userId: "user-under-test",
    // Noon, so rolling "N days from now" windows land at noon too.
    now: new Date("2026-09-23T12:00:00.000Z"),
    weekStart,
    day: (offset) => new Date(weekStart.getTime() + offset * DAY_MS + 12 * HOUR_MS),
    at: (offset, hhmm) => {
      const [h, m] = hhmm.split(":").map(Number);
      return new Date(weekStart.getTime() + offset * DAY_MS + h * HOUR_MS + m * 60_000);
    },
    templateIds: {
      nda: "template-nda",
      "independent-contractor-agreement": "template-ica",
      "crew-deal-memo": "template-crew-deal-memo",
      "crew-invoice": "template-crew-invoice",
      "client-invoice": "template-client-invoice",
      "talent-release": "template-talent-release",
      "location-release": "template-location-release",
    },
    clientIds: {
      northstar: "client-northstar",
      harborPine: "client-harbor-pine",
      ridgeline: "client-ridgeline",
      mesquiteMain: "client-mesquite-main",
    },
    projectCreatedAt: {
      northstar: new Date("2026-07-20T15:00:00.000Z"),
      harborPine: new Date("2026-09-14T15:00:00.000Z"),
      ridgeline: new Date("2026-09-14T15:00:00.000Z"),
      mesquiteMain: new Date("2026-09-14T15:00:00.000Z"),
    },
    accessCode: () => `CODE${++tokens}`,
    viewToken: () => `VIEW${++tokens}`,
    shareToken: () => `SHARE${++tokens}`,
    internalBoardId: "internal-board",
  };
}

const SPECS: Array<[string, ExampleJobSpec]> = [
  ["northstar", northstarJobExtras],
  ["harbor-pine", harborPineJob],
  ["ridgeline", ridgelineJob],
  ["mesquite-main", mesquiteMainJob],
];

test("every example rights window gets the 60, 30 and 7 day alerts", () => {
  let windows = 0;
  let events = 0;
  for (const [name, spec] of SPECS) {
    const rows = spec(exampleContext());
    const windowRows = rows.rightsWindow ?? [];
    const eventRows = rows.expirationEvent ?? [];
    const windowIds = new Set(windowRows.map((row) => row.create.id));
    for (const window of windowRows) {
      const days = eventRows
        .filter((event) => event.create.rightsWindowId === window.create.id)
        .map((event) => event.create.daysBefore)
        .sort((a, b) => b - a);
      assert.deepEqual(days, [60, 30, 7], `${name} ${window.create.id}`);
    }
    for (const event of eventRows) {
      assert.ok(
        windowIds.has(event.create.rightsWindowId),
        `${name} ${event.create.id} points at a window this job does not write`,
      );
    }
    assert.equal(eventRows.length, 3 * windowRows.length, name);
    windows += windowRows.length;
    events += eventRows.length;
  }
  assert.equal(windows, 17);
  assert.equal(events, 51);
});

test("an example alert carries only its window and lookahead", () => {
  for (const [name, spec] of SPECS) {
    for (const event of spec(exampleContext()).expirationEvent ?? []) {
      assert.deepEqual(
        Object.keys(event.create).sort(),
        ["daysBefore", "id", "rightsWindowId"],
        `${name} ${event.create.id}: a reseed would clear a fired or acknowledged alert`,
      );
      assert.equal("update" in event, false, `${name} ${event.create.id} has its own update`);
    }
  }
});

test("example alert ids are unique across every job", () => {
  const ids = SPECS.flatMap(([, spec]) =>
    (spec(exampleContext()).expirationEvent ?? []).map((event) => event.create.id),
  );
  assert.equal(new Set(ids).size, ids.length);
});

test("the alerts match the app's lookaheads and are written after their windows", () => {
  assert.deepEqual([...RIGHTS_LOOKAHEAD_DAYS], [60, 30, 7]);
  const order: readonly string[] = EXAMPLE_JOB_MODEL_ORDER;
  assert.ok(order.indexOf("expirationEvent") > order.indexOf("rightsWindow"));
});
