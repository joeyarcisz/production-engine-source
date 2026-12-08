import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import ts from "typescript";
import * as adminFetch from "../../lib/admin-fetch";
import { requestProjectNavigation } from "../../lib/treatment-navigation";
import { createTreatmentDraftStore, type TreatmentDraftSnapshot, type TreatmentManualDraft } from "../../lib/treatment-draft-recovery";
import type { TreatmentWithSlides } from "../../app/app/production/projects/[id]/treatment/TreatmentBuilderClient";

const workspace = "app/app/production/projects/[id]/treatment";
const runtimeRequire = createRequire(import.meta.url);
const originalBrief = "Observe an ordinary day at the workshop with a small documentary crew.";
const editedBrief = "Follow one apprentice learning to repair a bicycle with an experienced mechanic.";
const instruction = "Make the approach quieter and more observational.";
const date = "2026-09-09T12:00:00.000Z";

function treatment(overrides: Partial<TreatmentWithSlides> = {}): TreatmentWithSlides {
  return {
    id: "version-2", projectId: "synthetic-project", version: 2, title: "The workshop", status: "DRAFT",
    clientName: "Synthetic Client", partnershipCredit: null, directorName: null, directorRole: null, tagline: null,
    viewToken: null, viewTokenExpiresAt: null, createdAt: date, updatedAt: date, createdBy: "Synthetic producer",
    fingerprint: "fingerprint-2", files: [],
    agentContext: { direction: originalBrief, sources: [], images: [], reviewNotes: [], requestId: "c6d25b38-ab6c-494d-8a1e-97a8c0e6c258" },
    slides: [{ id: "cover-2", slotKey: "cover", layoutType: "COVER", sortOrder: 0, enabled: true,
      kicker: null, heading: "The workshop", body: null, content: { titleTop: "The workshop" },
      backgroundImageUrl: null, backgroundCropPosition: null, overlayDirection: null, createdAt: date, updatedAt: date }],
    ...overrides,
  };
}

type Element = ReactElement<Record<string, unknown> & { children?: ReactNode }>;
function elements(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Element["props"]>(node) || node.props.hidden) return [];
  return [node, ...elements(node.props.children)];
}
function text(node: ReactNode): string {
  if (Array.isArray(node)) return node.map(text).join("");
  if (isValidElement<Element["props"]>(node)) return node.props.hidden ? "" : text(node.props.children);
  return typeof node === "string" || typeof node === "number" ? String(node) : "";
}

// Execute the actual component, JSX event handlers and state updates. The host
// replaces React scheduling/DOM effects and external I/O, not handler logic.
function mount(name: string, props: Record<string, unknown>, respond: (url: string, init?: RequestInit) => unknown, options: {
  effects?: boolean;
  recoveryStore?: unknown;
  exportName?: string;
  confirmResult?: boolean;
  validationFixture?: () => TreatmentWithSlides;
} = {}) {
  const slots: unknown[] = [];
  let cursor = 0;
  let changed = false;
  const effectQueue: Array<() => void> = [];
  const effectIndices = new Set<number>();
  const cleanups = new Map<number, () => void>();
  const requests: Array<{ url: string; init?: RequestInit; body: Record<string, unknown> }> = [];
  const validationRequests: Array<{ url: string; init?: RequestInit }> = [];
  const confirmations: unknown[] = [];
  const messages: string[] = [];
  const navigationTarget = Object.assign(new EventTarget(), { location: { href: "https://production.example/app/production/projects/synthetic-project/treatment", origin: "https://production.example", assign() {} } });
  const documentTarget = new EventTarget();
  const router = { push() {} };
  const confirm = async (value: unknown) => { confirmations.push(value); return options.confirmResult ?? false; };
  function state<T>(initial: T | (() => T)): [T, (next: T | ((previous: T) => T)) => void] {
    const index = cursor++;
    if (!(index in slots)) {
      const cell = { value: typeof initial === "function" ? (initial as () => T)() : initial, set: (next: T | ((previous: T) => T)) => {
        const value = typeof next === "function" ? (next as (previous: T) => T)(cell.value) : next;
        if (!Object.is(value, cell.value)) changed = true;
        cell.value = value;
      } };
      slots[index] = cell;
    }
    const cell = slots[index] as { value: T; set: (next: T | ((previous: T) => T)) => void };
    return [cell.value, cell.set];
  }
  const sameDeps = (previous?: unknown[], next?: unknown[]) => Boolean(previous && next && previous.length === next.length && previous.every((value, index) => Object.is(value, next[index])));
  function memo<T>(fn: () => T, deps?: unknown[]) {
    const index = cursor++;
    const previous = slots[index] as { value: T; deps?: unknown[] } | undefined;
    if (!previous || !sameDeps(previous.deps, deps)) slots[index] = { value: fn(), deps };
    return (slots[index] as { value: T }).value;
  }
  function effect(fn: () => void | (() => void), deps?: unknown[]) {
    const index = cursor++;
    if (!options.effects) return;
    effectIndices.add(index);
    const previous = slots[index] as { deps?: unknown[] } | undefined;
    if (previous && sameDeps(previous.deps, deps)) return;
    slots[index] = { deps };
    effectQueue.push(() => { cleanups.get(index)?.(); const cleanup = fn(); if (cleanup) cleanups.set(index, cleanup); else cleanups.delete(index); });
  }
  const file = path.resolve(workspace, `${name}.tsx`);
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const exports: Record<string, (props: Record<string, unknown>) => ReactNode> = {};
  const executable = outputText + (options.exportName ? `\nexports.testSubject = ${options.exportName};` : "");
  const moduleRequire = (id: string): unknown => {
    if (id === "react") return { useState: state, useRef: (initial: unknown) => state({ current: initial })[0], useCallback: (fn: unknown, deps?: unknown[]) => memo(() => fn, deps), useEffect: effect, useLayoutEffect: effect, useMemo: memo };
    if (id === "next/navigation") return { useRouter: () => router };
    if (id === "sonner") return { toast: { success: (message: string) => messages.push(message), error: (message: string) => messages.push(message) } };
    if (id === "@/lib/admin-fetch") return { ...adminFetch, adminJson: async (url: string, init?: RequestInit) => {
      // Existing mutation assertions retain their meaning. Their ordinary
      // server-read fixture is explicit and separately observable; the new
      // pending/failure/conflict tests supply no auto-resolving fixture.
      if (options.validationFixture && init?.method === "GET") {
        validationRequests.push({ url, init });
        return { treatment: options.validationFixture() };
      }
      requests.push({ url, init, body: init?.body ? JSON.parse(String(init.body)) : {} });
      return respond(url, init);
    } };
    if (id === "@/components/admin/ConfirmDialog") return { useConfirmDialog: () => ({ confirm, ConfirmDialogEl: null }) };
    if (id === "@/lib/treatment-draft-recovery" && options.recoveryStore) return { ...runtimeRequire(path.resolve("lib/treatment-draft-recovery.ts")), treatmentDraftStore: options.recoveryStore };
    if (id === "@/components/admin/AdminPaper") return { AdminPaperPage: "main" };
    if (id === "./TreatmentMaterials") {
      const materialFile = path.resolve(workspace, "TreatmentMaterials.tsx");
      const compiled = ts.transpileModule(readFileSync(materialFile, "utf8"), { fileName: materialFile,
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } });
      const named: Record<string, unknown> = {};
      new Function("require", "exports", compiled.outputText)(moduleRequire, named);
      return { __esModule: true, ...named, default: "TreatmentMaterials" };
    }
    if (id.startsWith("./")) return id.endsWith(".module.css")
      ? { __esModule: true, default: new Proxy({}, { get: (_target, key) => String(key) }) }
      : { __esModule: true, default: id.slice(2) };
    return runtimeRequire(id.startsWith("@/") ? path.resolve(id.slice(2)) : id);
  };
  new Function("require", "exports", "requestAnimationFrame", "window", "document", executable)(moduleRequire, exports, () => 0, navigationTarget, documentTarget);
  const render = () => {
    for (let pass = 0; pass < 30; pass += 1) {
      cursor = 0; changed = false;
      const result = (exports.testSubject ?? exports.default)(props);
      while (effectQueue.length) effectQueue.shift()!();
      if (!changed) return result;
    }
    throw new Error("The component did not settle after its effects");
  };
  const find = (predicate: (element: Element) => boolean) => {
    const match = elements(render()).find(predicate);
    assert.ok(match, "Expected rendered control was not found");
    return match;
  };
  return {
    requests, validationRequests, confirmations, messages, render, find, navigationTarget,
    unmount() { for (const cleanup of cleanups.values()) cleanup(); cleanups.clear(); },
    reconnect() {
      for (const cleanup of cleanups.values()) cleanup();
      cleanups.clear();
      // History may restart effects while retaining the selected version and
      // input state. Only effect subscriptions are recreated here.
      for (const index of effectIndices) delete slots[index];
      return render();
    },
    async click(label: string) {
      render();
      await new Promise<void>((resolve) => setImmediate(resolve));
      const control = find((element) => element.type === "button" && text(element) === label);
      assert.ok(!control.props.disabled, `${label} must be enabled`);
      await (control.props.onClick as () => unknown)();
      await new Promise<void>((resolve) => setImmediate(resolve));
    },
    change(id: string, value: string) { (find((element) => element.props.id === id).props.onChange as (event: { target: { value: string } }) => void)({ target: { value } }); },
    value(id: string) { return find((element) => element.props.id === id).props.value; },
  };
}

