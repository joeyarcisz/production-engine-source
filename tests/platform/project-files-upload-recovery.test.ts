import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import {
  cloneElement, isValidElement,
  type DependencyList, type EffectCallback, type ReactElement, type ReactNode, type SetStateAction,
} from "react";
import ts from "typescript";
import { FILE_UPLOAD_ACCEPT, MAX_FILE_SIZE_MB, PROJECT_FILE_CATEGORIES, type ProjectFile } from "../../lib/portal-types";

// FU1: independent validation of the frozen Project Files recovery packet.
// Execute the live parent, FileUpload and proposal controls. Only HTTP, time,
// React lifecycle and the storage transport are controlled. The storage seam
// never imports or contacts a provider, and no database or environment is used.
const ROOT = path.resolve(import.meta.dirname, "../..");
const componentFile = "app/app/production/projects/[id]/tabs/FilesTab.tsx";
const runtimeRequire = createRequire(import.meta.url);
const projectA = "files-recovery-project-a";
const projectB = "files-recovery-project-b";
const api = (id = projectA) => `/api/production/projects/${id}/files`;
const download = (file: ProjectFile) => `${api(file.projectId)}/${file.id}/content?download=1`;
const submittedNotes = "  Original production note: use the signed copy  ";
const newerNotes = "A newer insurance draft must survive the earlier upload";
const rawError = "synthetic transport stack and private implementation detail";

type Receipt = { url: string; downloadUrl: string; fileName: string; fileType: string; fileSize: number };
type Props = {
  children?: ReactNode; id?: string; value?: string | number; type?: string; role?: string;
  className?: string; href?: string; disabled?: boolean; readOnly?: boolean; hidden?: boolean;
  accept?: string; access?: string; clientPayload?: string; handleUploadUrl?: string; maxSizeMB?: number;
  "aria-label"?: string; "aria-disabled"?: boolean | "true" | "false";
  onClick?: () => unknown;
  onChange?: (event: { target: { value: string; files?: File[] } }) => unknown;
  onUpload?: (receipt: Receipt) => void;
};
type Element = ReactElement<Props>;
type Component = (props: Props) => ReactNode;
type EffectSlot = { deps?: DependencyList; cleanup?: () => void };
type Frame = { component: Component; slots: unknown[]; effects: Map<number, EffectSlot>; index: number; mounted: boolean; root: boolean };
type RequestRecord = {
  url: string; method: string; credentials?: RequestCredentials; signal?: AbortSignal | null;
  settled: boolean; resolve(response: Response): void; reject(error: Error): void;
};
type UploadRecord = {
  fileName: string; file: File;
  options: { access?: string; handleUploadUrl?: string; clientPayload?: string };
  settled: boolean; resolve(blob: { url: string; downloadUrl: string }): void; reject(error: Error): void;
};
const json = (body: unknown, status = 200) => Response.json(body, { status });
const sameDeps = (a?: DependencyList, b?: DependencyList) =>
  !!a && !!b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));

function elements(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  return isValidElement<Props>(node) ? [node, ...elements(node.props.children)] : [];
}
function words(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(words).join(" ");
  if (!isValidElement<Props>(node) || node.props.hidden) return "";
  // Do not count unselected option labels as visible submitted metadata.
  if (node.type === "select") {
    return words(elements(node.props.children).find((option) => option.type === "option" && option.props.value === node.props.value));
  }
  if ((node.type === "input" || node.type === "textarea") && node.props.type !== "file") return String(node.props.value ?? "");
  return words(node.props.children);
}
const text = (node: ReactNode) => words(node).replace(/\s+/g, " ").trim();
const receiptA: Receipt = {
  url: "https://files-recovery.invalid/production-nda-random-a.pdf",
  downloadUrl: "https://files-recovery.invalid/production-nda-random-a.pdf?download=1",
  fileName: "production-nda.pdf", fileType: "application/pdf", fileSize: 3,
};
function fileRow(overrides: Partial<ProjectFile> = {}): ProjectFile {
  return {
    id: "confirmed-file-a", projectId: projectA, category: "NDA",
    fileName: "production-nda-random-a.pdf", fileSize: 3, fileType: "application/pdf",
    blobUrl: receiptA.url, uploadedBy: "producer", uploadedByName: "Synthetic Producer",
    notes: submittedNotes, createdAt: "2026-09-03T12:00:00Z", ...overrides,
  };
}
const savedA = fileRow();
const savedB = fileRow({ id: "confirmed-file-b", projectId: projectB, fileName: "other-project.pdf", blobUrl: "https://files-recovery.invalid/project-b.pdf", notes: "B only" });

/** Stable frames execute the real tree, including the actual shared uploader.
 * Its upload-start payload and callback closure are therefore not recreated in
 * the test. Effects clean up on dependency change, child removal and unmount.
 * Obsolete timers are NOT erased by the harness: production cleanup/guards
 * must stop their follow-up work. Assertions inspect rendered controls, text,
 * transport calls and parent lifecycle, never implementation hook positions. */
