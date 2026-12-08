import React from "react";
import { createRoot } from "react-dom/client";
import ProjectEngineWorkspace, { type WorkspaceInitial } from "../../../components/admin/ProjectEngineWorkspace";

const fresh = { aiRanAt: null, isStale: false, staleReason: null };
let initial: WorkspaceInitial = {
  id: "synthetic-brief", title: "Synthetic intake", status: "analyzing", updatedAt: new Date().toISOString(),
  rawText: "One interview", market: "Austin", agency: "", targetStartDate: null, targetEndDate: null,
  budgetHint: 1000, projectTypeHint: "interview", scopeCorrectionNotes: null, scopeCorrectionAt: null,
  contact: null, project: null, bridge: { isPromoted: false, isBrokenPromotion: false, stageLabel: "Intake",
    productionPhaseLabel: null, productionDeleted: false, productionClosed: false, productionStateLabel: null },
  intakeReview: { completenessScore: 30, checklistCount: 3, needsAttentionCount: 2 },
  aiMeta: { parse: fresh, scope: fresh, scenarios: fresh, estimate: fresh },
  integrity: { flags: [], headlineIsExpired: false, headlineIsDeclined: false, headlineEstimateNumber: null, headlineTotalCents: null },
  hasSnapshot: false, packet: null, bidScenarios: [], primaryEstimateId: null,
};
const root = createRoot(document.getElementById("root")!);
const fixture = {
  refreshes: 0,
  next: {} as Partial<WorkspaceInitial>,
  failRefresh: false,
  render(patch: Partial<WorkspaceInitial>) { initial = { ...initial, ...patch }; root.render(<ProjectEngineWorkspace initial={initial} />); },
  unmount() { root.unmount(); },
};
Object.assign(window, { intakeFixture: fixture, intakeRouter: {
  refresh() {
    fixture.refreshes++;
    if (fixture.failRefresh) return;
    fixture.render(fixture.next);
  },
  push() {}, prefetch() {}, replace() {},
} });
fixture.render({});
