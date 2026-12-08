import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { createElement, isValidElement, type ComponentType, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import * as adminFetch from "../../lib/admin-fetch";
import type { TreatmentWithSlides } from "../../app/app/production/projects/[id]/treatment/TreatmentBuilderClient";

const root = process.cwd();
const workspace = "app/app/production/projects/[id]/treatment";
const runtimeRequire = createRequire(import.meta.url);
const modules = new Map<string, Record<string, unknown>>();

// Render the actual workspace and renderer. Only CSS-module loading is a test
// seam; no generation, persistence, image or status behavior is mocked as proof.
function load(relativePath: string): Record<string, unknown> {
  const file = path.resolve(root, relativePath);
  const cached = modules.get(file);
  if (cached) return cached;
  const exports: Record<string, unknown> = {};
  modules.set(file, exports);
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const scopedRequire = (id: string): unknown => {
    if (id.endsWith(".module.css")) return { __esModule: true, default: new Proxy({}, { get: (_target, key) => String(key) }) };
    if (id.startsWith("./")) return load(path.relative(root, path.resolve(path.dirname(file), `${id}.tsx`)));
    return runtimeRequire(id.startsWith("@/") ? path.resolve(root, id.slice(2)) : id);
  };
  new Function("require", "exports", outputText)(scopedRequire, exports);
  return exports;
}

const date = "2026-09-09T12:00:00.000Z";
function treatment(overrides: Partial<TreatmentWithSlides> = {}): TreatmentWithSlides {
  return {
    id: "synthetic-treatment", projectId: "synthetic-project", version: 2,
    title: "Where the work happens", status: "DRAFT", clientName: "Synthetic Client",
    partnershipCredit: null, directorName: null, directorRole: null, tagline: null,
    viewToken: null, viewTokenExpiresAt: null, createdAt: date, updatedAt: date,
    createdBy: "Synthetic producer", fingerprint: "fingerprint-2", files: [],
    agentContext: {
      direction: "Make an observational documentary about the work of a small team.",
      sources: [{ id: "source-1", name: "Client brief.txt", text: "Follow the team's ordinary working day.", warnings: [] }],
      images: [], reviewNotes: ["Confirm the filming location with the client."],
      requestId: "e0315fd4-1dd6-4240-a4e8-696ac7a5715b",
    },
    slides: ["cover", "vision", "camera"].map((slotKey, index) => ({
      id: `page-${index}`, slotKey, layoutType: "THREE_COLUMN", sortOrder: index,
      enabled: true, kicker: "The film", heading: ["Where the work happens", "An ordinary day", "Stay close to the work"][index],
      body: "Observe the team with a small camera crew.", content: { columns: [] },
      backgroundImageUrl: null, backgroundCropPosition: null, overlayDirection: null,
      createdAt: date, updatedAt: date,
    })),
    ...overrides,
  };
}

function renderWorkspace(initialTreatment: TreatmentWithSlides | null) {
  const component = load(`${workspace}/TreatmentBuilderClient.tsx`).default as ComponentType<Record<string, unknown>>;
  const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {}, bfcacheId: "treatment-render-test" };
  return renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: router }, createElement(component, {
    projectId: "synthetic-project", projectTitle: "The working day", projectClientName: "Synthetic Client",
    projectBrief: "Show the team doing useful work through an observational documentary film.",
    initialTreatment, initialVersions: initialTreatment ? [{ ...initialTreatment, files: initialTreatment.files ?? [] }] : [],
    cornerLogoUrl: "https://example.test/workspace-logo.png",
  })));
}

test("an empty treatment starts with material intake and one build action, not layout forms", () => {
  const html = renderWorkspace(null);
  assert.match(html, /Build treatment/);
  assert.match(html, /Describe the film/);
  assert.match(html, /Drop.*brief|Drop.*files/i);
  assert.match(html, /Use project brief/);
  assert.doesNotMatch(html, /Slide chrome|STATS_COLUMN|Focal point|Title accent|canonical slots/);
});