function mountWorkspace(respond: (url: string, init?: RequestInit) => unknown, initialTreatment = treatment()) {
  return mount("TreatmentBuilderClient", { projectId: "synthetic-project", projectTitle: "The workshop", projectClientName: "Synthetic Client", initialTreatment, initialVersions: [{ ...initialTreatment, files: [] }] }, respond, { effects: true, validationFixture: () => initialTreatment });
}
async function editInputs(client: ReturnType<typeof mountWorkspace>, scope: "page" | "deck") {
  await client.click("Sources & direction (0)");
  client.change("treatment-direction", editedBrief);
  client.change("treatment-revision", instruction);
  if (scope === "deck") await client.click("Change the whole treatment instead");
}

test("whole-treatment revision sends the edited brief separately from its instruction", async () => {
  const saved = treatment({ id: "version-3", version: 3, agentContext: { ...treatment().agentContext!, direction: editedBrief } });
  const client = mountWorkspace(() => ({ treatment: saved }));
  await editInputs(client, "deck");
  await client.click("Revise whole treatment");
  assert.equal(client.requests.length, 1);
  assert.equal(client.requests[0].body.direction, instruction);
  assert.equal(client.requests[0].body.briefDirection, editedBrief);
  assert.equal(client.requests[0].body.slotKey, undefined);
  await client.click("Sources & direction (0)");
  assert.equal(client.value("treatment-direction"), editedBrief);
  assert.equal(client.value("treatment-revision"), "");
});

test("page revision omits the brief and retains the local edit as unsaved after success", async () => {
  const client = mountWorkspace(() => ({ treatment: treatment({ id: "version-3", version: 3 }) }));
  await editInputs(client, "page");
  await client.click("Revise this page");
  assert.equal(client.requests.length, 1);
  assert.equal(client.requests[0].body.slotKey, "cover");
  assert.equal(client.requests[0].body.direction, instruction);
  assert.equal("briefDirection" in client.requests[0].body, false);
  await client.click("Sources & direction (0)");
  assert.equal(client.value("treatment-direction"), editedBrief);
  assert.equal(client.value("treatment-revision"), "");
  await client.click("Versions (2)");
  const versions = client.find((element) => element.type === "VersionsPanel");
  assert.equal(await (versions.props.onBeforeOpen as () => Promise<boolean>)(), false);
  assert.equal(client.confirmations.length, 1, "the edited brief must still count as unsaved work");
});

for (const scope of ["page", "deck"] as const) test(`failed ${scope} revision retains the edited brief and instruction`, async () => {
  const client = mountWorkspace(() => { throw new adminFetch.AdminFetchError("Synthetic generation unavailable", 502, null); });
  await editInputs(client, scope);
  await client.click(scope === "page" ? "Revise this page" : "Revise whole treatment");
  assert.equal(client.value("treatment-direction"), editedBrief);
  assert.equal(client.value("treatment-revision"), instruction);
  assert.match(text(client.render()), /Synthetic generation unavailable/);
});

test("opening a historical version offers a draft copy in Share without the email controls", async () => {
  const historical = treatment({ id: "version-1", version: 1, status: "SUPERSEDED", fingerprint: "fingerprint-1" });
  const client = mountWorkspace(() => ({ treatment: treatment({ id: "version-3", version: 3 }) }));
  await client.click("Versions (1)");
  (client.find((element) => element.type === "VersionsPanel").props.onOpened as (next: TreatmentWithSlides) => void)(historical);
  await client.click("Share");
  assert.match(text(client.render()), /historical[\s\S]*cannot be emailed/i);
  assert.equal(elements(client.render()).some((element) => element.type === "ShareControls"), false);
  await client.click("Make a new draft");
  assert.deepEqual(client.requests.map(({ url, init, body }) => ({ url, method: init?.method, body })), [{
    url: "/api/production/projects/synthetic-project/treatment", method: "POST",
    body: { baseTreatmentId: historical.id, baseFingerprint: historical.fingerprint },
  }]);
  assert.match(text(client.render()), /Version 3 is a new draft/);
});

for (const status of ["DRAFT", "SUBMITTED"] as const) test(`${status} share action visibly emails the project client`, async () => {
  const saved = treatment({ status });
  let updated: TreatmentWithSlides | undefined;
  const client = mount("ShareControls", { projectId: saved.projectId, treatment: saved, onTreatmentUpdated: (next: TreatmentWithSlides) => { updated = next; } }, () => ({ treatment: { status: "SUBMITTED", viewToken: "synthetic-link", viewTokenExpiresAt: date } }));
  assert.match(text(client.render()), /email[\s\S]*project client/i);
  await client.click(status === "DRAFT" ? "Email treatment to client" : "Email new link to client");
  assert.equal(client.requests[0].url, `/api/production/projects/${saved.projectId}/treatment/${saved.id}/send`);
  assert.equal(client.requests[0].init?.method, "POST");
  assert.equal(updated?.status, "SUBMITTED");
  assert.equal(updated?.slides, saved.slides);
  assert.equal(updated?.viewToken, "synthetic-link");
  assert.match(client.messages[0], /email/i);
});

