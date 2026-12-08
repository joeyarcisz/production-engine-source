import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  getOpportunityIntelligence,
  NO_BID_LABEL,
  type OpportunityIntelligenceInput,
} from "../../lib/opportunity-intelligence";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const bareDeal: OpportunityIntelligenceInput = {
  title: "Spring spot",
  company: "Acme",
  stage: "lead",
  estimatedValueLow: null,
  estimatedValueHigh: null,
  lastTouch: null,
  nextAction: null,
  priority: null,
  notes: null,
  createdAt: "2026-09-01T00:00:00.000Z",
  updatedAt: "2026-09-01T00:00:00.000Z",
};

test("a deal with no estimate or brief reads as the shared no-bid label", () => {
  assert.equal(getOpportunityIntelligence(bareDeal).proposalStatus.label, NO_BID_LABEL);
});

test("a deal with an estimate does not read as the no-bid label", () => {
  const withEstimate = getOpportunityIntelligence({
    ...bareDeal,
    estimates: [{ status: "SENT", total: 12000, updatedAt: "2026-09-02T00:00:00.000Z" }],
  });
  assert.notEqual(withEstimate.proposalStatus.label, NO_BID_LABEL);
});

test("the Bids board counts bids out against the shared label, not a copy of its text", () => {
  // #550 renamed the label and left the board comparing against the old text,
  // which counted every active deal as having a bid out.
  const board = readFileSync(path.join(root, "components/admin/KanbanBoard.tsx"), "utf8");
  assert.match(board, /proposalStatus\.label !== NO_BID_LABEL/);
  assert.doesNotMatch(board, /proposalStatus\.label !== "/);
});