test("a legacy empty deck gets the same starting path while retaining its saved version", () => {
  const legacy = treatment({
    title: "Existing draft", agentContext: null,
    slides: treatment().slides.map((slide) => ({ ...slide, kicker: null, heading: null, body: null, content: {} })),
    files: [{ id: "legacy-pdf", fileName: "Previous treatment.pdf", fileUrl: "https://example.test/legacy.pdf", fileType: "application/pdf", fileSize: 2000 }],
  });
  const html = renderWorkspace(legacy);
  assert.match(html, /Build treatment/);
  assert.match(html, /Previous treatment\.pdf/);
  assert.match(html, /href="https:\/\/example.test\/legacy.pdf"/);
  assert.doesNotMatch(html, /Slide chrome|STATS_COLUMN/);
});

test("a legacy attachment-only treatment keeps Build and its file without offering nonexistent pages", () => {
  const html = renderWorkspace(treatment({
    title: "Original attached treatment", agentContext: null, slides: [],
    files: [{ id: "original-pdf", fileName: "Original treatment.pdf", fileUrl: "https://example.test/original.pdf", fileType: "application/pdf", fileSize: 2000 }],
  }));
  assert.match(html, /Build treatment/);
  assert.match(html, /Original attached treatment/);
  assert.match(html, /href="https:\/\/example.test\/original.pdf"/);
  assert.doesNotMatch(html, /Edit the existing pages yourself/);
});

test("a saved deck opens with content-titled pages, a selected-page revision and source review notes", () => {
  const html = renderWorkspace(treatment());
  assert.match(html, /An ordinary day/);
  assert.match(html, /Stay close to the work/);
  assert.match(html, /Revise this page/);
  assert.match(html, /Review whole treatment/);
  assert.match(html, /Confirm the filming location with the client/);
  assert.match(html, /workspace-logo\.png/);
  assert.doesNotMatch(html, />STATS_COLUMN<|>THREE_COLUMN<|Slide chrome/);
});

test("approved treatments expose a new draft action before direct page editing", () => {
  const html = renderWorkspace(treatment({ status: "APPROVED" }));
  assert.match(html, /Make a new draft/);
  assert.doesNotMatch(html, />Edit details<|>Add page image</);
});

test("the page rail numbers only included pages and collapses unused pages", () => {
  const saved = treatment();
  saved.slides[1].enabled = false;
  const html = renderWorkspace(saved);
  const rail = html.match(/<ol class="pageList">([\s\S]*?)<\/ol>/)?.[1] ?? "";
  assert.match(rail, />01<\/span>/);
  assert.match(rail, />02<\/span>/);
  assert.doesNotMatch(rail, />03<\/span>|An ordinary day/);
  assert.match(html, /<details class="unusedPages"><summary>Unused pages \(1\)<\/summary>/);
  assert.match(html, /<details class="reviewNotes"><summary>1 thing to review before sharing<\/summary>/);
});

test("generation retry keeps its request ID only while the exact request is unchanged", () => {
  const { treatmentRequestFor } = load(`${workspace}/TreatmentBuilderClient.tsx`) as {
    treatmentRequestFor: (payload: Record<string, unknown>, previous?: { signature: string; request: Record<string, unknown> } | null) => { signature: string; request: Record<string, unknown> };
  };
  const payload = { direction: "Shorten this page.", sources: [], images: [], baseTreatmentId: "v2", baseFingerprint: "f2", slotKey: "vision" };
  const first = treatmentRequestFor(payload);
  const retry = treatmentRequestFor({ ...payload }, first);
  assert.equal(first.request.requestId, retry.request.requestId);
  assert.equal(retry.request.slotKey, "vision");
  assert.equal(retry.request.baseFingerprint, "f2");
  const changed = treatmentRequestFor({ ...payload, direction: "Keep only the opening sentence." }, first);
  assert.notEqual(changed.request.requestId, first.request.requestId);
  const deckWide = treatmentRequestFor({ ...payload, slotKey: undefined }, first);
  assert.equal(deckWide.request.slotKey, undefined);
  assert.notEqual(deckWide.request.requestId, first.request.requestId);
});

