import assert from "node:assert/strict";
import { test } from "node:test";
import { buildWorkspaceAiMeta } from "../../lib/project-engine/ai-meta";

const time = (seconds: number) => new Date(Date.UTC(2026, 8, 13, 4, 0, seconds));
const generated = {
  parsedBriefAt: time(1), inputsChangedAt: null, scopeCorrectionAt: null,
  snapshotCreatedAt: time(2), estimateCreatedAt: time(3), updatedAt: time(4),
};

test("system persistence and completion do not invalidate generated output", () => {
  for (const updatedAt of [time(4), time(20)]) {
    const persisted = { ...generated, updatedAt };
    const meta = buildWorkspaceAiMeta(persisted);
    for (const section of Object.values(meta)) assert.equal(section.isStale, false);
  }
});

test("material producer edits invalidate older outputs, not missing output", () => {
  const meta = buildWorkspaceAiMeta({ ...generated, inputsChangedAt: time(5) });
  for (const section of Object.values(meta)) assert.equal(section.isStale, true);
  const absent = buildWorkspaceAiMeta({ ...generated, parsedBriefAt: null,
    snapshotCreatedAt: null, estimateCreatedAt: null, inputsChangedAt: time(5) });
  for (const section of Object.values(absent)) assert.equal(section.isStale, false);
});

test("new parse invalidates dependent scope and estimate; new scope invalidates estimate", () => {
  const parsed = buildWorkspaceAiMeta({ ...generated, parsedBriefAt: time(5) });
  assert.equal(parsed.parse.isStale, false);
  assert.equal(parsed.scope.isStale, true);
  assert.equal(parsed.scenarios.isStale, true);
  assert.equal(parsed.estimate.isStale, true);
  const scoped = buildWorkspaceAiMeta({ ...generated, snapshotCreatedAt: time(5) });
  assert.equal(scoped.scope.isStale, false);
  assert.equal(scoped.estimate.isStale, true);
});

test("explicit corrections keep provenance and invalidate dependent output", () => {
  const meta = buildWorkspaceAiMeta({ ...generated, scopeCorrectionAt: time(5) });
  assert.equal(meta.scope.isStale, true);
  assert.match(meta.scope.staleReason!, /corrected/);
  assert.equal(meta.estimate.isStale, true);
  assert.equal(meta.parse.isStale, false);
});
