import assert from "node:assert/strict";
import test from "node:test";

const scope = {
  tenantId: "synthetic-tenant", userId: "synthetic-producer", projectId: "synthetic-project",
  treatmentId: "version-2", baseFingerprint: "saved-fingerprint-2",
};

function snapshot() {
  return {
    direction: "Unsaved brief with a final keystroke X\n ",
    revision: "Keep this unsent revision Y\n ",
    revisionScope: "deck" as const,
    sources: [{ id: "source-1", name: "Full reference.txt", text: "Full source text ".repeat(1600), warnings: ["A source warning", "A second warning"] }],
    images: [{ id: "image-1", name: "Workshop reference.jpg", key: "treatment-assets/tenant/project/reference.jpg" }],
    activeSlot: "camera",
    detailsOpen: true,
    materialsOpen: true,
    view: "workspace" as const,
    showBlankEditor: true,
    manualDrafts: {
      camera: {
        slideId: "camera-2", slotKey: "camera", slideUpdatedAt: "2026-09-09T12:00:00.000Z",
        form: {
          kicker: "Unsaved kicker", heading: "Unsaved heading", body: "Unsaved body\nLast line",
          content: { columns: [{ title: "Camera", text: "Do not lose this nested page text" }], experience: { title: "Crew", text: "Nested experience" } },
          backgroundImageUrl: "/api/treatment/assets/private-image", backgroundCropPosition: "25% 80%",
          overlayDirection: "left", enabled: false,
        },
        metadata: null, formDirty: true, metaDirty: false,
      },
      cover: {
        slideId: "cover-2", slotKey: "cover", slideUpdatedAt: "2026-09-09T12:00:00.000Z",
        form: {
          kicker: "Cover kicker", heading: "Cover heading", body: "Cover body",
          content: { titleTop: "Top", titleAccent: "Accent", titleBottom: "Final title Z", primaryTagline: "Primary", secondaryTagline: "Secondary" },
          backgroundImageUrl: null, backgroundCropPosition: "center", overlayDirection: "bottom", enabled: true,
        },
        metadata: { clientName: "Edited client", partnershipCredit: "Edited partner", directorName: "Edited director Q", directorRole: "Edited role", tagline: "Edited tagline" },
        formDirty: true, metaDirty: true,
      },
    },
  };
}

// Dynamic loading lets the pre-implementation run report each missing behavior,
// rather than stopping the whole acceptance file at its first import.
const recovery = () => import("../../lib/treatment-draft-recovery");

test("private tab recovery retains every unsaved input, material, open panel and manual field", async () => {
  const { createTreatmentDraftStore } = await recovery();
  const store = createTreatmentDraftStore();
  const expected = snapshot();
  assert.equal(store.write(scope, expected), true);
  assert.deepEqual(store.read(scope), { status: "restored", draft: { scope, snapshot: expected } });
  assert.deepEqual(store.read(scope), { status: "restored", draft: { scope, snapshot: expected } }, "reading on remount must not consume unsaved work");
});

test("cached drafts do not alias live inputs or returned recovery values", async () => {
  const { createTreatmentDraftStore } = await recovery();
  const store = createTreatmentDraftStore();
  const draft = snapshot();
  const expected = structuredClone(draft);
  const originalScope = { ...scope };
  store.write(originalScope, draft);
  originalScope.baseFingerprint = "mutated-caller-scope";
  draft.sources[0].text = "caller mutated source";
  draft.sources[0].warnings.push("caller mutated warning");
  draft.images[0].key = "caller mutated image";
  draft.manualDrafts.camera.form.content.columns[0].text = "caller mutated page";
  draft.manualDrafts.cover.metadata.directorName = "caller mutated director";
  const first = store.read(scope);
  assert.deepEqual(first, { status: "restored", draft: { scope, snapshot: expected } });
  assert.equal(first.status, "restored");
  if (first.status !== "restored") return;
  first.draft.snapshot.sources[0].text = "reader mutated source";
  first.draft.snapshot.images[0].key = "reader mutated key";
  first.draft.snapshot.manualDrafts.cover.form.content.titleBottom = "reader mutated title";
  first.draft.snapshot.manualDrafts.cover.metadata!.directorName = "reader mutated director";
  assert.deepEqual(store.read(scope), { status: "restored", draft: { scope, snapshot: expected } });
});