function draftScope(saved = treatment()) {
  return { tenantId: "synthetic-tenant", userId: "synthetic-producer", projectId: saved.projectId, treatmentId: saved.id, baseFingerprint: saved.fingerprint! };
}
function manualDraft(): TreatmentManualDraft {
  return {
    slideId: "cover-2", slotKey: "cover", slideUpdatedAt: date,
    form: { kicker: "Edited kicker", heading: "Edited page heading", body: "Edited body", content: { titleTop: "Edited top", titleAccent: "Edited accent", titleBottom: "Final title Z" },
      backgroundImageUrl: "/api/treatment/assets/private-image", backgroundCropPosition: "25% 80%", overlayDirection: "left", enabled: false },
    metadata: { clientName: "Edited client", partnershipCredit: "Edited partner", directorName: "Edited director Q", directorRole: "Edited role", tagline: "Edited tagline" },
    formDirty: true, metaDirty: true,
  };
}
function workspaceDraft(overrides: Partial<TreatmentDraftSnapshot> = {}): TreatmentDraftSnapshot {
  return {
    direction: editedBrief, revision: instruction, revisionScope: "deck",
    sources: [{ id: "source-1", name: "Reference.txt", text: "Complete source text\nFinal character X", warnings: ["Original source warning"] }],
    images: [{ id: "image-1", name: "Reference.jpg", key: "private/reference-image" }],
    activeSlot: "cover", detailsOpen: true, materialsOpen: true, view: "workspace", showBlankEditor: false,
    manualDrafts: { cover: manualDraft() }, ...overrides,
  };
}
function recoveringWorkspace(store: ReturnType<typeof createTreatmentDraftStore>, saved = treatment(), respond: (url: string, init?: RequestInit) => unknown = () => { throw new Error("Unexpected save"); }, confirmResult = false) {
  return mount("TreatmentBuilderClient", {
    projectId: saved.projectId, projectTitle: "The workshop", projectClientName: "Synthetic Client",
    tenantId: "synthetic-tenant", userId: "synthetic-producer", initialTreatment: saved, initialVersions: [{ ...saved, files: [] }],
  }, respond, { effects: true, recoveryStore: store, confirmResult, validationFixture: () => saved });
}

test("workspace remount restores all materials, revision scope, details and the complete manual draft", () => {
  const store = createTreatmentDraftStore();
  const expected = workspaceDraft();
  store.write(draftScope(), expected);
  const client = recoveringWorkspace(store);
  assert.equal(client.value("treatment-direction"), expected.direction);
  assert.equal(client.value("treatment-revision"), expected.revision);
  assert.match(text(client.render()), /Change only this page instead/);
  const materials = client.find((element) => element.type === "TreatmentMaterials");
  assert.deepEqual(materials.props.sources, expected.sources);
  assert.deepEqual(materials.props.images, expected.images);
  const editor = client.find((element) => element.type === "SlideEditor");
  assert.deepEqual(editor.props.initialDraft, expected.manualDrafts.cover);
  client.unmount();
  assert.equal(store.read(draftScope()).status, "restored");
});

test("workspace captures the final input and manual-editor callback before fallback unmount", async () => {
  const store = createTreatmentDraftStore();
  const client = recoveringWorkspace(store);
  await client.click("Sources & direction (0)");
  client.change("treatment-direction", `${editedBrief} final X`);
  client.change("treatment-revision", `${instruction} final Y`);
  await client.click("Change the whole treatment instead");
  const materials = client.find((element) => element.type === "TreatmentMaterials");
  (materials.props.onSourceAdded as (source: unknown) => void)(workspaceDraft().sources[0]);
  (materials.props.onImageAdded as (image: unknown) => void)(workspaceDraft().images[0]);
  await client.click("Edit details");
  const editor = client.find((element) => element.type === "SlideEditor");
  assert.equal(typeof editor.props.onDraftChange, "function");
  (editor.props.onDraftChange as (draft: TreatmentManualDraft) => void)(manualDraft());
  client.change("treatment-revision", `${instruction} final YZ`);
  client.unmount();
  const returned = recoveringWorkspace(store);
  assert.equal(returned.value("treatment-direction"), `${editedBrief} final X`);
  assert.equal(returned.value("treatment-revision"), `${instruction} final YZ`);
  assert.deepEqual(returned.find((element) => element.type === "SlideEditor").props.initialDraft, manualDraft());
  assert.deepEqual(returned.find((element) => element.type === "TreatmentMaterials").props.sources, workspaceDraft().sources);
  assert.deepEqual(returned.find((element) => element.type === "TreatmentMaterials").props.images, workspaceDraft().images);
  returned.unmount();
});

test("workspace surfaces a changed-base recovery conflict without applying the stale inputs", async () => {
  const store = createTreatmentDraftStore();
  store.write(draftScope(), workspaceDraft());
  const latest = treatment({ fingerprint: "another-producer-saved" });
  const client = recoveringWorkspace(store, latest);
  const conflict = elements(client.render()).find((element) => element.props.role === "alert" && /unsaved|recover/i.test(text(element)));
  assert.ok(conflict, "a changed base must present a visible recovery conflict");
  const materialsButton = elements(client.render()).find((element) => element.type === "button" && /Sources & direction/.test(text(element)));
  if (materialsButton?.props["aria-expanded"] === false) await client.click(text(materialsButton));
  assert.equal(client.value("treatment-direction"), originalBrief);
  assert.equal(client.value("treatment-revision"), "");
  assert.equal(store.read(draftScope(latest)).status, "conflict");
  assert.deepEqual(client.requests, []);
  client.unmount();
});

for (const scope of ["page", "deck"] as const) test(`failed ${scope} revision retains the private recovery copy through unmount`, async () => {
  const store = createTreatmentDraftStore();
  const expected = workspaceDraft({ manualDrafts: {}, detailsOpen: false, revisionScope: scope });
  store.write(draftScope(), expected);
  const client = recoveringWorkspace(store, treatment(), () => { throw new adminFetch.AdminFetchError("Synthetic save failure", 502, null); });
  await client.click(scope === "page" ? "Revise this page" : "Revise whole treatment");
  client.render(); client.unmount();
  const recovered = store.read(draftScope());
  assert.equal(recovered.status, "restored");
  if (recovered.status === "restored") assert.deepEqual(recovered.draft.snapshot, expected);
});