test("selecting one page preserves its full-deck page number and workspace branding", () => {
  const { TreatmentDeck } = runtimeRequire(path.resolve(root, "components/admin/production/treatment/TreatmentDeck.tsx"));
  const saved = treatment();
  const html = renderToStaticMarkup(createElement(TreatmentDeck, {
    treatment: saved, slides: saved.slides, visibleSlotKey: "camera", cornerLogoUrl: "https://example.test/workspace-logo.png",
  }));
  assert.match(html, /03 \/ 03/);
  assert.match(html, /Stay close to the work/);
  assert.doesNotMatch(html, /An ordinary day/);
  assert.match(html, /workspace-logo\.png/);
});

test("printed pages include only the reviewed enabled deck, never source text or review notes", () => {
  const component = load(`${workspace}/TreatmentPrint.tsx`).TreatmentPrintPages as ComponentType<Record<string, unknown>>;
  const saved = treatment();
  saved.slides[1].enabled = false;
  const html = renderToStaticMarkup(createElement(component, { treatment: saved, cornerLogoUrl: "https://example.test/workspace-logo.png" }));
  assert.match(html, /Stay close to the work/);
  assert.match(html, /02 \/ 02/);
  assert.doesNotMatch(html, /An ordinary day|Client brief\.txt|Confirm the filming location|Revise this page/);
  assert.match(html, /workspace-logo\.png/);
});

type Control = ReactElement<Record<string, unknown> & { children?: ReactNode }>;
function controls(node: ReactNode): Control[] {
  if (Array.isArray(node)) return node.flatMap(controls);
  if (!isValidElement<Control["props"]>(node) || node.props.hidden) return [];
  return [node, ...controls(node.props.children)];
}
function controlText(node: ReactNode): string {
  if (Array.isArray(node)) return node.map(controlText).join("");
  if (isValidElement<Control["props"]>(node)) return node.props.hidden ? "" : controlText(node.props.children);
  return typeof node === "string" || typeof node === "number" ? String(node) : "";
}

