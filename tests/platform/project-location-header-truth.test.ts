import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { isValidElement, type DependencyList, type EffectCallback, type ReactElement, type ReactNode, type SetStateAction } from "react";
import ts from "typescript";

// LH1: execute the real page, route wrapper and LocationsTab. Only page reads,
// navigation, React scheduling, HTTP and unrelated child controls are seams.
// No database, app server, provider, prior test import, or product edit is used.
// This proves rendered values and notifications, not an actual RSC/browser merge.
const ROOT = path.resolve(import.meta.dirname, "../..");
const PAGE = "app/app/production/projects/[id]/locations/page.tsx";
const WRAPPER = "app/app/production/projects/[id]/locations/LocationsTabClient.tsx";
const TAB = "app/app/production/projects/[id]/tabs/LocationsTab.tsx";
const runtimeRequire = createRequire(import.meta.url);
const projectA = "header-project-a", projectB = "header-project-b";
const locationA = "header-location-a", locationB = "header-location-b";
const api = (id = projectA) => "/api/production/projects/" + id + "/locations";
const canonical = (id = locationA) => "/api/production/locations/" + id;
const json = (value: unknown, status = 200) => Response.json(value, { status });
type Props = {
  children?: ReactNode; id?: string; value?: string | number; disabled?: boolean;
  readOnly?: boolean; className?: string; label?: string; message?: string;
  projectId?: string; onUpdate?: () => unknown; accept?: string;
  onClick?: () => unknown; onChange?: (event: { target: { value: string } }) => unknown;
  onUpload?: (file: { url: string; fileName: string; fileType: string }) => unknown;
};
type Element = ReactElement<Props>;
type Component = (props: { projectId: string; onUpdate?: () => unknown }) => ReactNode;
type RequestRecord = {
  url: string; method: string; body: Record<string, unknown>; settled: boolean;
  resolve(response: Response): void; reject(error: Error): void;
};