for (const scope of ["page", "deck"] as const) test(`successful ${scope} revision clears only the inputs included in that save`, async () => {
  const store = createTreatmentDraftStore();
  const inputs = workspaceDraft({ manualDrafts: {}, detailsOpen: false, revisionScope: scope });
  store.write(draftScope(), inputs);
  const saved = treatment({ id: "version-3", version: 3, fingerprint: "saved-fingerprint-3", agentContext: { ...treatment().agentContext!,
    direction: scope === "page" ? originalBrief : editedBrief, sources: inputs.sources, images: inputs.images } });
  const client = recoveringWorkspace(store, treatment(), () => ({ treatment: saved }));
  await client.click(scope === "page" ? "Revise this page" : "Revise whole treatment");
  client.render(); client.unmount();
  assert.deepEqual(store.read(draftScope()), { status: "none" });
  const recovered = store.read(draftScope(saved));
  if (scope === "deck") assert.deepEqual(recovered, { status: "none" }, "the whole save acknowledged every edited input");
  else {
    assert.equal(recovered.status, "restored", "page save does not acknowledge the independently edited brief");
    if (recovered.status !== "restored") return;
    assert.equal(recovered.draft.snapshot.direction, editedBrief);
    assert.equal(recovered.draft.snapshot.revision, "");
    assert.deepEqual(recovered.draft.snapshot.sources, inputs.sources);
    assert.deepEqual(recovered.draft.snapshot.images, inputs.images);
  }
});

test("an explicitly discarded route leave cannot repopulate private recovery during cleanup", async () => {
  const store = createTreatmentDraftStore();
  store.write(draftScope(), workspaceDraft());
  const client = recoveringWorkspace(store, treatment(), undefined, true);
  client.render();
  const destinations: string[] = [];
  requestProjectNavigation("/app/production/projects/synthetic-project/book", (href) => destinations.push(href), client.navigationTarget);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(client.confirmations.length, 1);
  assert.deepEqual(destinations, ["/app/production/projects/synthetic-project/book"]);
  client.unmount();
  assert.deepEqual(store.read(draftScope()), { status: "none" });
});

function fieldControl(client: ReturnType<typeof mount>, label: string) {
  const field = client.find((element) => element.props.label === label);
  const control = elements(field.props.children).find((element) => ["input", "textarea", "select"].includes(String(element.type)));
  assert.ok(control, `Missing ${label} control`);
  return control;
}

test("manual page and credits editors restore every retained field through the real editor props", () => {
  const draft = manualDraft();
  const client = mount("SlideEditor", { projectId: "synthetic-project", treatmentId: "version-2", treatment: treatment(), slide: treatment().slides[0],
    initialDraft: draft, onDraftChange() {}, onDirtyChange() {}, onSlideUpdated() {}, onTreatmentUpdated() {} }, () => { throw new Error("Unexpected save"); }, { effects: true });
  for (const [label, expected] of [["Section label", draft.form.kicker], ["Heading", draft.form.heading], ["Description", draft.form.body], ["Image framing", draft.form.backgroundCropPosition], ["Shade behind text", draft.form.overlayDirection]]) {
    assert.equal(fieldControl(client, label).props.value, expected);
  }
  assert.deepEqual(client.find((element) => typeof element.type === "function" && element.type.name === "LayoutContentEditor").props.content, draft.form.content);
  assert.equal(client.find((element) => element.type === "input" && element.props.type === "checkbox").props.checked, false);
  assert.equal(client.find((element) => element.type === "img").props.src, draft.form.backgroundImageUrl);
  const meta = client.find((element) => typeof element.type === "function" && element.type.name === "CoverTreatmentMeta");
  const credits = mount("SlideEditor", meta.props, () => { throw new Error("Unexpected save"); }, { effects: true, exportName: "CoverTreatmentMeta" });
  for (const [label, expected] of [["Client name (cover footer)", draft.metadata!.clientName], ["Partnership credit", draft.metadata!.partnershipCredit], ["Director name", draft.metadata!.directorName], ["Director role", draft.metadata!.directorRole], ["Tagline", draft.metadata!.tagline]]) {
    assert.equal(fieldControl(credits, label).props.value, expected);
  }
  credits.unmount(); client.unmount();
});

for (const succeeds of [false, true]) test(`${succeeds ? "successful" : "failed"} page save acknowledges only the manual page fields`, async () => {
  const draft = { ...manualDraft(), metadata: null, metaDirty: false };
  const snapshots: TreatmentManualDraft[] = [];
  const updated: unknown[] = [];
  const client = mount("SlideEditor", { projectId: "synthetic-project", treatmentId: "version-2", treatment: treatment(), slide: treatment().slides[0],
    initialDraft: draft, onDraftChange: (next: TreatmentManualDraft) => snapshots.push(structuredClone(next)), onDirtyChange() {}, onSlideUpdated: (next: unknown) => updated.push(next), onTreatmentUpdated() {} },
  () => {
    if (!succeeds) throw new adminFetch.AdminFetchError("Synthetic page save failure", 502, null);
    return { slide: { ...treatment().slides[0], ...draft.form, heading: "Final page edit X", updatedAt: "2026-09-09T12:01:00.000Z" } };
  }, { effects: true });
  (fieldControl(client, "Heading").props.onChange as (event: unknown) => void)({ target: { value: "Final page edit X" } });
  assert.equal(snapshots.at(-1)?.form.heading, "Final page edit X", "the input callback must synchronously retain its final edit");
  await client.click("Save page");
  client.render();
  assert.equal(fieldControl(client, "Heading").props.value, "Final page edit X");
  assert.equal(snapshots.at(-1)?.formDirty, !succeeds);
  assert.equal(snapshots.at(-1)?.metaDirty, false);
  assert.equal(updated.length, succeeds ? 1 : 0);
  if (!succeeds) assert.match(text(client.render()), /Synthetic page save failure/);
  client.unmount();
});

for (const succeeds of [false, true]) test(`${succeeds ? "successful" : "failed"} credits save preserves the independently edited page`, async () => {
  const draft = manualDraft();
  const snapshots: TreatmentManualDraft[] = [];
  const props = { projectId: "synthetic-project", treatmentId: "version-2", treatment: treatment(), slide: treatment().slides[0],
    initialDraft: draft, onDraftChange: (next: TreatmentManualDraft) => snapshots.push(structuredClone(next)), onDirtyChange() {}, onSlideUpdated() {},
    onTreatmentUpdated(next: TreatmentWithSlides) { props.treatment = next; if (metaProps) metaProps.treatment = next; },
  };
  const client = mount("SlideEditor", props, () => { throw new Error("Unexpected page save"); }, { effects: true });
  const metaProps: Record<string, unknown> = { ...client.find((element) => typeof element.type === "function" && element.type.name === "CoverTreatmentMeta").props };
  const credits = mount("SlideEditor", metaProps, () => {
    if (!succeeds) throw new adminFetch.AdminFetchError("Synthetic credits save failure", 502, null);
    return { treatment: treatment({ ...draft.metadata!, directorName: "Final director edit Q", updatedAt: "2026-09-09T12:01:00.000Z" }) };
  }, { effects: true, exportName: "CoverTreatmentMeta" });
  (fieldControl(credits, "Director name").props.onChange as (event: unknown) => void)({ target: { value: "Final director edit Q" } });
  assert.equal(snapshots.at(-1)?.metadata?.directorName, "Final director edit Q", "the credits callback must synchronously retain its final edit");
  await credits.click("Save credits");
  credits.render(); client.render();
  assert.equal(snapshots.at(-1)?.formDirty, true, "saving credits must never acknowledge unsaved page content");
  assert.deepEqual(snapshots.at(-1)?.form, draft.form);
  assert.equal(snapshots.at(-1)?.metaDirty, !succeeds);
  assert.equal(fieldControl(credits, "Director name").props.value, "Final director edit Q");
  if (!succeeds) assert.match(text(credits.render()), /Synthetic credits save failure/);
  credits.unmount(); client.unmount();
});