// Run the actual component and its JSX handlers. Only the hook scheduler,
// child rendering, browser host and HTTP responses are test seams.
function mountGeneration(initialTreatment: TreatmentWithSlides, respond: () => unknown) {
  const slots: unknown[] = [];
  let cursor = 0;
  let changed = false;
  const effects: Array<() => void> = [];
  const cleanups = new Map<number, () => void>();
  const requests: Array<{ url: string; method: string | undefined; body: Record<string, unknown> }> = [];
  const reads: string[] = [];
  const router = { push() {} };
  const confirm = async () => false;
  const browser = Object.assign(new EventTarget(), { location: { href: "https://example.test/app/production/projects/synthetic-project/treatment", origin: "https://example.test", assign() {} } });
  function state<T>(initial: T | (() => T)): [T, (next: T | ((previous: T) => T)) => void] {
    const index = cursor++;
    if (!(index in slots)) slots[index] = { value: typeof initial === "function" ? (initial as () => T)() : initial };
    const cell = slots[index] as { value: T };
    return [cell.value, (next) => {
      const value = typeof next === "function" ? (next as (previous: T) => T)(cell.value) : next;
      if (!Object.is(value, cell.value)) changed = true;
      cell.value = value;
    }];
  }
  function memo<T>(fn: () => T, deps: unknown[]) {
    const index = cursor++;
    const previous = slots[index] as { value: T; deps: unknown[] } | undefined;
    if (!previous || previous.deps.length !== deps.length || deps.some((value, offset) => !Object.is(value, previous.deps[offset]))) slots[index] = { value: fn(), deps };
    return (slots[index] as { value: T }).value;
  }
  function effect(fn: () => void | (() => void), deps: unknown[]) {
    const index = cursor;
    memo(() => {
      effects.push(() => { cleanups.get(index)?.(); const cleanup = fn(); if (cleanup) cleanups.set(index, cleanup); else cleanups.delete(index); });
    }, deps);
  }
  const file = path.resolve(root, workspace, "TreatmentBuilderClient.tsx");
  const compiled = ts.transpileModule(readFileSync(file, "utf8"), {
    fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const exports: { default?: (props: Record<string, unknown>) => ReactNode } = {};
  const scopedRequire = (id: string): unknown => {
    if (id === "react") return { useState: state, useRef: (initial: unknown) => state({ current: initial })[0], useCallback: (fn: unknown, deps: unknown[]) => memo(() => fn, deps), useEffect: effect };
    if (id === "next/navigation") return { useRouter: () => router };
    if (id === "sonner") return { toast: { success() {}, error() {} } };
    if (id === "@/components/admin/ConfirmDialog") return { useConfirmDialog: () => ({ confirm, ConfirmDialogEl: null }) };
    if (id === "@/lib/admin-fetch") return { ...adminFetch, adminJson: async (url: string, init?: RequestInit) => {
      if (init?.method === "GET") { reads.push(url); return { treatment: initialTreatment }; }
      requests.push({ url, method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : {} });
      return respond();
    } };
    if (id.startsWith("./")) return id.endsWith(".module.css")
      ? { __esModule: true, default: new Proxy({}, { get: (_target, key) => String(key) }) }
      : { __esModule: true, default: id.slice(2) };
    return runtimeRequire(id.startsWith("@/") ? path.resolve(root, id.slice(2)) : id);
  };
  new Function("require", "exports", "window", "document", "requestAnimationFrame", compiled.outputText)(scopedRequire, exports, browser, new EventTarget(), () => 0);
  const render = () => {
    for (let pass = 0; pass < 30; pass += 1) {
      cursor = 0; changed = false;
      const result = exports.default!({ projectId: "synthetic-project", projectTitle: "The working day", projectClientName: "Synthetic Client", initialTreatment, initialVersions: [initialTreatment] });
      while (effects.length) effects.shift()!();
      if (!changed) return result;
    }
    throw new Error("The workspace did not settle");
  };
  const find = (predicate: (element: Control) => boolean) => {
    const match = controls(render()).find(predicate);
    assert.ok(match, "Expected visible workspace control was not found");
    return match;
  };
  return {
    requests, reads,
    async click(label: string) {
      render();
      await new Promise<void>((resolve) => setImmediate(resolve));
      const control = find((element) => element.type === "button" && controlText(element) === label);
      assert.ok(!control.props.disabled, `${label} must be enabled after the actual saved-version read`);
      await (control.props.onClick as () => unknown)();
      await new Promise<void>((resolve) => setImmediate(resolve));
    },
    change(id: string, value: string) { (find((element) => element.props.id === id).props.onChange as (event: { target: { value: string } }) => void)({ target: { value } }); },
    value(id: string) { return find((element) => element.props.id === id).props.value; },
    unmount() { for (const cleanup of cleanups.values()) cleanup(); },
  };
}

function generationBase() {
  return treatment({ agentContext: { ...treatment().agentContext!, images: [{ id: "image-1", name: "Workshop reference.png", key: "treatments/synthetic-tenant/synthetic-project/reference.png" }] } });
}

for (const scope of ["build", "page", "deck"] as const) test(`${scope} generation sends explicit intent while preserving its materials and base`, async (t) => {
  const base = generationBase();
  const originalBrief = base.agentContext!.direction;
  const editedBrief = "Follow an apprentice learning to repair a bicycle with an experienced mechanic.";
  const instruction = "Make the approach quieter and more observational.";
  const result = treatment({ id: "synthetic-treatment-3", version: 3, fingerprint: "fingerprint-3", agentContext: { ...base.agentContext!, direction: scope === "page" ? originalBrief : editedBrief } });
  const client = mountGeneration(base, () => ({ treatment: result }));
  t.after(() => client.unmount());
  await client.click("Sources & direction (2)");
  if (scope === "page") await client.click("02An ordinary day");
  client.change("treatment-direction", editedBrief);
  client.change("treatment-revision", instruction);
  if (scope === "deck") await client.click("Change the whole treatment instead");
  await client.click(scope === "build" ? "Build a new treatment" : scope === "page" ? "Revise this page" : "Revise whole treatment");
  assert.deepEqual(client.reads, [`/api/production/projects/synthetic-project/treatment/${base.id}`]);
  assert.equal(client.requests.length, 1);
  const request = client.requests[0];
  assert.equal(request.url, "/api/production/projects/synthetic-project/treatment/generate");
  assert.equal(request.method, "POST");
  assert.equal(request.body.baseTreatmentId, base.id);
  assert.equal(request.body.baseFingerprint, base.fingerprint);
  assert.deepEqual(request.body.sources, base.agentContext!.sources);
  assert.deepEqual(request.body.images, base.agentContext!.images);
  assert.equal(request.body.direction, scope === "build" ? editedBrief : instruction);
  assert.match(String(request.body.requestId), /^[0-9a-f-]{36}$/);
  assert.equal(request.body.slotKey, scope === "page" ? "vision" : undefined);
  assert.equal(Object.hasOwn(request.body, "briefDirection"), scope !== "page");
  if (scope !== "page") assert.equal(request.body.briefDirection, editedBrief);
  await client.click("Sources & direction (2)");
  assert.equal(client.value("treatment-direction"), editedBrief, "a page-only revision must retain the edited brief as unsaved input");
  assert.equal(base.agentContext!.direction, originalBrief);
  assert.equal(request.body.mode, scope === "build" ? "build" : "revise");
});

test("switching a failed build to a deck revision starts a new request even when every other input matches", async (t) => {
  const base = generationBase();
  const client = mountGeneration(base, () => { throw new adminFetch.AdminFetchError("Synthetic generation unavailable", 502, null); });
  t.after(() => client.unmount());
  const sameDirection = "Follow an apprentice learning to repair a bicycle with an experienced mechanic.";
  await client.click("Sources & direction (2)");
  client.change("treatment-direction", sameDirection);
  client.change("treatment-revision", sameDirection);
  await client.click("Build a new treatment");
  await client.click("Build a new treatment");
  await client.click("Change the whole treatment instead");
  await client.click("Revise whole treatment");
  await client.click("Revise whole treatment");
  assert.equal(client.requests.length, 4);
  const [build, buildRetry, revise, reviseRetry] = client.requests.map((request) => request.body);
  assert.equal(buildRetry.requestId, build.requestId);
  assert.equal(reviseRetry.requestId, revise.requestId);
  const withoutIntent = (request: Record<string, unknown>) => Object.fromEntries(Object.entries(request).filter(([key]) => key !== "mode" && key !== "requestId"));
  assert.deepEqual(withoutIntent(build), withoutIntent(revise));
  assert.notEqual(revise.requestId, build.requestId, "build and revise must not replay each other's completed request");
  assert.equal(build.mode, "build");
  assert.equal(revise.mode, "revise");
});

test("legacy retry signatures remain stable and distinguish both explicit generation modes", () => {
  const { treatmentRequestFor } = load(`${workspace}/TreatmentBuilderClient.tsx`) as {
    treatmentRequestFor: (payload: Record<string, unknown>, previous?: { signature: string; request: Record<string, unknown> } | null) => { signature: string; request: Record<string, unknown> };
  };
  const payload = { direction: "Make the approach quieter.", sources: [], images: [], baseTreatmentId: "v2", baseFingerprint: "f2" };
  const legacy = treatmentRequestFor(payload);
  assert.equal(treatmentRequestFor({ ...payload }, legacy).request.requestId, legacy.request.requestId);
  const build = treatmentRequestFor({ ...payload, mode: "build" }, legacy);
  const revise = treatmentRequestFor({ ...payload, mode: "revise" }, build);
  assert.equal(new Set([legacy.signature, build.signature, revise.signature]).size, 3);
  assert.equal(new Set([legacy.request.requestId, build.request.requestId, revise.request.requestId]).size, 3);
  assert.equal(treatmentRequestFor({ ...payload, mode: "build" }, build).request.requestId, build.request.requestId);
  assert.equal(treatmentRequestFor({ ...payload, mode: "revise" }, revise).request.requestId, revise.request.requestId);
});
