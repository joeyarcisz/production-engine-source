import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeAgingStage } from "../../lib/collections";
import {
  canTransitionPayrollCloseout,
  canTransitionVendorCloseout,
  isPayrollCloseoutTerminal,
  isVendorCloseoutTerminal,
} from "../../lib/wrap-status";

describe("wrap closeout state contracts", () => {
  it("supports vendor reconciliation and explicit post-close reopen", () => {
    assert.equal(canTransitionVendorCloseout("open", "reconciled"), true);
    assert.equal(canTransitionVendorCloseout("reconciled", "closed"), true);
    assert.equal(canTransitionVendorCloseout("closed", "reopened"), true);
    assert.equal(canTransitionVendorCloseout("closed", "reconciled"), false);
    assert.equal(isVendorCloseoutTerminal("closed"), true);
  });

  it("keeps payroll progression ordered and terminal", () => {
    assert.equal(canTransitionPayrollCloseout("open", "timecards_final"), true);
    assert.equal(canTransitionPayrollCloseout("timecards_final", "payroll_issued"), true);
    assert.equal(canTransitionPayrollCloseout("payroll_issued", "closed"), true);
    assert.equal(canTransitionPayrollCloseout("closed", "open"), false);
    assert.equal(isPayrollCloseoutTerminal("closed"), true);
  });
});

describe("collections aging", () => {
  const now = new Date("2026-07-10T12:00:00.000Z");
  const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);

  it("uses inclusive aging boundaries", () => {
    assert.equal(computeAgingStage(null, null, null, now), "current");
    assert.equal(computeAgingStage(daysAgo(30), null, null, now), "aging_30");
    assert.equal(computeAgingStage(daysAgo(31), null, null, now), "aging_60");
    assert.equal(computeAgingStage(daysAgo(90), null, null, now), "aging_90");
    assert.equal(computeAgingStage(daysAgo(91), null, null, now), "aging_over");
  });

  it("gives settled states precedence over elapsed time", () => {
    assert.equal(computeAgingStage(daysAgo(120), now, now, now), "paid");
    assert.equal(computeAgingStage(daysAgo(120), null, now, now), "written_off");
  });
});