for (const dimension of ["projectId", "treatmentId"] as const) test(`a draft is never returned to another ${dimension}`, async () => {
  const { createTreatmentDraftStore } = await recovery();
  const store = createTreatmentDraftStore();
  store.write(scope, snapshot());
  assert.deepEqual(store.read({ ...scope, [dimension]: `other-${dimension}` }), { status: "none" });
  assert.equal(store.read(scope).status, "restored");
});

for (const dimension of ["tenantId", "userId"] as const) test(`authenticated ${dimension} changes clear the former owner's private drafts`, async () => {
  const { createTreatmentDraftStore } = await recovery();
  const store = createTreatmentDraftStore();
  store.write(scope, snapshot());
  assert.deepEqual(store.read({ ...scope, [dimension]: `other-${dimension}` }), { status: "none" });
  assert.deepEqual(store.read(scope), { status: "none" });
});

test("a changed saved fingerprint exposes the old draft as a conflict and cannot auto-overwrite it", async () => {
  const { createTreatmentDraftStore } = await recovery();
  const store = createTreatmentDraftStore();
  const draft = snapshot();
  const changedBase = { ...scope, baseFingerprint: "another-producer-saved" };
  store.write(scope, draft);
  const conflict = { status: "conflict", draft: { scope, snapshot: draft } };
  assert.deepEqual(store.read(changedBase), conflict);
  assert.equal(store.write(changedBase, { ...snapshot(), direction: "Fresh server brief" }), false,
    "a remount effect must not replace unrecovered work with the fresh server base");
  assert.deepEqual(store.read(changedBase), conflict);
  assert.deepEqual(store.read(scope), { status: "restored", draft: { scope, snapshot: draft } });
});

test("explicit discard clears only the exact base and leaves other treatment drafts available", async () => {
  const { createTreatmentDraftStore } = await recovery();
  const store = createTreatmentDraftStore();
  const otherScope = { ...scope, treatmentId: "version-1", baseFingerprint: "saved-fingerprint-1" };
  store.write(scope, snapshot());
  store.write(otherScope, snapshot());
  store.clear({ ...scope, baseFingerprint: "wrong-base" });
  assert.equal(store.read(scope).status, "restored", "a stale cleanup may not clear the retained base");
  store.clear(scope);
  assert.deepEqual(store.read(scope), { status: "none" });
  assert.equal(store.read(otherScope).status, "restored");
});

test("a treatment that has not been created yet can recover within its exact authenticated project", async () => {
  const { createTreatmentDraftStore } = await recovery();
  const store = createTreatmentDraftStore();
  const newTreatment = { ...scope, treatmentId: null, baseFingerprint: null };
  assert.equal(store.write(newTreatment, snapshot()), true);
  assert.equal(store.read(newTreatment).status, "restored");
  assert.deepEqual(store.read(scope), { status: "none" });
  assert.deepEqual(store.read({ ...newTreatment, projectId: "other-project" }), { status: "none" });
});

test("private recovery lives only in the owning tab instance", async () => {
  const { createTreatmentDraftStore } = await recovery();
  const firstTab = createTreatmentDraftStore();
  const secondTab = createTreatmentDraftStore();
  firstTab.write(scope, snapshot());
  assert.deepEqual(secondTab.read(scope), { status: "none" });
  secondTab.write(scope, { ...snapshot(), direction: "Independent tab" });
  firstTab.clear(scope);
  const second = secondTab.read(scope);
  assert.equal(second.status, "restored");
  if (second.status === "restored") assert.equal(second.draft.snapshot.direction, "Independent tab");
});

test("the shared recovery singleton never holds client drafts in a server process", async () => {
  assert.equal(typeof window, "undefined");
  const { treatmentDraftStore } = await recovery();
  assert.equal(treatmentDraftStore.write(scope, snapshot()), false);
  assert.deepEqual(treatmentDraftStore.read(scope), { status: "none" });
});
