import assert from "node:assert/strict";
import test from "node:test";
import {
  DONOR_OPPORTUNITY_STAGE_VALUES,
  fromPeOpportunityStage,
  toPeOpportunityStage,
} from "../../lib/people/opportunity-stage";

test("all nine donor opportunity stages round-trip without collapsing", () => {
  for (const stage of DONOR_OPPORTUNITY_STAGE_VALUES) {
    assert.equal(fromPeOpportunityStage(toPeOpportunityStage(stage)), stage);
  }
});