function elements(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Props>(node)) return [];
  // Page-local presentation functions are real. Client/module boundaries below
  // are inert host elements, so this never calls a client hook without its frame.
  if (typeof node.type === "function") return elements((node.type as (props: Props) => ReactNode)(node.props));
  return [node, ...elements(node.props.children)];
}
function text(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join(" ").replace(/\s+/g, " ").trim();
  if (!isValidElement<Props>(node)) return "";
  if (typeof node.type === "function") return text((node.type as (props: Props) => ReactNode)(node.props));
  return text(node.props.children);
}
function load(file: string, requireSeam: (id: string) => unknown, globals: Record<string, unknown> = {}) {
  const absolute = path.join(ROOT, file);
  assert.ok(existsSync(absolute), "expected live source: " + file);
  const { outputText } = ts.transpileModule(readFileSync(absolute, "utf8"), {
    fileName: absolute,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const exports: Record<string, unknown> = {};
  new Function("require", "exports", ...Object.keys(globals), outputText)(requireSeam, exports, ...Object.values(globals));
  return exports;
}
function requireReal(id: string): unknown {
  return runtimeRequire(id.startsWith("@/") ? path.join(ROOT, id.slice(2)) : id);
}
function at(value: unknown, ...keys: string[]): unknown {
  for (const key of keys) {
    assert.ok(value && typeof value === "object", "query contains " + keys.join("."));
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}
function savedLocation(id = locationA, extra: Record<string, unknown> = {}) {
  return {
    id, name: "Saved Warehouse", address: "10 Fixture Street", city: "Austin", state: "TX",
    region: "Central Texas", zip: "78701", gps: null, description: "Original description",
    contactName: "Fixture contact", contactPhone: null, contactEmail: null,
    dayRateCents: 15725, dailyRate: 157.25, status: "SCOUTING",
    amenities: { power: true }, notes: "Original canonical notes",
    photos: [{ id: "photo-a", url: "https://fixtures.invalid/photo.jpg", caption: "Original photo", sortOrder: 0 }],
    agreements: [{ id: "agreement-a", fileName: "fixture-agreement.pdf", fileUrl: "https://fixtures.invalid/agreement.pdf", fileType: "application/pdf", status: "DRAFT", createdAt: "2026-09-03T12:00:00Z" }],
    scheduleDays: [], ...extra,
  };
}
function link(id = locationA, extra: Record<string, unknown> = {}) {
  return {
    id: "project-link:" + id, projectId: projectA, locationId: id,
    role: "Scout option", status: "SCOUTING", notes: "Original project notes",
    location: savedLocation(id), ...extra,
  };
}
function searchRow(id = locationA) {
  return {
    id: "location:" + id, source: "location", locationId: id, listingId: null,
    name: "Saved Warehouse", city: "Austin", state: "TX", region: "Central Texas",
    category: null, descriptor: null, tags: [], readiness: "Status: Scouting",
    status: "SCOUTING", thumbnailUrl: null, projectCount: null, alreadyLinked: false,
  };
}

async function renderPage(rows: unknown[], options: { permits?: unknown[]; missing?: boolean; signedOut?: boolean } = {}) {
  let query: unknown, queriedId: unknown, scopeCalls = 0, reads = 0;
  const exports = load(PAGE, (id) => {
    if (id === "@/lib/page-tenant") return { runPageInTenantScope: async (work: () => unknown) => {
      scopeCalls++;
      return options.signedOut ? null : work();
    } };
    if (id === "@/lib/project-utils") return { getReadableProject: async (id: string, optionsArg: unknown) => {
      reads++; queriedId = id; query = optionsArg;
      return options.missing ? null : { id, name: "Header fixture", projectLocations: rows, permits: options.permits ?? [] };
    } };
    if (id === "next/navigation") return {
      notFound: () => { throw new Error("TEST_NOT_FOUND"); },
      redirect: (target: string) => { throw new Error("TEST_REDIRECT:" + target); },
    };
    if (id === "@/components/admin/AdminPaper") return { AdminPaperPage: "test-paper" };
    if (id.endsWith("/LocationsTabClient") || id.endsWith("/LocationsTabClient.tsx")) return { __esModule: true, default: "test-locations-client" };
    if (id.endsWith("/LocationsTab")) return { __esModule: true, default: "test-locations-tab" };
    return requireReal(id);
  });
  const page = exports.default as (props: { params: Promise<{ id: string }> }) => Promise<ReactNode>;
  const tree = await page({ params: Promise.resolve({ id: projectA }) });
  const nodes = elements(tree);
  return {
    tree, nodes, query, queriedId, scopeCalls, reads,
    header: nodes.find((node) => node.type === "header"),
    aside: nodes.find((node) => node.type === "aside"),
    words: text(tree),
  };
}

function wrapperChild(refresh: () => unknown) {
  const exports = load(WRAPPER, (id) => {
    if (id === "next/navigation") return { useRouter: () => ({ refresh }) };
    if (id === "react") return {
      ...runtimeRequire("react"), useCallback: <T>(callback: T) => callback,
      useMemo: <T>(factory: () => T) => factory(),
    };
    if (id.endsWith("/LocationsTab")) return { __esModule: true, default: "test-locations-tab" };
    return requireReal(id);
  });
  const tree = (exports.default as Component)({ projectId: projectA });
  const child = elements(tree).find((node) => node.type === "test-locations-tab");
  assert.ok(child, "the live wrapper renders LocationsTab");
  assert.equal(child.props.projectId, projectA);
  assert.equal(typeof child.props.onUpdate, "function", "the wrapper supplies the refresh callback");
  return child;
}

const sameDeps = (a?: DependencyList, b?: DependencyList) =>
  !!a && !!b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
function mountLocations(options: { initial?: unknown[]; initialResponse?: () => Response; onUpdate?: () => unknown; omitCallback?: boolean } = {}) {
  const slots: unknown[] = [], requests: RequestRecord[] = [], errors: unknown[] = [];
  const effectSlots = new Map<number, { deps?: DependencyList; cleanup?: () => void }>();
  const effects: Array<() => void> = [], timers = new Map<number, () => unknown>();
  const initialReads = new Set<string>(), initialByProject = new Map([[projectA, options.initial ?? []]]);
  let index = 0, nextTimer = 0, dirty = false, mounted = true, currentProject = projectA, notifications = 0;
  let tree: ReactNode, callback = options.onUpdate;
  let notify = () => { notifications++; return callback?.(); };
  const windowSeam = {
    location: { href: "http://localhost/app/production/projects/" + currentProject + "/locations" },
    setTimeout: (work: () => unknown) => { const id = ++nextTimer; timers.set(id, work); return id; },
    clearTimeout: (id: number) => { timers.delete(id); }, confirm: () => false,
  };
  function useState<T>(initial: T | (() => T)): [T, (next: SetStateAction<T>) => void] {
    const key = index++;
    if (!(key in slots)) slots[key] = typeof initial === "function" ? (initial as () => T)() : initial;
    return [slots[key] as T, (next) => {
      if (!mounted) return;
      const value = typeof next === "function" ? (next as (prior: T) => T)(slots[key] as T) : next;
      if (!Object.is(value, slots[key])) dirty = true;
      slots[key] = value;
    }];
  }
  function useRef<T>(initial: T) {
    const key = index++;
    if (!(key in slots)) slots[key] = { current: initial };
    return slots[key] as { current: T };
  }
  function memoSlot<T>(factory: () => T, deps: DependencyList): T {
    const key = index++, prior = slots[key] as { value: T; deps: DependencyList } | undefined;
    if (!prior || !sameDeps(prior.deps, deps)) slots[key] = { value: factory(), deps };
    return (slots[key] as { value: T }).value;
  }
  function useCallback<T>(fn: T, deps: DependencyList) { return memoSlot(() => fn, deps); }
  function useEffect(work: EffectCallback, deps?: DependencyList) {
    const key = index++, prior = effectSlots.get(key);
    if (prior && sameDeps(prior.deps, deps)) return;
    effects.push(() => {
      prior?.cleanup?.();
      const cleanup = work();
      effectSlots.set(key, { deps, cleanup: typeof cleanup === "function" ? cleanup : undefined });
    });
  }
  const fetchSeam: typeof fetch = (input, init) => new Promise<Response>((resolve, reject) => {
    // The suggestion row reads its own endpoint on mount. That is an aid, not
    // the project link list, so it is answered empty and kept out of the log.
    if ((init?.method ?? "GET") === "GET" && String(input).endsWith("/locations/suggestions")) {
      resolve(json({ items: [] }));
      return;
    }
    const request: RequestRecord = {
      url: String(input), method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {},
      settled: false,
      resolve(response) { request.settled = true; resolve(response); },
      reject(error) { request.settled = true; reject(error); },
    };
    requests.push(request);
    const rowProject = [...initialByProject.keys()].find((id) => api(id) === request.url);
    if (request.method === "GET" && rowProject && !initialReads.has(request.url)) {
      initialReads.add(request.url);
      request.resolve(options.initialResponse?.() ?? json(initialByProject.get(rowProject)));
    }
  });
  const exports = load(TAB, (id) => {
    if (id === "react") return { ...runtimeRequire("react"), useState, useRef, useMemo: memoSlot, useCallback, useEffect };
    if (id === "next/navigation") throw new Error("LocationsTab must remain usable without router context");
    if (id.endsWith("/AddSheetParts")) return { SourceRow: ({ action }: { action: unknown }) => action, sheetActionClasses: "", sheetPrimaryClasses: "" };
    if (id.endsWith("/ProjectClosedContext")) return { useProjectClosed: () => false };
    if (id.startsWith("@/components/")) return {
      __esModule: true, default: id.endsWith("/Toast") ? "test-toast" : id.endsWith("/FileUpload") ? "test-upload" : "test-boundary",
    };
    return requireReal(id);
  }, {
    fetch: fetchSeam, window: windowSeam,
    document: { getElementById: () => ({ scrollIntoView() {}, focus() {} }) },
    requestAnimationFrame: (work: () => unknown) => windowSeam.setTimeout(work),
  });
  const component = exports.default as Component;
  function render() {
    if (!mounted) return;
    let passes = 0;
    do {
      dirty = false; index = 0;
      tree = component({ projectId: currentProject, ...(options.omitCallback ? {} : { onUpdate: notify }) });
      for (const effect of effects.splice(0)) effect();
      assert.ok(++passes < 16, "the real component must settle");
    } while (dirty);
  }
  async function flush() {
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.doesNotThrow(render, "untrusted responses must not crash the real LocationsTab");
    assert.deepEqual(errors, [], "event handlers do not leak rejected promises");
  }
  function invoke(work: (() => unknown) | undefined) {
    assert.ok(work, "expected a rendered action");
    const result = work();
    if (result instanceof Promise) void result.catch((error) => errors.push(error));
    render();
  }
  const control = (id: string) => elements(tree).find((node) => node.props.id === id);
  const button = (label: RegExp, within: ReactNode = tree) =>
    elements(within).find((node) => node.type === "button" && label.test(text(node)));
  const click = (node: Element | undefined) => {
    assert.ok(node, "expected a rendered button");
    if (!node.props.disabled) invoke(node.props.onClick);
  };
  const change = (id: string, value: string) => {
    const node = control(id); assert.ok(node, "expected rendered field " + id);
    assert.ok(!node.props.disabled && !node.props.readOnly, "field remains editable: " + id);
    invoke(() => node.props.onChange?.({ target: { value } }));
  };
  const cards = () => elements(tree).filter((node) => node.props.id?.startsWith("location-card-"));
  function manage(id = locationA) {
    const card = cards().find((node) => node.props.id === "location-card-" + id);
    assert.ok(card, "the requested exact-id card exists");
    click(button(/^Manage$/, card));
  }
  render();
  return {
    requests, flush, render, control, button, click, change, manage, cards,
    notifications: () => notifications,
    title: (id = locationA) => text(control("location-title-" + id)),
    words: () => text(tree),
    toast: () => elements(tree).find((node) => node.type === "test-toast")?.props.message,
    feedback: () => elements(tree).filter((node) => node.type === "p" && node.props.className?.includes("red-400")).map(text).join(" "),
    calls: (method: string, url: string) => requests.filter((r) => r.method === method && r.url === url),
    pending(method: string, url?: string) {
      const request = requests.find((r) => !r.settled && r.method === method && (url === undefined || r.url === url));
      assert.ok(request, "expected pending " + method + " " + (url ?? "request")); return request;
    },
    async reply(request: RequestRecord, response: Response) { request.resolve(response); await flush(); },
    async fail(request: RequestRecord) { request.reject(new TypeError("fixture transport failure")); await flush(); },
    async open(mode: "new" | "existing") { await flush(); click(button(mode === "new" ? /^Create New$/ : /^Link Existing$/)); },
    async search(query: string) {
      change("locations-tab-search-locations", query);
      for (const [id, work] of [...timers]) { timers.delete(id); invoke(work); }
      await flush();
    },
    async switchProject(id: string, initial: unknown[]) {
      initialByProject.set(id, initial); currentProject = id;
      windowSeam.location.href = "http://localhost/app/production/projects/" + id + "/locations";
      render(); await flush();
    },
    rerenderWithCallback(next?: () => unknown) {
      callback = next; notify = () => { notifications++; return callback?.(); }; render();
    },
    upload(label: RegExp) {
      const node = elements(tree).find((item) => item.type === "test-upload" && label.test(item.props.label ?? ""));
      assert.ok(node?.props.onUpload, "expected the real upload completion callback");
      invoke(() => node.props.onUpload?.({ url: "https://fixtures.invalid/new-file", fileName: "new-fixture-file", fileType: "application/pdf" }));
    },
    unmount() {
      mounted = false;
      for (const effect of effectSlots.values()) effect.cleanup?.();
      effectSlots.clear(); timers.clear();
    },
  };
}
type Harness = ReturnType<typeof mountLocations>;
async function withLocations(run: (h: Harness) => Promise<void>, options: Parameters<typeof mountLocations>[0] = {}) {
  const h = mountLocations(options);
  try { await h.flush(); await run(h); } finally { h.unmount(); }
}

test("header keeps the scoped project loader and project-only linkage query", async () => {
  const page = await renderPage([]);
  assert.equal(page.scopeCalls, 1); assert.equal(page.reads, 1); assert.equal(page.queriedId, projectA);
  assert.deepEqual(at(page.query, "where"), { id: projectA });
  assert.deepEqual(at(page.query, "select", "projectLocations", "select", "location", "select", "scheduleDays"), {
    where: { projectId: projectA }, select: { id: true },
  });
  assert.deepEqual(at(page.query, "select", "permits"), { select: { projectLocationId: true } });
});
test("header selects the stored project role and saved city/state", async () => {
  const { query } = await renderPage([]);
  assert.equal(at(query, "select", "projectLocations", "select", "role"), true);
  assert.equal(at(query, "select", "projectLocations", "select", "location", "select", "city"), true);
  assert.equal(at(query, "select", "projectLocations", "select", "location", "select", "state"), true);
});
test("signed-out and absent projects keep redirect and not-found behavior", async () => {
  await assert.rejects(renderPage([], { signedOut: true }), /TEST_REDIRECT:\/sign-in/);
  await assert.rejects(renderPage([], { missing: true }), /TEST_NOT_FOUND/);
});
test("empty header keeps its guidance and omits any primary callout", async () => {
  const page = await renderPage([]);
  assert.match(text(page.header), /No locations attached yet/);
  assert.match(page.words, /Location Operations/);
  assert.equal(page.aside, undefined);
});
test("attached count excludes released rows without erasing them; permits deduplicate", async () => {
  const page = await renderPage([
    link(locationA, { location: savedLocation(locationA, { scheduleDays: [{ id: "day-a" }, { id: "day-b" }] }) }),
    link(locationB, { status: "RELEASED", location: savedLocation(locationB, { scheduleDays: [{ id: "day-c" }] }) }),
  ], { permits: [{ projectLocationId: "project-link:" + locationA }, { projectLocationId: "project-link:" + locationA }, { projectLocationId: null }] });
  assert.match(text(page.header), /1 active location on this project\s*, 1 permit-linked\s*, 2 tied to shoot days/);
  assert.doesNotMatch(text(page.header), /No locations attached/);
  const released = await renderPage([link(locationA, { status: "RELEASED" })]);
  assert.match(text(released.header), /0 active location\s*s on this project/);
  assert.ok(released.aside, "released rows keep existing fallback eligibility");
});
test("an explicit trimmed primary wins even after a confirmed fallback", async () => {
  const page = await renderPage([
    link(locationA, { role: "Backup", status: "CONFIRMED" }),
    link(locationB, { role: "  Primary Location  ", location: savedLocation(locationB, { name: "Chosen primary" }) }),
  ]);
  assert.match(text(page.aside), /^Primary Chosen primary Primary Location /);
  assert.doesNotMatch(text(page.aside), /Saved Warehouse|Backup/);
});
test("released primary keeps precedence; this display repair adds no active-only rule", async () => {
  const page = await renderPage([
    link(locationA, { role: "Backup", status: "CONFIRMED" }),
    link(locationB, { role: "Primary Location", status: "RELEASED", location: savedLocation(locationB, { name: "Released primary" }) }),
  ]);
  assert.match(text(page.aside), /^Primary Released primary Primary Location /);
});
test("confirmed fallback still precedes first row but is labeled Location", async () => {
  const page = await renderPage([
    link(locationA),
    link(locationB, { role: "  Backup  ", status: "CONFIRMED", location: savedLocation(locationB, { name: "Confirmed backup" }) }),
  ]);
  assert.match(text(page.aside), /^Location Confirmed backup Backup /);
  assert.doesNotMatch(text(page.aside), /Primary/);
});
for (const role of [null, "", "   "]) {
  test("absent role does not invent a primary assignment: " + JSON.stringify(role), async () => {
    const page = await renderPage([link(locationA, { role, location: savedLocation(locationA, { city: null, state: null, region: null }) })]);
    assert.equal(text(page.aside), "Location Saved Warehouse");
  });
}
for (const [label, fields, expected] of [
  ["city and state", { city: "Austin", state: "TX", region: "Central Texas" }, "Austin, TX"],
  ["city without state", { city: "Austin", state: null, region: "Central Texas" }, "Austin"],
  ["state without city", { city: null, state: "TX", region: "Central Texas" }, "TX"],
  ["region only", { city: null, state: null, region: "Central Texas" }, "Central Texas"],
] as const) {
  test("header displays saved place: " + label, async () => {
    const page = await renderPage([link(locationA, { location: savedLocation(locationA, fields) })]);
    const labels = elements(page.aside).filter((node) => node.type === "div").map(text);
    assert.ok(labels.includes(expected), "render exact place " + expected + ", got " + JSON.stringify(labels));
    if (fields.city || fields.state) assert.doesNotMatch(text(page.aside), /Central Texas/);
  });
}
test("page mounts its refresh-capable client at the same project", async () => {
  const page = await renderPage([]);
  const child = page.nodes.find((node) => node.type === "test-locations-client");
  assert.ok(child, "the page must connect the optional notification to its router boundary");
  assert.equal(child.props.projectId, projectA);
});
test("live client wrapper refreshes once per notification, never on render", () => {
  let refreshes = 0;
  const child = wrapperChild(() => { refreshes++; });
  assert.equal(refreshes, 0);
  child.props.onUpdate?.(); assert.equal(refreshes, 1);
  child.props.onUpdate?.(); assert.equal(refreshes, 2);
});

async function beginExisting(h: Harness, id = locationA) {
  await h.open("existing"); await h.search("Saved");
  await h.reply(h.pending("GET"), json({ results: [searchRow(id)] }));
  h.click(h.button(/^Add to Project$/));
  return h.pending("POST", api());
}
async function beginCreate(h: Harness, id = locationA) {
  await h.open("new");
  for (const [field, value] of Object.entries({
    name: "New warehouse", city: "Austin", state: "TX", address: "20 Fixture Street",
    role: "Backup", status: "HOLD", "project-notes": "Keep this link draft",
  })) h.change("locations-tab-" + field, value);
  h.click(h.button(/^Create and Link$/));
  await h.reply(h.pending("POST", "/api/production/locations"), json({ id, name: "New warehouse" }, 201));
  return h.pending("POST", api());
}
type EditKind = "project" | "canonical" | "unlink";
function beginEdit(h: Harness, kind: EditKind) {
  h.manage();
  h.change("locations-tab-project-notes-3", "  Unsaved project draft  ");
  h.change("locations-tab-name-2", "  Unsaved canonical draft  ");
  if (kind === "project") {
    h.change("locations-tab-role-2", "Primary Location");
    h.change("locations-tab-status-2", "NEEDS_PERMIT");
    h.click(h.button(/^Save Project Use$/));
  } else if (kind === "canonical") {
    h.change("locations-tab-city-2", "San Antonio");
    h.change("locations-tab-state-2", "TX");
    h.change("locations-tab-daily-rate", "271.23");
    h.click(h.button(/^Save Changes$/));
  } else {
    h.click(h.button(/^Unlink from Project$/));
  }
  return h.pending(kind === "unlink" ? "DELETE" : "PATCH", kind === "canonical" ? canonical() : api() + "/" + locationA);
}
function acceptedEdit(kind: EditKind) {
  if (kind === "unlink") return { success: true };
  if (kind === "canonical") return savedLocation(locationA, {
    name: "Unsaved canonical draft", city: "San Antonio", state: "TX",
    dayRateCents: 27123, dailyRate: 271.23,
  });
  return link(locationA, { role: "Primary Location", status: "NEEDS_PERMIT", notes: "Unsaved project draft" });
}
function assertDraftAndCard(h: Harness) {
  assert.equal(h.cards().length, 1, "refusal keeps the exact existing card");
  assert.equal(h.cards()[0].key, "project-link:" + locationA);
  assert.equal(h.title(), "Saved Warehouse");
  assert.equal(h.control("locations-tab-name-2")?.props.value, "  Unsaved canonical draft  ");
  assert.equal(h.control("locations-tab-project-notes-3")?.props.value, "  Unsaved project draft  ");
  assert.equal(h.toast(), undefined, "unconfirmed response must not declare success");
  assert.ok(h.feedback().trim(), "show actionable recovery instead of silently accepting the response");
  assert.equal(h.notifications(), 0);
  assert.equal(h.calls("GET", api()).length, 1, "do not use an unrelated list read to accept an invalid save");
}

for (const [name, response] of [
  ["initial accepted read", () => json([link()])],
  ["initial refused read", () => json({ error: "Read refused" }, 403)],
  ["initial malformed read", () => new Response("{invalid")],
] as const) {
  test("no refresh notification for " + name, async () => {
    await withLocations(async (h) => { assert.equal(h.notifications(), 0); }, { initialResponse: response });
  });
}
for (const [name, response] of [
  ["successful search", () => json({ results: [searchRow()] })],
  ["refused search", () => json({ error: "Search refused" }, 403)],
  ["malformed search", () => json({ results: {} })],
] as const) {
  test("no refresh notification for " + name, async () => {
    await withLocations(async (h) => {
      await h.open("existing"); await h.search("Saved");
      await h.reply(h.pending("GET"), response());
      assert.equal(h.notifications(), 0);
      assert.equal(h.calls("POST", api()).length, 0);
    });
  });
}
test("accepted existing link updates one exact card and notifies once without a second GET", async () => {
  await withLocations(async (h) => {
    const request = await beginExisting(h);
    await h.reply(request, json(link(), 201));
    assert.equal(h.cards().length, 1); assert.equal(h.title(), "Saved Warehouse");
    assert.equal(h.calls("POST", api()).length, 1);
    assert.equal(h.calls("GET", api()).length, 1);
    assert.equal(h.notifications(), 1);
  });
});
test("accepted new link notifies once, keeps its selected card and does not await slow refresh", async () => {
  await withLocations(async (h) => {
    const request = await beginCreate(h);
    await h.reply(request, json(link(locationA, { role: "Backup", status: "HOLD" }), 201));
    assert.equal(h.cards().length, 1);
    assert.equal(h.control("locations-tab-name"), undefined, "completed add form closes");
    assert.ok(h.control("locations-tab-name-2"), "accepted card stays expanded");
    assert.equal(h.calls("POST", "/api/production/locations").length, 1);
    assert.equal(h.calls("POST", api()).length, 1);
    assert.equal(h.calls("GET", api()).length, 1);
    assert.equal(h.notifications(), 1);
    h.change("locations-tab-name-2", "Another local draft");
    h.rerenderWithCallback(() => new Promise<void>(() => {}));
    assert.equal(h.control("locations-tab-name-2")?.props.value, "Another local draft");
    assert.equal(h.calls("POST", api()).length, 1, "refresh rerender does not replay the mutation");
  }, { onUpdate: () => new Promise<void>(() => {}) });
});
test("known-id 409 recovery notifies only after exact project link confirmation", async () => {
  await withLocations(async (h) => {
    const request = await beginCreate(h);
    await h.reply(request, json({ error: "Already linked" }, 409));
    assert.equal(h.notifications(), 0);
    await h.reply(h.pending("GET", api()), json([link(locationB), link()]));
    assert.equal(h.cards().length, 1); assert.equal(h.title(), "Saved Warehouse");
    assert.equal(h.calls("POST", "/api/production/locations").length, 1);
    assert.equal(h.notifications(), 1);
  });
});
test("refused link and refresh-style rerender retain the known id and draft without notifying", async () => {
  await withLocations(async (h) => {
    const request = await beginCreate(h);
    await h.reply(request, json({ error: "Link refused" }, 403));
    assert.equal(h.notifications(), 0);
    assert.equal(h.control("locations-tab-project-notes")?.props.value, "Keep this link draft");
    h.rerenderWithCallback(() => {});
    assert.match(h.words(), /saved in your directory/);
    assert.equal(h.control("locations-tab-project-notes")?.props.value, "Keep this link draft");
    assert.ok(h.control("locations-tab-name")?.props.disabled);
    h.change("locations-tab-project-notes", "Corrected retry draft");
    h.click(h.button(/^Retry Link$/i));
    const retry = h.pending("POST", api());
    assert.equal(retry.body.locationId, locationA);
    assert.equal(retry.body.notes, "Corrected retry draft");
    assert.equal(h.calls("POST", "/api/production/locations").length, 1);
  });
});
for (const [name, result] of [
  ["malformed link", () => json({})],
  ["wrong-id link", () => json(link(locationB))],
  ["wrong-project link", () => json(link(locationA, { projectId: projectB }))],
  ["invalid link JSON", () => new Response("{invalid")],
] as const) {
  test("unconfirmed " + name + " cannot notify or invent a card", async () => {
    await withLocations(async (h) => {
      const request = await beginExisting(h);
      await h.reply(request, result());
      assert.equal(h.cards().length, 0); assert.equal(h.notifications(), 0);
      assert.equal(h.toast(), undefined); assert.ok(h.feedback().trim());
    });
  });
}
test("409 confirmation of a different id retains recovery and never notifies", async () => {
  await withLocations(async (h) => {
    const request = await beginCreate(h);
    await h.reply(request, json({ error: "Already linked" }, 409));
    await h.reply(h.pending("GET", api()), json([link(locationB)]));
    assert.equal(h.notifications(), 0); assert.equal(h.cards().length, 0);
    assert.ok(h.control("locations-tab-name")); assert.equal(h.toast(), undefined);
  });
});
for (const kind of ["project", "canonical", "unlink"] as const) {
  test("accepted " + kind + " response updates only its exact card and notifies once", async () => {
    await withLocations(async (h) => {
      const request = beginEdit(h, kind);
      if (kind === "project") {
        assert.deepEqual(request.body, { role: "Primary Location", status: "NEEDS_PERMIT", notes: "Unsaved project draft" });
      } else if (kind === "canonical") {
        assert.equal(request.body.name, "Unsaved canonical draft");
        assert.equal(request.body.dailyRate, 271.23);
        assert.equal(request.body.role, undefined); assert.equal(request.body.projectId, undefined);
      }
      await h.reply(request, json(acceptedEdit(kind)));
      assert.equal(h.calls("GET", api()).length, 1, "accepted response updates the card without a second list GET");
      if (kind === "unlink") assert.equal(h.cards().length, 0);
      else {
        assert.equal(h.cards().length, 1); assert.equal(h.cards()[0].key, "project-link:" + locationA);
        assert.equal(h.title(), kind === "canonical" ? "Unsaved canonical draft" : "Saved Warehouse");
        assert.equal(h.control("locations-tab-project-notes-3")?.props.value, "  Unsaved project draft  ");
        assert.equal(h.control("locations-tab-name-2")?.props.value, "  Unsaved canonical draft  ");
        assert.match(h.words(), /fixture-agreement\.pdf/);
        h.click(h.button(/^Close$/, h.cards()[0])); h.manage();
        assert.equal(h.control("locations-tab-role-2")?.props.value, kind === "project" ? "Primary Location" : "Scout option");
        assert.equal(h.control("locations-tab-status-2")?.props.value, kind === "project" ? "NEEDS_PERMIT" : "SCOUTING");
        assert.equal(h.control("locations-tab-daily-rate")?.props.value, kind === "canonical" ? "271.23" : "157.25");
        assert.equal(h.control("locations-tab-notes")?.props.value, "Original canonical notes");
        assert.equal(h.control("locations-tab-project-notes-3")?.props.value, kind === "project" ? "Unsaved project draft" : "Original project notes");
      }
      assert.equal(h.notifications(), 1);
    }, { initial: [link()] });
  });
}
for (const kind of ["project", "canonical"] as const) {
  test("slow " + kind + " header refresh does not erase drafts or replay a save", async () => {
    await withLocations(async (h) => {
      const request = beginEdit(h, kind);
      await h.reply(request, json(acceptedEdit(kind)));
      assert.equal(h.notifications(), 1);
      h.change("locations-tab-name-2", "Keep newer canonical draft");
      h.change("locations-tab-project-notes-3", "Keep newer project draft");
      h.rerenderWithCallback(() => new Promise<void>(() => {}));
      assert.equal(h.control("locations-tab-name-2")?.props.value, "Keep newer canonical draft");
      assert.equal(h.control("locations-tab-project-notes-3")?.props.value, "Keep newer project draft");
      assert.equal(h.calls("PATCH", request.url).length, 1);
      assert.ok(h.button(kind === "project" ? /^Save Project Use$/ : /^Save Changes$/)?.props.disabled === false);
    }, { initial: [link()], onUpdate: () => new Promise<void>(() => {}) });
  });
}
const commonRefusals: Array<[string, () => Response | Error]> = [
  ["HTTP refusal", () => json({ error: "Fixture save refused. Review the draft and retry." }, 403)],
  ["network failure", () => new TypeError("fixture transport failure")],
  ["invalid JSON", () => new Response("{invalid")],
  ["null body", () => json(null)], ["array body", () => json([])], ["empty object", () => json({})],
];
for (const kind of ["project", "canonical", "unlink"] as const) {
  for (const [name, response] of commonRefusals) {
    test(kind + " refuses " + name + " without changing its card, draft or header", async () => {
      await withLocations(async (h) => {
        const request = beginEdit(h, kind), result = response();
        if (result instanceof Error) await h.fail(request);
        else await h.reply(request, result);
        assertDraftAndCard(h);
      }, { initial: [link()] });
    });
  }
}
const badProjectSaves: Array<[string, () => unknown]> = [
  ["wrong link id", () => link(locationA, { id: "another-link" })],
  ["wrong canonical id", () => link(locationA, { location: savedLocation(locationB) })],
  ["wrong project id", () => link(locationA, { projectId: projectB })],
  ["wrong relation locationId", () => link(locationA, { locationId: locationB })],
  ["missing nested location", () => ({ id: "project-link:" + locationA, projectId: projectA })],
  ["missing photos", () => link(locationA, { location: savedLocation(locationA, { photos: null }) })],
  ["missing agreements", () => link(locationA, { location: savedLocation(locationA, { agreements: null }) })],
];
for (const [name, response] of badProjectSaves) {
  test("project save rejects " + name + " as unconfirmed", async () => {
    await withLocations(async (h) => {
      const request = beginEdit(h, "project");
      await h.reply(request, json(response())); assertDraftAndCard(h);
    }, { initial: [link()] });
  });
}
for (const [name, response] of [
  ["wrong id", () => savedLocation(locationB)],
  ["missing name", () => savedLocation(locationA, { name: null })],
  ["missing photos", () => savedLocation(locationA, { photos: null })],
  ["missing agreements", () => savedLocation(locationA, { agreements: null })],
] as const) {
  test("canonical save rejects " + name + " as unconfirmed", async () => {
    await withLocations(async (h) => {
      const request = beginEdit(h, "canonical");
      await h.reply(request, json(response())); assertDraftAndCard(h);
    }, { initial: [link()] });
  });
}
for (const result of [{ success: false }, { success: "true" }]) {
  test("unlink needs actual confirmation: " + JSON.stringify(result), async () => {
    await withLocations(async (h) => {
      const request = beginEdit(h, "unlink");
      await h.reply(request, json(result)); assertDraftAndCard(h);
    }, { initial: [link()] });
  });
}
for (const kind of ["project", "canonical", "unlink"] as const) {
  for (const destination of ["another project", "unmounted"] as const) {
    test("late " + kind + " success cannot notify or disturb " + destination, async () => {
      await withLocations(async (h) => {
        const request = beginEdit(h, kind);
        if (destination === "another project") {
          await h.switchProject(projectB, [link(locationB, { projectId: projectB, location: savedLocation(locationB, { name: "Other project warehouse" }) })]);
          h.manage(locationB); h.change("locations-tab-name-2", "Other project unsaved draft");
        } else h.unmount();
        await h.reply(request, json(acceptedEdit(kind)));
        assert.equal(h.notifications(), 0);
        assert.equal(h.calls("GET", api()).length, 1, "an old response does not trigger an old-project read");
        if (destination === "another project") {
          assert.equal(h.cards().length, 1); assert.equal(h.title(locationB), "Other project warehouse");
          assert.equal(h.control("locations-tab-name-2")?.props.value, "Other project unsaved draft");
          assert.equal(h.toast(), undefined);
        }
      }, { initial: [link()] });
    });
  }
}
for (const mode of ["existing", "new"] as const) {
  test("late " + mode + " link response never notifies another project's header", async () => {
    await withLocations(async (h) => {
      const request = mode === "existing" ? await beginExisting(h) : await beginCreate(h);
      await h.switchProject(projectB, [link(locationB, { projectId: projectB })]);
      await h.reply(request, json(link(), 201));
      assert.equal(h.notifications(), 0); assert.equal(h.cards().length, 1);
      assert.equal(h.cards()[0].props.id, "location-card-" + locationB);
      assert.equal(h.toast(), undefined);
    });
  });
}
for (const [label, suffix] of [[/location photos/i, "/photos"], [/agreement files/i, "/agreements"]] as const) {
  test("existing " + suffix + " refresh remains unrelated to the header callback", async () => {
    await withLocations(async (h) => {
      h.manage(); h.upload(label);
      await h.reply(h.pending("POST", canonical() + suffix), json({ id: "uploaded-fixture" }, 201));
      await h.reply(h.pending("GET", api()), json([link()]));
      assert.equal(h.notifications(), 0); assert.equal(h.cards().length, 1);
    }, { initial: [link()] });
  });
}
test("reusable tab still accepts a link without any optional callback supplied", async () => {
  await withLocations(async (h) => {
    const request = await beginExisting(h);
    await h.reply(request, json(link(), 201));
    assert.equal(h.cards().length, 1); assert.equal(h.title(), "Saved Warehouse");
    assert.equal(h.notifications(), 0);
  }, { omitCallback: true });
});
test("accepted tab notification traverses the real wrapper before refreshed page readback", async () => {
  let refreshes = 0;
  const child = wrapperChild(() => { refreshes++; });
  const before = await renderPage([]);
  assert.match(text(before.header), /No locations attached yet/);
  await withLocations(async (h) => {
    const request = await beginExisting(h);
    await h.reply(request, json(link(), 201));
    assert.equal(refreshes, 1, "the actual child callback reaches the actual wrapper router seam");
    const after = await renderPage([link()]);
    assert.match(text(after.header), /1 active location on this project/);
    assert.match(text(after.aside), /^Location Saved Warehouse Scout option Austin, TX$/);
    assert.equal(h.cards().length, 1);
  }, { onUpdate: child.props.onUpdate });
});