function mountFiles() {
  const frames = new Map<string, Frame>();
  const activeFrames = new Set<string>();
  const effects: Array<() => void> = [];
  const timers = new Map<number, () => unknown>();
  const requests: RequestRecord[] = [];
  const uploads: UploadRecord[] = [];
  const moduleCache = new Map<string, unknown>();
  let current: Frame | undefined;
  let currentProject = projectA;
  let tree: ReactNode;
  let uploaderProps: Props | undefined;
  let dirty = false, mounted = true, nextTimer = 0, lateParentUpdates = 0;

  function slot() {
    assert.ok(current, "hooks execute inside the live Files tree");
    return { frame: current, index: current.index++ };
  }
  function useState<T>(initial: T | (() => T)): [T, (next: SetStateAction<T>) => void] {
    const { frame, index } = slot();
    if (!(index in frame.slots)) frame.slots[index] = typeof initial === "function" ? (initial as () => T)() : initial;
    return [frame.slots[index] as T, (next) => {
      if (!frame.mounted) { if (frame.root) lateParentUpdates += 1; return; }
      const value = typeof next === "function" ? (next as (old: T) => T)(frame.slots[index] as T) : next;
      if (!Object.is(value, frame.slots[index])) dirty = true;
      frame.slots[index] = value;
    }];
  }
  function useRef<T>(initial: T): { current: T } {
    const { frame, index } = slot();
    if (!(index in frame.slots)) frame.slots[index] = { current: initial };
    return frame.slots[index] as { current: T };
  }
  function useMemo<T>(create: () => T, deps: DependencyList): T {
    const { frame, index } = slot();
    const prior = frame.slots[index] as { value: T; deps: DependencyList } | undefined;
    if (!prior || !sameDeps(prior.deps, deps)) frame.slots[index] = { value: create(), deps };
    return (frame.slots[index] as { value: T }).value;
  }
  function useCallback<T>(callback: T, deps: DependencyList): T {
    const { frame, index } = slot();
    const prior = frame.slots[index] as { value: T; deps: DependencyList } | undefined;
    if (!prior || !sameDeps(prior.deps, deps)) frame.slots[index] = { value: callback, deps };
    return (frame.slots[index] as { value: T }).value;
  }
  function useId() { return useRef(`files-gate-id-${frames.size}`).current; }
  function useEffect(callback: EffectCallback, deps?: DependencyList) {
    const { frame, index } = slot();
    const prior = frame.effects.get(index);
    if (prior && sameDeps(prior.deps, deps)) return;
    effects.push(() => {
      if (!frame.mounted) return;
      prior?.cleanup?.();
      const cleanup = callback();
      frame.effects.set(index, { deps, cleanup: typeof cleanup === "function" ? cleanup : undefined });
    });
  }
  const fetchSeam: typeof fetch = (input, init) => new Promise<Response>((resolve, reject) => {
    const request: RequestRecord = {
      url: String(input), method: init?.method ?? "GET", credentials: init?.credentials, signal: init?.signal,
      settled: false,
      resolve(response) { request.settled = true; resolve(response); },
      reject(error) { request.settled = true; reject(error); },
    };
    requests.push(request);
    assert.equal(request.method, "GET", "upload confirmation/retry must never write");
    assert.ok(request.url === api(projectA) || request.url === api(projectB), "no provider, other endpoint or external request");
  });
  function uploadSeam(fileName: string, file: File, options: UploadRecord["options"]) {
    return new Promise<{ url: string; downloadUrl: string }>((resolve, reject) => {
      const request: UploadRecord = {
        fileName, file, options, settled: false,
        resolve(blob) { request.settled = true; resolve(blob); },
        reject(error) { request.settled = true; reject(error); },
      };
      uploads.push(request);
    });
  }
  function setTimeoutSeam(callback: () => unknown) { const id = ++nextTimer; timers.set(id, callback); return id; }
  function clearTimeoutSeam(id: number) { timers.delete(id); }
  const windowSeam = { setTimeout: setTimeoutSeam, clearTimeout: clearTimeoutSeam };
  function compile(relativeFile: string) {
    const absolute = path.join(ROOT, relativeFile);
    return ts.transpileModule(readFileSync(absolute, "utf8"), {
      fileName: absolute,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    }).outputText;
  }
  // Real children of the live tree, compiled here rather than mocked, so the
  // tab is executed against the components it actually renders. Keyed by
  // import id because FileShareControls is a SIBLING of the tab: its relative
  // id resolves against the component's own directory, not this test's, and
  // the plain runtime require below cannot find it.
  const childModules: Record<string, string> = {
    "@/components/admin/FileUpload": "components/admin/FileUpload.tsx",
    "@/components/app/LoadFailureNotice": "components/app/LoadFailureNotice.tsx",
    "./FileShareControls": `${path.dirname(componentFile)}/FileShareControls.tsx`,
  };
  const scopedRequire = (id: string): unknown => {
    if (id === "react") return { ...runtimeRequire("react"), useState, useRef, useMemo, useCallback, useEffect, useId };
    if (id === "@vercel/blob/client") return { upload: uploadSeam };
    // A private FileUpload goes through the presigned helper, which always
    // uploads private; the seam records it the same way.
    if (id === "@/lib/private-blob-upload-client") {
      return { uploadPrivateFile: (file: File, fileName: string, options: UploadRecord["options"]) =>
        uploadSeam(fileName, file, { ...options, access: "private" }) };
    }
    if (id === "next/link") return { __esModule: true, default: "a" };
    if (id === "@/components/admin/ConfirmDialog") return { useConfirmDialog: () => ({ confirm: async () => false, ConfirmDialogEl: null }) };
    const childFile = childModules[id];
    if (childFile) {
      if (!moduleCache.has(id)) {
        const output = {};
        // Children share the controlled transport. An unseamed fetch anywhere
        // in the tree must fail loudly against the assertions in fetchSeam
        // rather than quietly reaching the network.
        new Function("require", "exports", "fetch", compile(childFile))(scopedRequire, output, fetchSeam);
        moduleCache.set(id, output);
      }
      return moduleCache.get(id);
    }
    return runtimeRequire(id.startsWith("@/") ? path.join(ROOT, id.slice(2)) : id);
  };
  const output: { default?: (props: { projectId: string }) => ReactNode } = {};
  new Function("require", "exports", "fetch", "setTimeout", "clearTimeout", "window", compile(componentFile))(
    scopedRequire, output, fetchSeam, setTimeoutSeam, clearTimeoutSeam, windowSeam,
  );
  assert.ok(output.default, "load the real FilesTab export");
  const component = output.default;

  function cleanup(frame: Frame) {
    frame.mounted = false;
    for (const effect of frame.effects.values()) effect.cleanup?.();
    frame.effects.clear();
  }
  function renderComponent(fn: Component, props: Props, key: string): ReactNode {
    let frame = frames.get(key);
    if (frame && frame.component !== fn) { cleanup(frame); frame = undefined; }
    frame ??= { component: fn, slots: [], effects: new Map(), index: 0, mounted: true, root: key === "root" };
    frames.set(key, frame); activeFrames.add(key); frame.index = 0;
    const prior = current; current = frame;
    const node = fn(props); current = prior;
    return renderNode(node, `${key}/output`);
  }
  function renderNode(node: ReactNode, key: string): ReactNode {
    if (Array.isArray(node)) return node.map((child, index) => renderNode(child, `${key}/${isValidElement(child) ? child.key ?? index : index}`));
    if (!isValidElement<Props>(node)) return node;
    if (typeof node.type === "function") {
      if (node.props.handleUploadUrl) uploaderProps = node.props;
      return renderComponent(node.type as Component, node.props, key);
    }
    return cloneElement(node, { children: renderNode(node.props.children, `${key}/children`) });
  }
  function render() {
    if (!mounted) return;
    let passes = 0;
    do {
      dirty = false; uploaderProps = undefined; activeFrames.clear();
      tree = renderComponent(component as Component, { projectId: currentProject } as Props, "root");
      for (const [key, frame] of frames) if (!activeFrames.has(key)) { cleanup(frame); frames.delete(key); }
      for (const effect of effects.splice(0)) effect();
      assert.ok(++passes < 16, "live Files tree must settle");
    } while (dirty);
  }
  async function flush() {
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.doesNotThrow(render, "untrusted file-list data must not crash the live Files tree");
  }
  function control(id: string) { return elements(tree).find((node) => node.props.id === id); }
  function button(label: RegExp) { return elements(tree).find((node) => node.type === "button" && label.test(text(node))); }
  function press(node: Element | undefined) {
    assert.ok(node, "expected a visible Files action");
    if (!node.props.disabled && node.props["aria-disabled"] !== true && node.props["aria-disabled"] !== "true") node.props.onClick?.();
  }
  function change(id: string, value: string) {
    const node = control(id); assert.ok(node, `expected Files field ${id}`);
    assert.ok(!node.props.disabled && !node.props.readOnly, `field ${id} must be editable`);
    node.props.onChange?.({ target: { value } }); render();
  }
  function openForm() {
    if (!control("files-tab-category")) { press(elements(tree).find((node) => node.type === "button" && (node.props as Record<string, unknown>)["data-project-add-door"] === true)); render(); }
    assert.ok(control("files-tab-category"), "open the existing upload form");
  }
  function draft(category = "NDA", notes = submittedNotes) {
    openForm(); change("files-tab-category", category); change("files-tab-notes-optional", notes);
  }
  function beginUpload(name = receiptA.fileName) {
    const input = elements(tree).find((node) => node.type === "input" && node.props.type === "file");
    assert.ok(input?.props.onChange, "use the actual FileUpload input handler");
    const before = uploads.length;
    input.props.onChange({ target: { value: name, files: [new File([new Uint8Array([1, 2, 3])], name, { type: "application/pdf" })] } });
    render();
    assert.equal(uploads.length, before + 1, "the real upload child reaches only the controlled storage seam");
    return uploads.at(-1)!;
  }
  function pendingRead(id = currentProject) {
    const request = requests.find((item) => !item.settled && item.url === api(id));
    assert.ok(request, `expected pending current-project file GET for ${id}`); return request;
  }
  render();
  return {
    requests, uploads, render, flush, control, button, press, change, openForm, draft, beginUpload, pendingRead,
    text: () => text(tree),
    nodes: () => elements(tree),
    uploader: () => uploaderProps,
    parentLateUpdates: () => lateParentUpdates,
    activeReads: (id = currentProject) => requests.filter((item) => item.url === api(id) && !item.settled),
    async reply(request: RequestRecord, response: Response) { request.resolve(response); await flush(); },
    async reject(request: RequestRecord, error = new Error(rawError)) { request.reject(error); await flush(); },
    async finishUpload(request: UploadRecord, receipt = receiptA) { request.resolve(receipt); await flush(); },
    async failUpload(request: UploadRecord) { request.reject(new Error(rawError)); await flush(); },
    async runTimers() { for (const [id, callback] of [...timers]) { timers.delete(id); callback(); } await flush(); },
    async switchProject(id: string) { currentProject = id; render(); await flush(); },
    unmount() { mounted = false; for (const frame of frames.values()) cleanup(frame); frames.clear(); },
  };
}
type Harness = ReturnType<typeof mountFiles>;

