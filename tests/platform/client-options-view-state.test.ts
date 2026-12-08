import assert from "node:assert/strict";
import test from "node:test";

import { resolveClientOptionsScenarioMarkers } from "../../lib/client-options-view-state";

test("revision markers never create an approval claim", () => {
  assert.deepEqual(
    resolveClientOptionsScenarioMarkers({
      state: "pending",
      revisionParam: "1",
      scenarioParam: "B",
      scenarios: [{ key: "B", status: "REVISION_REQUESTED" }],
    }),
    {
      approvedScenario: undefined,
      revisedScenario: "B",
      commentedScenario: undefined,
    },
  );

  assert.deepEqual(
    resolveClientOptionsScenarioMarkers({
      state: "pending",
      scenarios: [
        {
          key: "B",
          status: "REVISION_REQUESTED",
          latestResponseAction: "revise",
        },
      ],
    }),
    {
      approvedScenario: undefined,
      revisedScenario: "B",
      commentedScenario: undefined,
    },
    "persisted revision evidence survives a reload without query markers",
  );
});

test("approval markers resolve only for an approved response", () => {
  assert.deepEqual(
    resolveClientOptionsScenarioMarkers({
      state: "approved",
      scenarioParam: "B",
      approvedScenarioKey: "B",
    }),
    {
      approvedScenario: "B",
      revisedScenario: undefined,
      commentedScenario: undefined,
    },
  );
  assert.deepEqual(
    resolveClientOptionsScenarioMarkers({
      state: "approved",
      approvedScenarioKey: "C",
    }),
    {
      approvedScenario: "C",
      revisedScenario: undefined,
      commentedScenario: undefined,
    },
  );
});

test("query markers without persisted evidence have no commercial meaning", () => {
  assert.deepEqual(
    resolveClientOptionsScenarioMarkers({
      state: "pending",
      revisionParam: "1",
      scenarioParam: "B",
      scenarios: [{ key: "B", status: "SENT" }],
    }),
    {
      approvedScenario: undefined,
      revisedScenario: undefined,
      commentedScenario: undefined,
    },
  );
  assert.deepEqual(
    resolveClientOptionsScenarioMarkers({
      state: "pending",
      scenarioParam: "B",
      approvedScenarioKey: "B",
      scenarios: [{ key: "B", status: "SENT" }],
    }),
    {
      approvedScenario: undefined,
      revisedScenario: undefined,
      commentedScenario: undefined,
    },
  );
});

test("comment markers resolve only from persisted comment evidence", () => {
  assert.deepEqual(
    resolveClientOptionsScenarioMarkers({
      state: "pending",
      scenarios: [
        { key: "B", status: "SENT", latestResponseAction: "comment" },
      ],
    }),
    {
      approvedScenario: undefined,
      revisedScenario: undefined,
      commentedScenario: "B",
    },
    "persisted comment evidence survives a reload without query markers",
  );

  assert.deepEqual(
    resolveClientOptionsScenarioMarkers({
      state: "pending",
      commentParam: "1",
      scenarioParam: "B",
      scenarios: [
        { key: "A", status: "SENT" },
        { key: "B", status: "SENT", latestResponseAction: "comment" },
      ],
    }),
    {
      approvedScenario: undefined,
      revisedScenario: undefined,
      commentedScenario: "B",
    },
  );

  assert.deepEqual(
    resolveClientOptionsScenarioMarkers({
      state: "pending",
      commentParam: "1",
      scenarioParam: "B",
      scenarios: [{ key: "B", status: "SENT" }],
    }),
    {
      approvedScenario: undefined,
      revisedScenario: undefined,
      commentedScenario: undefined,
    },
    "a query string alone must never invent a persisted response",
  );
});