const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));
function pendingResponse() {
  let resolve!: (value: unknown) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<unknown>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function checkedWorkspace(store: ReturnType<typeof createTreatmentDraftStore>, respond: (url: string, init?: RequestInit) => unknown, confirmResult = false) {
  const saved = treatment();
  return mount("TreatmentBuilderClient", { ...draftScope(saved), projectTitle: "The workshop", projectClientName: "Synthetic Client", initialTreatment: saved, initialVersions: [{ ...saved, files: [] }] }, respond, { effects: true, recoveryStore: store, confirmResult });
}
function anyEnabledManualEditor(node: ReactNode, ancestorDisabled = false): boolean {
  if (Array.isArray(node)) return node.some((item) => anyEnabledManualEditor(item, ancestorDisabled));
  if (!isValidElement<Element["props"]>(node) || node.props.hidden) return false;
  const disabled = ancestorDisabled || Boolean(node.props.disabled);
  return (node.type === "SlideEditor" && !disabled) || anyEnabledManualEditor(node.props.children, disabled);
}

test("cached history return validates the saved treatment with no-store before enabling mutations", async () => {
  const store = createTreatmentDraftStore();
  const inputs = workspaceDraft();
  store.write(draftScope(), inputs);
  const validation = pendingResponse();
  const client = checkedWorkspace(store, () => validation.promise);
  const pending = client.render();
  assert.equal(client.requests.length, 1, "cached initial props must not count as a current saved-base read");
  assert.equal(client.requests[0].init?.method, "GET");
  assert.equal(client.requests[0].init?.cache, "no-store");
  assert.equal(client.requests[0].url, "/api/production/projects/synthetic-project/treatment/version-2");
  assert.equal(anyEnabledManualEditor(pending), false, "page details and credits stay blocked while the saved base is unknown");
  assert.ok(client.find((element) => element.type === "button" && /Revise whole treatment/.test(text(element))).props.disabled);
  const materials = client.find((element) => element.type === "TreatmentMaterials");
  assert.ok(materials.props.disabled, "image mutation must also be blocked during validation");
  assert.equal(store.read(draftScope()).status, "restored");
  validation.resolve({ treatment: treatment() });
  await nextTurn();
  assert.equal(anyEnabledManualEditor(client.render()), true);
  assert.equal(client.value("treatment-direction"), inputs.direction);
  assert.deepEqual(client.find((element) => element.type === "SlideEditor").props.initialDraft, inputs.manualDrafts.cover);
  client.unmount();
});

test("history effect reconnect validates the selected historical version and settles its pending state", async (context) => {
  const initial = treatment();
  const historical = treatment({ id: "version-1", version: 1, status: "SUPERSEDED", fingerprint: "fingerprint-1" });
  const validation = pendingResponse();
  let reads = 0;
  const client = mount("TreatmentBuilderClient", {
    ...draftScope(initial), projectTitle: "The workshop", projectClientName: "Synthetic Client",
    initialTreatment: initial, initialVersions: [initial, historical],
  }, (_url, init) => {
    assert.equal(init?.method, "GET", "reconnecting must only read saved data");
    reads += 1;
    return reads === 1 ? { treatment: initial } : validation.promise;
  }, { effects: true, recoveryStore: createTreatmentDraftStore() });
  context.after(() => client.unmount());
  client.render(); await nextTurn();
  await client.click("Versions (2)");
  (client.find((element) => element.type === "VersionsPanel").props.onOpened as (next: TreatmentWithSlides) => void)(historical);
  assert.match(text(client.render()), /Version 1 · Saved/);

  client.reconnect(); await nextTurn();
  assert.equal(client.requests.length, 2);
  assert.equal(client.requests[1].url, "/api/production/projects/synthetic-project/treatment/version-1",
    "the reconnected effect must validate the selected version, not the original route props");
  assert.equal(client.requests[1].init?.cache, "no-store");
  assert.ok(client.find((element) => element.type === "button" && text(element) === "Build & revise").props.disabled,
    "the selected version remains blocked until its fresh read settles");
  assert.match(text(client.render()), /Checking the latest saved treatment/);

  validation.resolve({ treatment: historical }); await nextTurn();
  assert.match(text(client.render()), /Version 1 · Saved/);
  assert.doesNotMatch(text(client.render()), /Checking the latest saved treatment/);
  assert.ok(!client.find((element) => element.type === "button" && text(element) === "Build & revise").props.disabled,
    "a successful current-version check cannot leave the editor permanently pending");
  await client.click("Versions (2)");
  const versions = client.find((element) => element.type === "VersionsPanel");
  assert.equal(versions.props.activeTreatmentId, historical.id);
  assert.equal(versions.props.activeFingerprint, historical.fingerprint);
});

test("history effect reconnect validates a draft created after an initially empty workspace", async (context) => {
  const first = treatment({ id: "first-created-version", version: 1, fingerprint: "first-created-fingerprint" });
  const validation = pendingResponse();
  let reads = 0;
  const client = mount("TreatmentBuilderClient", {
    tenantId: "synthetic-tenant", userId: "synthetic-producer", projectId: first.projectId,
    projectTitle: "The workshop", projectClientName: "Synthetic Client", initialTreatment: null, initialVersions: [],
  }, (_url, init) => init?.method === "POST" ? { treatment: first } : ++reads === 1 ? collectionSnapshot(null) : validation.promise,
  { effects: true, recoveryStore: createTreatmentDraftStore() });
  context.after(() => client.unmount());
  client.render(); await nextTurn();
  assert.equal(client.requests.length, 1, "cached empty props must be confirmed before the first creation");
  assertCollectionDiscovery(client);
  client.change("treatment-direction", originalBrief);
  await client.click("Build treatment");
  assert.equal(client.requests[1].url, "/api/production/projects/synthetic-project/treatment/generate");
  assert.equal(client.requests[1].init?.method, "POST");
  assert.match(text(client.render()), /Version 1 saved/);
  client.change("treatment-revision", instruction);
  await client.click("Edit details");
  assert.equal(anyEnabledManualEditor(client.render()), true);

  client.reconnect(); await nextTurn();
  assert.equal(client.requests.length, 3, "a created draft needs a fresh saved-base check when effects reconnect");
  assert.equal(client.requests[2].url, "/api/production/projects/synthetic-project/treatment/first-created-version");
  assert.equal(client.requests[2].init?.method, "GET");
  assert.equal(client.requests[2].init?.cache, "no-store");
  assert.equal(anyEnabledManualEditor(client.render()), false);
  assert.equal(client.value("treatment-revision"), instruction);

  validation.resolve({ treatment: first }); await nextTurn();
  assert.equal(anyEnabledManualEditor(client.render()), true);
  assert.equal(client.value("treatment-revision"), instruction);
  assert.equal((client.find((element) => element.type === "SlideEditor").props.treatment as TreatmentWithSlides).id, first.id);
  assert.doesNotMatch(text(client.render()), /Checking the latest saved treatment/);
});

const treatmentCollectionUrl = "/api/production/projects/synthetic-project/treatment";
function collectionSnapshot(saved: TreatmentWithSlides | null, versions: TreatmentWithSlides[] = saved ? [saved] : []) {
  return { treatment: saved, versions: versions.map((version) => ({
    id: version.id, version: version.version, title: version.title, status: version.status,
    createdAt: version.createdAt, updatedAt: version.updatedAt, createdBy: version.createdBy, files: version.files ?? [],
  })) };
}
function emptyTreatmentScope() {
  return { ...draftScope(), treatmentId: null, baseFingerprint: null };
}
function cachedEmptyWorkspace(store: ReturnType<typeof createTreatmentDraftStore>, respond: (url: string, init?: RequestInit) => unknown) {
  return mount("TreatmentBuilderClient", {
    ...emptyTreatmentScope(), projectTitle: "The workshop", projectClientName: "Synthetic Client",
    initialTreatment: null, initialVersions: [],
  }, respond, { effects: true, recoveryStore: store, confirmResult: true });
}
function assertCollectionDiscovery(client: ReturnType<typeof cachedEmptyWorkspace>, index = 0) {
  assert.ok(client.requests[index], "cached empty props must trigger a fresh discovery read");
  assert.equal(client.requests[index].url, treatmentCollectionUrl);
  assert.equal(client.requests[index].init?.method, "GET");
  assert.equal(client.requests[index].init?.cache, "no-store");
}
function assertCreationBlocked(client: ReturnType<typeof cachedEmptyWorkspace>) {
  assert.ok(client.find((element) => element.type === "button" && text(element) === "Start with a blank draft instead").props.disabled,
    "unknown saved state cannot allow duplicate blank creation");
  assert.ok(client.find((element) => element.type === "button" && text(element) === "Build treatment").props.disabled,
    "unknown saved state cannot allow a generation write");
  assert.ok(client.find((element) => element.type === "TreatmentMaterials").props.disabled);
  assert.equal(anyEnabledManualEditor(client.render()), false);
}

test("cached-empty discovery remount opens the actual saved deck instead of an empty intake", async (context) => {
  const saved = treatment();
  const historical = treatment({ id: "version-1", version: 1, status: "SUPERSEDED", fingerprint: "fingerprint-1" });
  const latest = collectionSnapshot(saved, [saved, historical]);
  const savedBefore = structuredClone(saved);
  const discovery = pendingResponse();
  const client = cachedEmptyWorkspace(createTreatmentDraftStore(), () => discovery.promise);
  context.after(() => client.unmount());
  client.render();
  assertCollectionDiscovery(client);
  assertCreationBlocked(client);
  discovery.resolve(latest); await nextTurn();

  assert.match(text(client.render()), /Version 2 · Saved/);
  assert.equal((client.find((element) => element.type === "TreatmentCanvas").props.treatment as TreatmentWithSlides).id, saved.id);
  assert.doesNotMatch(text(client.render()), /Checking the latest saved treatment/);
  assert.ok(!client.find((element) => element.type === "button" && text(element) === "Build & revise").props.disabled);
  const versionsButton = client.find((element) => element.type === "button" && /^Versions \(/.test(text(element)));
  await client.click(text(versionsButton));
  const panel = client.find((element) => element.type === "VersionsPanel");
  assert.equal(panel.props.activeTreatmentId, saved.id);
  assert.equal(panel.props.activeFingerprint, saved.fingerprint);
  assert.deepEqual(panel.props.versions, latest.versions,
    "fresh discovery must keep both saved versions reachable instead of hiding the original version");
  assert.deepEqual(client.requests.map((request) => request.init?.method), ["GET"]);
  assert.deepEqual(saved, savedBefore, "discovery must not mutate the server response or create another version");
});

test("cached-empty discovery confirms a truly empty project before enabling its first build", async (context) => {
  const discovery = pendingResponse();
  const first = treatment({ id: "first-discovered-empty-build", version: 1, fingerprint: "first-build-fingerprint" });
  const client = cachedEmptyWorkspace(createTreatmentDraftStore(), (_url, init) => init?.method === "GET" ? discovery.promise : { treatment: first });
  context.after(() => client.unmount());
  client.render();
  assertCollectionDiscovery(client);
  assertCreationBlocked(client);
  discovery.resolve(collectionSnapshot(null)); await nextTurn();
  assert.ok(!client.find((element) => element.type === "button" && text(element) === "Start with a blank draft instead").props.disabled);
  assert.doesNotMatch(text(client.render()), /Checking the latest saved treatment/);
  assert.equal(elements(client.render()).some((element) => element.props.role === "alert"), false);
  client.change("treatment-direction", originalBrief);
  await client.click("Build treatment");
  assert.deepEqual(client.requests.map((request) => ({ url: request.url, method: request.init?.method })), [
    { url: treatmentCollectionUrl, method: "GET" },
    { url: `${treatmentCollectionUrl}/generate`, method: "POST" },
  ]);
  assert.equal(client.requests[1].body.baseTreatmentId, undefined);
  assert.match(text(client.render()), /Version 1 saved/);
});

for (const failure of ["network", "missing-payload", "missing-history", "invalid-history"] as const) test(`cached-empty discovery ${failure} failure preserves new-draft inputs and offers a blocked-until-verified retry`, async (context) => {
  const store = createTreatmentDraftStore();
  const inputs = workspaceDraft({ manualDrafts: {}, detailsOpen: false });
  store.write(emptyTreatmentScope(), inputs);
  const retry = pendingResponse();
  let reads = 0;
  const client = cachedEmptyWorkspace(store, (_url, init) => {
    assert.equal(init?.method, "GET", "failed discovery cannot fall through to a write");
    reads += 1;
    if (reads > 1) return retry.promise;
    if (failure === "network") throw new adminFetch.AdminFetchError("Synthetic discovery unavailable", 503, null);
    if (failure === "missing-payload") return {};
    if (failure === "missing-history") return { treatment: null };
    return { treatment: null, versions: "invalid history" };
  });
  context.after(() => client.unmount());
  client.render(); await nextTurn();
  assertCollectionDiscovery(client);
  assertCreationBlocked(client);
  assert.equal(client.value("treatment-direction"), inputs.direction);
  const retained = store.read(emptyTreatmentScope());
  assert.equal(retained.status, "restored");
  if (retained.status === "restored") assert.deepEqual(retained.draft.snapshot, inputs);
  const retryControl = elements(client.render()).find((element) => element.type === "button" && /retry|reload.*saved|check.*saved/i.test(text(element)) && !element.props.disabled);
  assert.ok(retryControl, "failed latest-treatment discovery needs a usable retry even though no treatment ID is known");
  const result = (retryControl.props.onClick as () => unknown)();
  assertCollectionDiscovery(client, 1);
  assertCreationBlocked(client);
  retry.resolve(collectionSnapshot(null)); await result; await nextTurn();
  assert.ok(!client.find((element) => element.type === "button" && text(element) === "Build treatment").props.disabled);
  assert.equal(client.value("treatment-direction"), inputs.direction);
  assert.deepEqual(client.find((element) => element.type === "TreatmentMaterials").props.sources, inputs.sources);
  assert.deepEqual(client.find((element) => element.type === "TreatmentMaterials").props.images, inputs.images);
  assert.deepEqual(client.requests.map((request) => request.init?.method), ["GET", "GET"]);
  const after = store.read(emptyTreatmentScope());
  assert.equal(after.status, "restored");
  if (after.status === "restored") assert.deepEqual(after.draft.snapshot, inputs);
});

for (const action of ["restore", "discard"] as const) test(`cached-empty discovery retains recovered new-draft inputs until explicit ${action} without overwriting the saved version`, async (context) => {
  const store = createTreatmentDraftStore();
  const inputs = workspaceDraft({ manualDrafts: {}, detailsOpen: false });
  store.write(emptyTreatmentScope(), inputs);
  const saved = treatment();
  const savedBefore = structuredClone(saved);
  const discovery = pendingResponse();
  const client = cachedEmptyWorkspace(store, () => discovery.promise);
  context.after(() => client.unmount());
  client.render();
  assertCollectionDiscovery(client);
  assertCreationBlocked(client);
  discovery.resolve(collectionSnapshot(saved)); await nextTurn();
  assert.match(text(client.render()), /Version 2 · Saved/);
  assert.ok(elements(client.render()).some((element) => element.props.role === "alert" && /unsaved.*(available|retained)|retained.*unsaved/i.test(text(element))),
    "finding a saved treatment cannot silently rebase a new draft's unsaved materials");
  assert.equal(anyEnabledManualEditor(client.render()), false);
  const copy = client.find((element) => element.props["aria-label"] === "Retained unsaved treatment copy");
  assert.match(String(copy.props.value), /Final character X/);
  assert.ok(String(copy.props.value).includes(inputs.direction));
  assert.ok(String(copy.props.value).includes(inputs.revision));
  assert.ok(String(copy.props.value).includes(inputs.images[0].name));
  const retained = store.read(emptyTreatmentScope());
  assert.equal(retained.status, "restored");
  if (retained.status === "restored") assert.deepEqual(retained.draft.snapshot, inputs);
  await client.click(action === "restore" ? "Restore as unsaved edits" : "Discard retained copy");
  assert.equal(client.value("treatment-direction"), action === "restore" ? inputs.direction : saved.agentContext!.direction);
  assert.deepEqual(client.find((element) => element.type === "TreatmentMaterials").props.sources, action === "restore" ? inputs.sources : saved.agentContext!.sources);
  assert.deepEqual(client.find((element) => element.type === "TreatmentMaterials").props.images, action === "restore" ? inputs.images : saved.agentContext!.images);
  assert.equal(client.value("treatment-revision"), action === "restore" ? inputs.revision : "");
  assert.deepEqual(client.requests.map((request) => request.init?.method), ["GET"], "restoring or discarding local inputs never writes a treatment");
  assert.deepEqual(saved, savedBefore);
  assert.equal(store.read(emptyTreatmentScope()).status, "none", "the explicit decision consumes only the original new-draft copy");
  if (action === "restore") {
    const restored = store.read(draftScope(saved));
    assert.equal(restored.status, "restored");
    if (restored.status === "restored") assert.equal(restored.draft.snapshot.direction, inputs.direction);
  }
});

for (const traversal of ["remount", "reconnect"] as const) test(`cached-empty discovery ${traversal} retains the last typed input when another editor has since saved a treatment`, async (context) => {
  const store = createTreatmentDraftStore();
  const discovery = pendingResponse();
  let reads = 0;
  let client = cachedEmptyWorkspace(store, () => ++reads === 1 ? collectionSnapshot(null) : discovery.promise);
  context.after(() => client.unmount());
  client.render(); await nextTurn();
  assertCollectionDiscovery(client);
  assert.ok(!client.find((element) => element.type === "button" && text(element) === "Start with a blank draft instead").props.disabled);
  const lastTyped = `${editedBrief} Final typed character Z`;
  client.change("treatment-direction", lastTyped);
  if (traversal === "remount") {
    client.unmount();
    client = cachedEmptyWorkspace(store, () => discovery.promise);
    client.render();
    assertCollectionDiscovery(client);
  } else {
    client.reconnect(); await nextTurn();
    assertCollectionDiscovery(client, 1);
  }
  assertCreationBlocked(client);
  assert.equal(client.value("treatment-direction"), lastTyped);
  discovery.resolve(collectionSnapshot(treatment())); await nextTurn();
  assert.match(text(client.render()), /Version 2 · Saved/);
  const retained = store.read(emptyTreatmentScope());
  assert.equal(retained.status, "restored");
  if (retained.status === "restored") assert.equal(retained.draft.snapshot.direction, lastTyped);
  assert.ok(String(client.find((element) => element.props["aria-label"] === "Retained unsaved treatment copy").props.value).includes(lastTyped));
  assert.ok(client.requests.every((request) => request.init?.method === "GET"));
});

test("a current saved-base mismatch exposes retained inputs and never applies the stale whole form", async () => {
  const store = createTreatmentDraftStore();
  const inputs = workspaceDraft();
  store.write(draftScope(), inputs);
  const validation = pendingResponse();
  const client = checkedWorkspace(store, () => validation.promise);
  client.render();
  assert.equal(client.requests.length, 1);
  const current = treatment({ fingerprint: "second-editor-saved", tagline: "Second editor credits", slides: [{ ...treatment().slides[0], updatedAt: "2026-09-09T12:02:00.000Z", content: { titleTop: "The workshop", primaryTagline: "Second editor subtitle" } }] });
  validation.resolve({ treatment: current });
  await nextTurn();
  const rendered = client.render();
  assert.ok(elements(rendered).some((element) => element.props.role === "alert" && /changed[\s\S]*unsaved|unsaved[\s\S]*changed/i.test(text(element))), "the real read must expose the retained-copy conflict");
  assert.equal(anyEnabledManualEditor(rendered), false);
  assert.deepEqual(client.requests.map((request) => request.init?.method), ["GET"]);
  const retained = store.read(draftScope());
  assert.equal(retained.status, "restored");
  if (retained.status === "restored") assert.deepEqual(retained.draft.snapshot, inputs);
  client.unmount();
});

test("failed current-base validation retains every input and exposes an explicit retry that can unlock the draft", async () => {
  const store = createTreatmentDraftStore();
  const inputs = workspaceDraft();
  store.write(draftScope(), inputs);
  let attempts = 0;
  const retry = pendingResponse();
  const client = checkedWorkspace(store, (_url, init) => {
    assert.equal(init?.method, "GET");
    attempts += 1;
    if (attempts === 1) throw new adminFetch.AdminFetchError("Synthetic validation unavailable", 503, null);
    return retry.promise;
  });
  client.render();
  await nextTurn();
  assert.equal(attempts, 1);
  const failed = client.render();
  assert.equal(anyEnabledManualEditor(failed), false);
  assert.match(text(failed), /Synthetic validation unavailable|could not|unable/i);
  const retained = store.read(draftScope());
  assert.equal(retained.status, "restored");
  if (retained.status === "restored") assert.deepEqual(retained.draft.snapshot, inputs);
  const retryControl = elements(failed).find((element) => element.type === "button" && /retry|reload.*saved|check.*saved/i.test(text(element)) && !element.props.disabled);
  assert.ok(retryControl, "a failed read needs a real retry control");
  const retryResult = (retryControl.props.onClick as () => unknown)();
  assert.equal(attempts, 2);
  assert.equal(anyEnabledManualEditor(client.render()), false);
  retry.resolve({ treatment: treatment() });
  await retryResult; await nextTurn();
  assert.equal(anyEnabledManualEditor(client.render()), true);
  assert.equal(client.value("treatment-direction"), inputs.direction);
  assert.equal(client.value("treatment-revision"), inputs.revision);
  assert.deepEqual(client.find((element) => element.type === "SlideEditor").props.initialDraft, inputs.manualDrafts.cover);
  client.unmount();
});

for (const action of ["page", "clear", "credits"] as const) test(`actual ${action} handler sends the exact known saved fingerprint`, async () => {
  const saved = treatment();
  const draft = manualDraft();
  const client = mount("SlideEditor", action === "credits" ? {
    projectId: saved.projectId, treatment: saved, initialMetadata: draft.metadata, onDirtyChange() {}, onTreatmentUpdated() {},
  } : { projectId: saved.projectId, treatmentId: saved.id, treatment: saved, slide: saved.slides[0], initialDraft: { ...draft, metadata: null, metaDirty: false }, onDirtyChange() {}, onDraftChange() {}, onSlideUpdated() {}, onTreatmentUpdated() {} },
  () => ({ slide: saved.slides[0], treatment: saved }), { effects: true, confirmResult: true, ...(action === "credits" ? { exportName: "CoverTreatmentMeta" } : {}) });
  await client.click(action === "page" ? "Save page" : action === "clear" ? "Clear page" : "Save credits");
  assert.equal(client.requests.length, 1);
  assert.equal(client.requests[0].body.baseFingerprint, saved.fingerprint, `${action} must bind its whole-form mutation to the data the user actually saw`);
  assert.equal(client.requests[0].init?.method, action === "page" ? "PUT" : action === "clear" ? "DELETE" : "PATCH");
  client.unmount();
});

test("actual page-image handler sends the exact validated saved fingerprint", async () => {
  const store = createTreatmentDraftStore();
  let saved = treatment();
  const image = workspaceDraft().images[0];
  const client = checkedWorkspace(store, (_url, init) => {
    if (init?.method === "GET") return { treatment: saved };
    saved = treatment({ fingerprint: "saved-image-fingerprint", agentContext: { ...treatment().agentContext!, images: [image] } });
    return { treatment: saved, slide: saved.slides[0] };
  });
  client.render(); await nextTurn();
  await client.click("Sources & direction (0)");
  const materials = client.find((element) => element.type === "TreatmentMaterials");
  assert.equal(typeof materials.props.onImageSelected, "function");
  await (materials.props.onImageSelected as (image: unknown) => unknown)(image);
  await nextTurn();
  const mutation = client.requests.find((request) => request.init?.method === "PUT");
  assert.ok(mutation, "the real selected-image handler must reach its save");
  assert.equal(mutation.body.baseFingerprint, treatment().fingerprint);
  client.unmount();
});

test("actual status handler sends the exact validated saved fingerprint", async () => {
  let saved = treatment();
  const client = checkedWorkspace(createTreatmentDraftStore(), (_url, init) => {
    if (init?.method === "GET") return { treatment: saved };
    saved = treatment({ status: "APPROVED", fingerprint: "approved-fingerprint" });
    return { treatment: saved };
  });
  client.render(); await nextTurn();
  await client.click("Share");
  await client.click("Mark approved");
  const mutation = client.requests.find((request) => request.init?.method === "PATCH");
  assert.ok(mutation);
  assert.equal(mutation.body.baseFingerprint, treatment().fingerprint);
  assert.equal(mutation.body.status, "APPROVED");
  client.unmount();
});

for (const action of ["discard", "restore"] as const) test(`credits-only saved-base change ${action}s the retained copy without reusing stale editor state`, async () => {
  const store = createTreatmentDraftStore();
  const inputs = workspaceDraft();
  store.write(draftScope(), inputs);
  const validation = pendingResponse();
  const client = checkedWorkspace(store, () => validation.promise, true);
  client.render();
  const current = treatment({ fingerprint: "credits-only-saved-fingerprint", directorName: "SECOND EDITOR DIRECTOR", tagline: "SECOND EDITOR TAGLINE" });
  assert.equal(current.slides[0].updatedAt, treatment().slides[0].updatedAt, "credits-only changes cannot rely on a slide timestamp to reset the editor");
  validation.resolve({ treatment: current });
  await nextTurn();
  assert.equal(elements(client.render()).some((element) => element.type === "SlideEditor"), false,
    "the conflicted manual editor must unmount before either retained-copy decision");
  await client.click(action === "discard" ? "Discard retained copy" : "Restore as unsaved edits");
  const pageProps = client.find((element) => element.type === "SlideEditor").props;
  const page = mount("SlideEditor", pageProps, () => { throw new Error("Unexpected save"); }, { effects: true });
  const creditsProps = page.find((element) => typeof element.type === "function" && element.type.name === "CoverTreatmentMeta").props;
  const credits = mount("SlideEditor", creditsProps, () => { throw new Error("Unexpected save"); }, { effects: true, exportName: "CoverTreatmentMeta" });
  assert.equal(fieldControl(page, "Heading").props.value, action === "discard" ? current.slides[0].heading : inputs.manualDrafts.cover.form.heading);
  assert.equal(fieldControl(credits, "Director name").props.value, action === "discard" ? current.directorName : inputs.manualDrafts.cover.metadata!.directorName);
  assert.equal(fieldControl(credits, "Tagline").props.value, action === "discard" ? current.tagline : inputs.manualDrafts.cover.metadata!.tagline);
  assert.deepEqual(client.requests.map((request) => request.init?.method), ["GET"], "neither decision may write to the server");
  credits.unmount(); page.unmount(); client.unmount();
});

for (const action of ["open", "clone"] as const) test(`failed version ${action} retains the current unsaved inputs after discard confirmation`, async () => {
  const store = createTreatmentDraftStore();
  const inputs = workspaceDraft({ view: "versions", manualDrafts: {}, detailsOpen: false });
  store.write(draftScope(), inputs);
  const client = recoveringWorkspace(store, treatment(), undefined, true);
  client.render(); await nextTurn();
  const versionProps = client.find((element) => element.type === "VersionsPanel").props;
  const panel = mount("VersionsPanel", versionProps, () => { throw new adminFetch.AdminFetchError(`Synthetic ${action} failure`, 502, null); }, { effects: true });
  await panel.click(action === "open" ? "Open version" : "Copy version 2 to a new draft");
  client.render();
  assert.equal(client.confirmations.length, 1);
  assert.equal(panel.requests.length, 1);
  assert.equal(panel.requests[0].init?.method, action === "open" ? "GET" : "POST");
  assert.match(text(panel.render()), new RegExp(`Synthetic ${action} failure`));
  const retained = store.read(draftScope());
  assert.equal(retained.status, "restored", "a failed destination operation must not consume the current draft");
  if (retained.status === "restored") assert.deepEqual(retained.draft.snapshot, inputs);
  panel.unmount(); client.unmount();
});