async function ready(files: unknown = []) {
  const h = mountFiles(); await h.reply(h.pendingRead(), json(files)); return h;
}
function refresh(h: Harness) { return h.button(/(?:refresh.*files|load.*files.*again|retry.*files)/i); }
function assertSafe(h: Harness) { assert.doesNotMatch(h.text(), new RegExp(rawError)); }
function assertLoadFailure(h: Harness) {
  assert.match(h.text(), /not loaded|could not be loaded|couldn't load|unable to load/i, "show an authored inline load notice");
  assert.doesNotMatch(h.text(), /No files yet/i, "a failed read is not an empty project");
  assert.ok(refresh(h), "offer an in-tab read retry");
  assertSafe(h);
}
function assertPending(h: Harness, receipt = receiptA, notes = submittedNotes, categoryLabel = "NDA") {
  assert.match(h.text(), /transferred|uploaded|transfer (?:is )?complete/i, "say the file transferred");
  assert.match(h.text(), /not (?:yet )?confirmed|unconfirmed|awaiting|waiting|checking|confirming/i, "distinguish transfer from attachment confirmation");
  assert.ok(h.text().includes(receipt.fileName), "retain the selected filename, not just a generic upload notice");
  assert.ok(h.text().includes(notes.trim()), "show the notes submitted with this transfer");
  assert.ok(h.text().includes(categoryLabel), "show the category submitted with this transfer");
  assert.doesNotMatch(h.text(), /No files yet/i, "a pending transfer is not an empty project");
  assert.ok(refresh(h), "offer read-only confirmation recovery");
  assert.match(h.text(), /without (?:re-?)?upload|do not (?:re-?)?upload|don't (?:re-?)?upload|does not (?:re-?)?upload|won't (?:re-?)?upload/i, "explain that refreshing does not upload again");
  assert.ok(!h.nodes().some((node) => node.type === "a" && (node.props.href === receipt.url || node.props.href === receipt.downloadUrl)), "never offer the private blob URL as a download");
  assertSafe(h);
}
function assertFile(h: Harness, file: ProjectFile) {
  const links = h.nodes().filter((node) => node.type === "a" && node.props.href === download(file));
  assert.equal(links.length, 1, "one accepted row uses this project's authenticated content proxy");
  assert.equal(text(links[0]), file.fileName);
}
async function transfer(h: Harness) {
  h.draft(); const upload = h.beginUpload(); await h.finishUpload(upload); await h.runTimers();
  return { upload, read: h.pendingRead() };
}
type FailureCase = { name: string; response?: () => Response; network?: boolean };
const loadFailures: FailureCase[] = [
  { name: "HTTP 401", response: () => json({ error: "Sign in to load project files." }, 401) },
  { name: "HTTP 403", response: () => json({ error: "Project files could not be loaded for this account." }, 403) },
  { name: "HTTP 500", response: () => json({ error: "Internal server error" }, 500) },
  { name: "network rejection", network: true },
  { name: "invalid JSON", response: () => new Response("{not-json", { status: 200 }) },
  { name: "non-array payload", response: () => json({ files: [] }) },
  { name: "null row", response: () => json([null]) },
  { name: "missing blob URL", response: () => json([{ ...savedA, blobUrl: undefined }]) },
  { name: "invalid file type", response: () => json([{ ...savedA, fileType: null }]) },
  { name: "invalid notes", response: () => json([{ ...savedA, notes: { invalid: true } }]) },
  { name: "unknown category", response: () => json([{ ...savedA, category: "NOT_A_FILE_CATEGORY" }]) },
  { name: "wrong-project row", response: () => json([savedB]) },
];
async function refuse(h: Harness, request: RequestRecord, failure: FailureCase) {
  if (failure.network) await h.reject(request); else await h.reply(request, failure.response!());
}

test("FU1 healthy initial empty state and category fixtures are real", async () => {
  assert.ok(PROJECT_FILE_CATEGORIES.some((category) => category.value === savedA.category));
  const h = await ready();
  assert.match(h.text(), /No files yet/);
  assert.doesNotMatch(h.text(), /not loaded|could not be loaded|unconfirmed/i);
  h.openForm();
  const options = elements(h.control("files-tab-category")?.props.children).filter((node) => node.type === "option").map((node) => node.props.value);
  assert.deepEqual(options, PROJECT_FILE_CATEGORIES.map((category) => category.value));
  assert.equal(h.control("files-tab-category")?.props.value, "OTHER");
  h.unmount();
});

test("FU1 preserves grouping, metadata, proposal source/asset actions and delete controls", async () => {
  const proposal = fileRow({ id: "proposal-file", category: "OTHER", fileName: "pitch.html", fileType: "text/html", blobUrl: "https://files-recovery.invalid/pitch.html", notes: "Source note\nproposal:source", fileSize: 2048 });
  const asset = fileRow({ id: "asset-file", category: "INSURANCE", fileName: "hero.jpg", fileType: "image/jpeg", blobUrl: "https://files-recovery.invalid/hero.jpg", notes: "Image note\nproposal:asset assets/hero.jpg", uploadedBy: "client", uploadedByName: "Synthetic Client" });
  const h = await ready([savedA, proposal, asset]);
  for (const file of [savedA, proposal, asset]) assertFile(h, file);
  const headings = h.nodes().filter((node) => node.type === "h3").map(text);
  assert.deepEqual(headings, ["NDA", "Insurance", "Other"]);
  assert.match(h.text(), /Synthetic Producer/); assert.match(h.text(), /Synthetic Client/);
  // Every row says which side uploaded it. The team-side badge reads "Team";
  // it said "Production Engine" until the file-sharing parity work renamed it,
  // and documents-library-donor-parity now pins that wording. Assert the badge
  // per row rather than anywhere on the page, so a row that loses its origin
  // cannot hide behind another row that still has one.
  const origins = h.nodes().filter((node) => node.type === "span" && ["Team", "Client"].includes(text(node))).map(text);
  assert.deepEqual(origins, ["Team", "Client", "Team"], "producer rows read Team, the client row reads Client");
  assert.match(h.text(), /2\.0 KB/);
  assert.match(h.text(), /Source note/); assert.match(h.text(), /assets\/hero\.jpg/);
  assert.ok(h.nodes().some((node) => node.type === "a" && node.props.href === `/app/production/projects/${projectA}/proposal` && text(node) === "Open Proposal"));
  assert.equal(h.nodes().filter((node) => node.type === "button" && text(node) === "Delete").length, 3);
  h.press(h.button(/^Map asset$/)); h.render();
  assert.ok(h.nodes().some((node) => node.props["aria-label"] === `Proposal asset path for ${savedA.fileName}`));
  assert.ok(h.button(/^Save$/)); assert.ok(h.button(/^Cancel$/));
  assert.equal(h.requests.length, 1); h.unmount();
});

test("FU1 actual FileUpload retains private access and upload-start payload semantics", async () => {
  const h = await ready(); h.draft();
  assert.equal(h.uploader()?.access, "private");
  assert.equal(h.uploader()?.accept, FILE_UPLOAD_ACCEPT);
  assert.equal(h.uploader()?.maxSizeMB, MAX_FILE_SIZE_MB);
  assert.equal(h.uploader()?.handleUploadUrl, `${api()}/upload`);
  const upload = h.beginUpload();
  assert.equal(upload.options.access, "private");
  assert.equal(upload.options.handleUploadUrl, `${api()}/upload`);
  assert.deepEqual(JSON.parse(upload.options.clientPayload!), { category: "NDA", notes: submittedNotes, fileSize: upload.file.size });
  h.change("files-tab-category", "INSURANCE"); h.change("files-tab-notes-optional", newerNotes);
  assert.deepEqual(JSON.parse(upload.options.clientPayload!), { category: "NDA", notes: submittedNotes, fileSize: 3 });
  assert.equal(h.requests.length, 1); h.unmount();
});

test("FU1 a rejected transfer is not an attachment receipt and keeps the editable draft", async () => {
  const h = await ready(); h.draft(); const upload = h.beginUpload(); await h.failUpload(upload);
  assert.equal(h.control("files-tab-category")?.props.value, "NDA");
  assert.equal(h.control("files-tab-notes-optional")?.props.value, submittedNotes);
  assert.match(h.text(), /upload did not complete/i); assertSafe(h);
  await h.runTimers(); assert.equal(h.requests.length, 1); assert.equal(h.uploads.length, 1); h.unmount();
});

for (const failure of loadFailures) {
  test(`FU1 initial ${failure.name} is a recoverable load failure, never empty`, async () => {
    const h = mountFiles(); await refuse(h, h.pendingRead(), failure); assertLoadFailure(h);
    h.press(refresh(h)); h.render(); await h.reply(h.pendingRead(), json([savedA]));
    assertFile(h, savedA); assert.equal(h.uploads.length, 0); h.unmount();
  });
}

for (const failure of loadFailures.filter((entry) => ["HTTP 500", "network rejection", "invalid JSON", "null row"].includes(entry.name))) {
  test(`FU1 ${failure.name} on refresh keeps previously confirmed files visible`, async () => {
    const h = await ready([savedA]); h.press(refresh(h)); h.render();
    assertFile(h, savedA); await refuse(h, h.pendingRead(), failure);
    assertFile(h, savedA); assertLoadFailure(h); assert.equal(h.uploads.length, 0); h.unmount();
  });
}

test("FU1 transfer receipt stays visible while its first confirmation read is unresolved", async () => {
  const h = await ready(); h.draft(); const upload = h.beginUpload(); await h.finishUpload(upload);
  assertPending(h);
  assert.equal(h.control("files-tab-category")?.props.value, "NDA");
  assert.equal(h.control("files-tab-notes-optional")?.props.value, submittedNotes);
  await h.runTimers(); assertPending(h); assert.equal(h.activeReads().length, 1);
  assert.ok(refresh(h)?.props.disabled, "disable the pending refresh control");
  assert.equal(h.uploads.length, 1); h.unmount();
});

test("FU1 exact current-project blob URL confirms despite the provider filename suffix", async () => {
  const h = await ready(); const { read } = await transfer(h);
  await h.reply(read, json([savedA])); assertFile(h, savedA);
  assert.doesNotMatch(h.text(), /not (?:yet )?confirmed|unconfirmed|awaiting|confirming/i);
  assert.equal(h.control("files-tab-category"), undefined, "close the original submitted form only after confirmation");
  h.openForm(); assert.equal(h.control("files-tab-category")?.props.value, "OTHER");
  assert.equal(h.control("files-tab-notes-optional")?.props.value, "");
  assert.equal(h.uploads.length, 1); h.unmount();
});

test("FU1 repeated healthy empty readback remains pending and retries GET only", async () => {
  const h = await ready(); const { read } = await transfer(h);
  await h.reply(read, json([])); assertPending(h);
  assert.doesNotMatch(h.text(), /not loaded|could not be loaded/i, "successful premature reads are not HTTP failures");
  for (let count = 0; count < 2; count++) {
    h.press(refresh(h)); h.render(); await h.reply(h.pendingRead(), json([])); assertPending(h);
  }
  h.press(refresh(h)); h.render(); await h.reply(h.pendingRead(), json([savedA])); assertFile(h, savedA);
  assert.equal(h.uploads.length, 1); assert.ok(h.requests.every((request) => request.method === "GET")); h.unmount();
});

for (const failure of loadFailures.filter((entry) => ["HTTP 500", "network rejection", "invalid JSON", "non-array payload", "null row", "missing blob URL"].includes(entry.name))) {
  test(`FU1 post-transfer ${failure.name} preserves the receipt and submitted metadata`, async () => {
    const h = await ready(); const { read } = await transfer(h);
    await refuse(h, read, failure); assertLoadFailure(h); assertPending(h);
    h.press(refresh(h)); h.render(); await h.reply(h.pendingRead(), json([savedA])); assertFile(h, savedA);
    assert.equal(h.uploads.length, 1); h.unmount();
  });
}

for (const [name, unrelated] of [
  ["same filename but different URL", fileRow({ id: "different-url", fileName: receiptA.fileName, blobUrl: "https://files-recovery.invalid/not-the-upload.pdf" })],
  ["unrelated file", fileRow({ id: "unrelated-file", category: "INSURANCE", fileName: "other-insurance.pdf", blobUrl: "https://files-recovery.invalid/unrelated.pdf", notes: "Unrelated notes" })],
] as const) {
  test(`FU1 ${name} does not confirm or discard a pending receipt`, async () => {
    const h = await ready(); const { read } = await transfer(h);
    await h.reply(read, json([unrelated])); assertPending(h); assertFile(h, unrelated);
    h.press(refresh(h)); h.render(); await h.reply(h.pendingRead(), json([unrelated, savedA]));
    assertFile(h, unrelated); assertFile(h, savedA); assert.equal(h.uploads.length, 1); h.unmount();
  });
}

test("FU1 exact URL on a wrong-project row never confirms or renders in this project", async () => {
  const h = await ready(); const { read } = await transfer(h);
  const wrong = fileRow({ projectId: projectB });
  await h.reply(read, json([wrong])); assertPending(h);
  assert.ok(!h.nodes().some((node) => node.type === "a" && node.props.href?.includes(`/files/${wrong.id}/content`)));
  h.press(refresh(h)); h.render(); await h.reply(h.pendingRead(), json([savedA])); assertFile(h, savedA); h.unmount();
});

test("FU1 closing and reopening the form preserves the pending receipt without another upload", async () => {
  const h = await ready(); const { read } = await transfer(h); await h.reply(read, json([]));
  assertPending(h); h.press(h.button(/^Cancel$/)); h.render(); assertPending(h);
  h.openForm(); assertPending(h);
  h.press(refresh(h)); h.render(); await h.reply(h.pendingRead(), json([savedA]));
  assertFile(h, savedA); assert.equal(h.uploads.length, 1); h.unmount();
});

test("FU1 a late real-child callback keeps submitted metadata separate from a newer draft", async () => {
  const h = await ready(); h.draft(); const upload = h.beginUpload();
  h.change("files-tab-category", "INSURANCE"); h.change("files-tab-notes-optional", newerNotes);
  await h.finishUpload(upload); await h.runTimers(); assertPending(h);
  assert.equal(h.control("files-tab-category")?.props.value, "INSURANCE");
  assert.equal(h.control("files-tab-notes-optional")?.props.value, newerNotes);
  await h.reply(h.pendingRead(), json([savedA])); assertFile(h, savedA);
  assert.equal(h.control("files-tab-category")?.props.value, "INSURANCE", "confirmation must not close/reset the newer form");
  assert.equal(h.control("files-tab-notes-optional")?.props.value, newerNotes);
  assert.deepEqual(JSON.parse(upload.options.clientPayload!), { category: "NDA", notes: submittedNotes, fileSize: 3 });
  assert.equal(h.uploads.length, 1); h.unmount();
});

test("FU1 later healthy refresh does not complete an already-confirmed receipt twice", async () => {
  const h = await ready(); const { read } = await transfer(h); await h.reply(read, json([savedA]));
  h.draft("INSURANCE", newerNotes); h.press(refresh(h)); h.render();
  await h.reply(h.pendingRead(), json([savedA])); assertFile(h, savedA);
  assert.equal(h.control("files-tab-category")?.props.value, "INSURANCE");
  assert.equal(h.control("files-tab-notes-optional")?.props.value, newerNotes);
  assert.equal(h.uploads.length, 1); h.unmount();
});

test("FU1 ordinary repeated load retries are singleflight and visibly disabled", async () => {
  const h = mountFiles(); await h.reply(h.pendingRead(), json({}, 500)); assertLoadFailure(h);
  const retry = refresh(h); h.press(retry); h.press(retry); h.render();
  assert.equal(h.activeReads().length, 1, "overlapping retries issue one GET");
  assert.ok(refresh(h)?.props.disabled, "show disabled refresh while reading");
  h.press(refresh(h)); h.render(); assert.equal(h.activeReads().length, 1);
  await h.reply(h.pendingRead(), json([])); assert.match(h.text(), /No files yet/); assert.equal(h.uploads.length, 0); h.unmount();
});

test("FU1 automatic confirmation and manual refresh cannot overlap or re-upload", async () => {
  const h = await ready(); const { read } = await transfer(h);
  assert.ok(refresh(h)?.props.disabled); h.press(refresh(h)); h.press(refresh(h)); h.render();
  assert.equal(h.activeReads().length, 1); assert.equal(h.pendingRead(), read);
  await h.reply(read, json([]));
  const retry = refresh(h); h.press(retry); h.press(retry); h.render();
  assert.equal(h.activeReads().length, 1); assert.ok(refresh(h)?.props.disabled);
  await h.reply(h.pendingRead(), json([savedA])); assertFile(h, savedA);
  assert.equal(h.uploads.length, 1); assert.ok(h.requests.every((request) => request.credentials === "include")); h.unmount();
});

test("FU1 an initial read already in flight cannot lose a later receipt or start overlapping GETs", async () => {
  const h = mountFiles(); const initial = h.pendingRead();
  h.draft(); const upload = h.beginUpload(); await h.finishUpload(upload); await h.runTimers();
  assert.equal(h.activeReads().length, 1, "initial read and automatic confirmation share singleflight");
  assertPending(h);
  await h.reply(initial, json([])); await h.runTimers(); assertPending(h);
  if (!h.activeReads().length) { h.press(refresh(h)); h.render(); }
  assert.equal(h.activeReads().length, 1);
  await h.reply(h.pendingRead(), json([savedA])); assertFile(h, savedA);
  assert.equal(h.uploads.length, 1); h.unmount();
});

for (const phase of ["initial", "confirmation"] as const) {
  for (const result of ["success", "network failure"] as const) {
    test(`FU1 late old-project ${phase} ${result} cannot enter or clear the new project`, async () => {
      const h = phase === "initial" ? mountFiles() : await ready();
      const oldRead = phase === "initial" ? h.pendingRead() : (await transfer(h)).read;
      await h.switchProject(projectB); await h.reply(h.pendingRead(projectB), json([savedB]));
      h.draft("INSURANCE", newerNotes);
      if (result === "success") await h.reply(oldRead, json([savedA])); else await h.reject(oldRead);
      await h.runTimers(); assertFile(h, savedB);
      assert.ok(!h.nodes().some((node) => node.type === "a" && node.props.href?.includes(`/files/${savedA.id}/content`)));
      assert.equal(h.control("files-tab-category")?.props.value, "INSURANCE");
      assert.equal(h.control("files-tab-notes-optional")?.props.value, newerNotes);
      assert.doesNotMatch(h.text(), /not loaded|could not be loaded/i, "an old failure must not become the new project's error");
      assert.equal(h.activeReads(projectA).length, 0); h.unmount();
    });
  }
}

test("FU1 a late upload callback from the old project cannot clear the new draft or trigger GETs", async () => {
  const h = await ready(); h.draft(); const upload = h.beginUpload();
  await h.switchProject(projectB); await h.reply(h.pendingRead(projectB), json([savedB])); h.draft("INSURANCE", newerNotes);
  const before = h.requests.length; await h.finishUpload(upload); await h.runTimers();
  assert.equal(h.requests.length, before, "obsolete receipts cannot request either project's files");
  assertFile(h, savedB); assert.equal(h.control("files-tab-category")?.props.value, "INSURANCE");
  assert.equal(h.control("files-tab-notes-optional")?.props.value, newerNotes);
  assert.ok(!h.text().includes(receiptA.fileName)); h.unmount();
});

for (const oldWork of ["initial read", "upload callback"] as const) {
  test(`FU1 an old-project ${oldWork} cannot replace a newer pending receipt`, async () => {
    const h = oldWork === "initial read" ? mountFiles() : await ready();
    const oldRead = oldWork === "initial read" ? h.pendingRead() : undefined;
    let oldUpload: UploadRecord | undefined;
    if (oldWork === "upload callback") { h.draft(); oldUpload = h.beginUpload(); }
    await h.switchProject(projectB); await h.reply(h.pendingRead(projectB), json([savedB]));
    // A producer can close the old form before choosing a different file in B.
    // Execute a freshly mounted real FileUpload, not a fabricated callback.
    if (h.control("files-tab-category")) { h.press(h.button(/^Cancel$/)); h.render(); }
    h.draft("INSURANCE", newerNotes);
    const receiptB: Receipt = { ...receiptA, url: "https://files-recovery.invalid/insurance-new-b.pdf", downloadUrl: "https://files-recovery.invalid/insurance-new-b.pdf?download=1", fileName: "insurance-certificate.pdf" };
    const newUpload = h.beginUpload(receiptB.fileName); await h.finishUpload(newUpload, receiptB); await h.runTimers();
    const newRead = h.pendingRead(projectB); assertPending(h, receiptB, newerNotes, "Insurance");
    const before = h.requests.length;
    if (oldRead) await h.reply(oldRead, json([savedA]));
    if (oldUpload) await h.finishUpload(oldUpload);
    await h.runTimers();
    assert.equal(h.requests.length, before, "old work cannot schedule another project's read");
    assertPending(h, receiptB, newerNotes, "Insurance");
    assert.ok(!h.text().includes(receiptA.fileName));
    const acceptedB = fileRow({ id: "newly-confirmed-b", projectId: projectB, category: "INSURANCE", fileName: "insurance-new-b.pdf", blobUrl: receiptB.url, notes: newerNotes });
    await h.reply(newRead, json([savedB, acceptedB])); assertFile(h, savedB); assertFile(h, acceptedB);
    assert.equal(h.uploads.length, oldWork === "upload callback" ? 2 : 1); h.unmount();
  });
}

test("FU1 queued confirmation work becomes obsolete when the project changes", async () => {
  const h = await ready(); h.draft(); const upload = h.beginUpload(); await h.finishUpload(upload);
  const priorReads = [...h.activeReads()];
  await h.switchProject(projectB); await h.reply(h.pendingRead(projectB), json([savedB])); h.draft("INSURANCE", newerNotes);
  const before = h.requests.length; await h.runTimers();
  for (const read of priorReads) await h.reply(read, json([savedA]));
  await h.runTimers(); assert.equal(h.requests.length, before, "old timers/read completion cannot launch follow-up work");
  assertFile(h, savedB); assert.equal(h.control("files-tab-notes-optional")?.props.value, newerNotes); h.unmount();
});

for (const phase of ["initial", "confirmation"] as const) {
  for (const result of ["success", "network failure"] as const) {
    test(`FU1 unmounted ${phase} ${result} performs no parent update or follow-up read`, async () => {
      const h = phase === "initial" ? mountFiles() : await ready();
      const read = phase === "initial" ? h.pendingRead() : (await transfer(h)).read;
      h.unmount(); const requestsBefore = h.requests.length; const updatesBefore = h.parentLateUpdates();
      if (result === "success") await h.reply(read, json([savedA])); else await h.reject(read);
      await h.runTimers(); assert.equal(h.requests.length, requestsBefore); assert.equal(h.parentLateUpdates(), updatesBefore);
    });
  }
}

test("FU1 unmounted real-child upload completion performs no parent update or confirmation work", async () => {
  const h = await ready(); h.draft(); const upload = h.beginUpload(); h.unmount();
  const before = h.requests.length; const updatesBefore = h.parentLateUpdates();
  await h.finishUpload(upload); await h.runTimers();
  assert.equal(h.requests.length, before); assert.equal(h.parentLateUpdates(), updatesBefore);
});

test("FU1 unmount invalidates queued confirmation timers and their follow-up work", async () => {
  const h = await ready(); h.draft(); const upload = h.beginUpload(); await h.finishUpload(upload);
  const alreadyStarted = [...h.activeReads()]; h.unmount();
  const before = h.requests.length; const updatesBefore = h.parentLateUpdates(); await h.runTimers();
  for (const read of alreadyStarted) await h.reply(read, json([savedA]));
  await h.runTimers(); assert.equal(h.requests.length, before); assert.equal(h.parentLateUpdates(), updatesBefore);
});
