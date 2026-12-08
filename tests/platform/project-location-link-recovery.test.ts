import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { isValidElement, type DependencyList, type EffectCallback, type ReactElement, type ReactNode, type SetStateAction } from "react";
import ts from "typescript";
import { withTenant } from "../../lib/tenant-context";
import type { ResolvedRouteContext } from "../../lib/route-tenant";

// Independent, pre-implementation gate for the frozen Locations packet.
// Component cases run the live TSX with deferred HTTP responses. The native
// case feeds the actual search response through the same component and uses
// the actual link route, tenant wrapper, auth helpers, Prisma and budget sync.
// Only session/context identity is injected into server code. No browser,
// provider, customer database, business-logic mock or absent helper is needed.
const ROOT = path.resolve(import.meta.dirname, "../..");
const componentFile = "app/app/production/projects/[id]/tabs/LocationsTab.tsx";
const searchFile = "app/api/production/projects/[id]/locations/search/route.ts";
const linkFile = "app/api/production/projects/[id]/locations/route.ts";
const runtimeRequire = createRequire(import.meta.url);
const projectA = "location-recovery-project-a";
const projectB = "location-recovery-project-b";
const api = (id: string) => `/api/production/projects/${id}/locations`;
const authoredRefusal = "The project link was refused. Review this project and try again.";
type Props = {
  children?: ReactNode; id?: string; value?: string | number; type?: string;
  disabled?: boolean; readOnly?: boolean; placeholder?: string; message?: string;
  onClick?: () => unknown; onChange?: (event: { target: { value: string } }) => unknown;
};
type Element = ReactElement<Props>;
type RequestRecord = {
  url: string; method: string; body: Record<string, unknown>;
  credentials?: RequestCredentials; contentType: string | null;
  signal?: AbortSignal | null; settled: boolean;
  resolve(response: Response): void; reject(error: Error): void;
};
type Dispatch = (request: RequestRecord) => Promise<Response>;
type EffectSlot = { deps?: DependencyList; cleanup?: () => void };
const json = (body: unknown, status = 200) => Response.json(body, { status });
const sameDeps = (a?: DependencyList, b?: DependencyList) =>
  !!a && !!b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));

function elements(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  // An add-sheet row carries its button in the `action` prop, not children.
  return isValidElement<Props>(node)
    ? [node, ...elements(node.props.children), ...elements((node.props as { action?: ReactNode }).action)]
    : [];
}
function words(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(words).join(" ");
  return isValidElement<Props>(node) ? words(node.props.children) : "";
}
const text = (node: ReactNode) => words(node).replace(/\s+/g, " ").trim();

function searchRow(id = "saved-location-a", name = "Saved Warehouse", extra: Record<string, unknown> = {}) {
  return {
    id: `location:${id}`, source: "location", locationId: id, listingId: null,
    name, city: "Austin", state: "TX", region: "Central Texas", category: null,
    descriptor: null, tags: [], readiness: "Status: Active", status: "ACTIVE",
    thumbnailUrl: null, projectCount: null, alreadyLinked: false, ...extra,
  };
}
function acceptedLink(id = "created-location-a", extra: Record<string, unknown> = {}) {
  return {
    id: `project-link:${id}`, projectId: projectA, locationId: id,
    role: "Primary Location", status: "HOLD", notes: "Use the freight gate",
    location: {
      id, name: "Recovery Warehouse", address: "42 Test Street", city: "Austin", state: "TX",
      zip: null, gps: null, description: null, contactName: null, contactPhone: null,
      contactEmail: null, dayRateCents: 123456, dailyRate: 1234.56, status: "ACTIVE",
      amenities: null, notes: null, photos: [], agreements: [],
    }, ...extra,
  };
}

/** One hook frame for the actual parent. Unrelated upload/visit/person controls
 * are inert host boundaries; all Locations handlers, state, JSX, effects and
 * imported pure validators are real. Assertions never read hook slots. */
function mountLocations(options: { projectId?: string; initial?: unknown[]; dispatch?: Dispatch } = {}) {
  const slots: unknown[] = [];
  const effectSlots = new Map<number, EffectSlot>();
  const effects: Array<() => void> = [];
  const timers = new Map<number, () => unknown>();
  const requests: RequestRecord[] = [];
  const automatic = new Set<Promise<unknown>>();
  const initialReads = new Set<string>();
  let nextTimer = 0, index = 0, dirty = false, mounted = true;
  let currentProject = options.projectId ?? projectA;
  let tree: ReactNode;
  const windowSeam = {
    location: { href: `http://localhost/app/production/projects/${currentProject}/locations` },
    setTimeout: (callback: () => unknown) => { const id = ++nextTimer; timers.set(id, callback); return id; },
    clearTimeout: (id: number) => { timers.delete(id); },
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
  function useRef<T>(initial: T): { current: T } {
    const key = index++;
    if (!(key in slots)) slots[key] = { current: initial };
    return slots[key] as { current: T };
  }
  function useMemo<T>(factory: () => T, deps: DependencyList): T {
    const key = index++;
    const prior = slots[key] as { value: T; deps: DependencyList } | undefined;
    if (!prior || !sameDeps(prior.deps, deps)) slots[key] = { value: factory(), deps };
    return (slots[key] as { value: T }).value;
  }
  function useCallback<T>(callback: T, deps: DependencyList): T {
    const key = index++;
    const prior = slots[key] as { value: T; deps: DependencyList } | undefined;
    if (!prior || !sameDeps(prior.deps, deps)) slots[key] = { value: callback, deps };
    return (slots[key] as { value: T }).value;
  }
  function useEffect(callback: EffectCallback, deps?: DependencyList) {
    const key = index++;
    const prior = effectSlots.get(key);
    if (prior && sameDeps(prior.deps, deps)) return;
    effects.push(() => {
      prior?.cleanup?.();
      const cleanup = callback();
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
      credentials: init?.credentials, contentType: new Headers(init?.headers).get("content-type"),
      signal: init?.signal, settled: false,
      resolve(response) { request.settled = true; resolve(response); },
      reject(error) { request.settled = true; reject(error); },
    };
    requests.push(request);
    if (options.dispatch) {
      const work = options.dispatch(request).then(request.resolve, request.reject);
      automatic.add(work);
      void work.finally(() => automatic.delete(work));
    } else if (request.method === "GET" && !request.url.includes("/search?") && !initialReads.has(request.url)) {
      initialReads.add(request.url);
      request.resolve(json(options.initial ?? []));
    }
  });
  const file = path.join(ROOT, componentFile);
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const exports: { default?: (props: { projectId: string }) => ReactNode } = {};
  const scopedRequire = (id: string): unknown => {
    if (id === "react") return { ...runtimeRequire("react"), useState, useRef, useMemo, useCallback, useEffect };
    if (id.endsWith("/AddSheetParts")) return { SourceRow: "test-row", sheetActionClasses: "", sheetPrimaryClasses: "" };
    // An open job: these tests drive the editing surface a closed job hides.
    if (id.endsWith("/ProjectClosedContext")) return { useProjectClosed: () => false };
    if (id.startsWith("@/components/")) return { __esModule: true, default: id.endsWith("/Toast") ? "test-toast" : "test-boundary" };
    return runtimeRequire(id.startsWith("@/") ? path.join(ROOT, id.slice(2)) : id);
  };
  new Function("require", "exports", "fetch", "window", "document", "requestAnimationFrame", outputText)(
    scopedRequire, exports, fetchSeam, windowSeam,
    { getElementById: () => ({ scrollIntoView() {}, focus() {} }) },
    (callback: () => unknown) => windowSeam.setTimeout(callback),
  );
  assert.ok(exports.default, "execute the live LocationsTab export");
  const component = exports.default;
  function render() {
    if (!mounted) return;
    let passes = 0;
    do {
      dirty = false; index = 0;
      tree = component({ projectId: currentProject });
      for (const effect of effects.splice(0)) effect();
      assert.ok(++passes < 16, "live LocationsTab render must settle");
    } while (dirty);
  }
  async function flush() {
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.doesNotThrow(render, "untrusted HTTP data must not crash the live picker");
  }
  async function drain() {
    for (let pass = 0; pass < 8; pass++) {
      await Promise.all([...automatic]);
      await flush();
      if (automatic.size === 0) return;
    }
    assert.fail("native component requests must settle");
  }
  function control(id: string) { return elements(tree).find((node) => node.props.id === id); }
  function button(label: RegExp) { return elements(tree).find((node) => node.type === "button" && label.test(text(node))); }
  function click(node: Element | undefined) {
    assert.ok(node, "expected a rendered action");
    if (!node.props.disabled) node.props.onClick?.();
  }
  function change(id: string, value: string) {
    const node = control(id); assert.ok(node, `expected rendered field ${id}`);
    if (!node.props.disabled && !node.props.readOnly) node.props.onChange?.({ target: { value } });
    render();
  }
  render();
  return {
    requests, flush, drain, render, control, button, click, change,
    text: () => text(tree),
    feedback: () => elements(tree).filter((node) => node.type === "p").map(text).join(" "),
    cards: () => elements(tree).filter((node) => node.props.id?.startsWith("location-card-")),
    toast: () => elements(tree).find((node) => node.type === "test-toast")?.props.message,
    calls: (method: string, url: string) => requests.filter((r) => r.method === method && r.url === url),
    pending: (method: string, url?: string) => {
      const request = requests.find((r) => !r.settled && r.method === method && (url === undefined || r.url === url));
      assert.ok(request, `expected pending ${method} ${url ?? "request"}`); return request;
    },
    async reply(request: RequestRecord, response: Response) { request.resolve(response); await flush(); },
    async fail(request: RequestRecord, error = new TypeError("fetch internal secret failure")) { request.reject(error); await flush(); },
    async open(mode: "new" | "existing") {
      await drain(); click(button(mode === "new" ? /^Create New$/ : /^Link Existing$/)); render();
    },
    async search(query: string) {
      change("locations-tab-search-locations", query);
      for (const [id, callback] of [...timers]) { timers.delete(id); callback(); }
      await flush();
    },
    async flushTimers() {
      for (const [id, callback] of [...timers]) { timers.delete(id); callback(); }
      await flush();
    },
    async switchProject(id: string) {
      currentProject = id; windowSeam.location.href = `http://localhost/app/production/projects/${id}/locations`;
      render(); await drain();
    },
    unmount() {
      mounted = false;
      for (const effect of effectSlots.values()) effect.cleanup?.();
      effectSlots.clear(); timers.clear();
    },
  };
}
type Harness = ReturnType<typeof mountLocations>;
const newFields = { name: "  Recovery Warehouse  ", city: "Austin", state: "TX", address: "42 Test Street", role: "Primary Location", status: "HOLD", "project-notes": "  Use the freight gate  " };
async function newDraft(h: Harness) {
  await h.open("new");
  for (const [field, value] of Object.entries(newFields)) h.change(`locations-tab-${field}`, value);
}
function createAction(h: Harness) {
  return h.button(/^(Create and Link|Retry.*link.*|Link.*project|Finish.*link.*|Try.*link.*)$/i);
}
async function createAccepted(h: Harness) {
  h.click(createAction(h)); h.render();
  await h.reply(h.pending("POST", "/api/production/locations"), json({ id: "created-location-a", name: "Recovery Warehouse" }, 201));
  return h.pending("POST", api(projectA));
}
function assertRecovery(h: Harness) {
  assert.ok(h.control("locations-tab-name"), "a refused link must retain the form");
  assert.match(h.text(), /(?:saved|created).*directory|directory.*(?:saved|created)/i, "say the canonical record was saved");
  assert.match(h.text(), /(?:not|could not|couldn't|unconfirmed|not yet).*link|link.*(?:not|refused|failed|unconfirmed)/i, "say its project link is not confirmed");
  assert.equal(h.toast(), undefined, "a refused link is not success");
  assert.ok(createAction(h), "offer a retry of the unfinished link");
}
function assertCompleted(h: Harness, id = "created-location-a") {
  assert.equal(h.cards().filter((card) => card.props.id === `location-card-${id}`).length, 1, "insert the accepted location exactly once");
  assert.equal(h.control("locations-tab-name"), undefined, "close only the completed add form");
  assert.equal(h.toast(), "Location added to project");
  const card = h.cards().find((node) => node.props.id === `location-card-${id}`);
  assert.match(text(card), /Project Use/, "expand the accepted card");
}

test("Locations live component: search truth and confirmed-id recovery", async (t) => {
  async function scenario(name: string, run: (h: Harness) => Promise<void>, initial?: unknown[]) {
    await t.test(name, async () => { const h = mountLocations({ initial }); try { await run(h); } finally { h.unmount(); } });
  }
  await scenario("picker copy names only supported name, city and region search", async (h) => {
    await h.open("existing");
    const copy = h.text() + " " + h.control("locations-tab-search-locations")?.props.placeholder;
    assert.match(copy, /name/i); assert.match(copy, /city/i); assert.match(copy, /region/i);
    assert.doesNotMatch(copy, /type, tags|tags, or look|availability|available now/i);
  });
  await scenario("valid empty search offers correction, not an error", async (h) => {
    await h.open("existing"); await h.search("No saved match");
    await h.reply(h.pending("GET"), json({ results: [] }));
    assert.match(h.text(), /No matching locations found/);
    assert.ok(h.button(/^Clear Search$/)); assert.ok(h.button(/^Create New Location$/));
    assert.doesNotMatch(h.text(), /Unable to search|could not.*search/i);
  });
  const searchFailures: Array<[string, () => Response | Error]> = [
    ["HTTP refusal", () => json({ error: "Search is temporarily refused. Try again." }, 503)],
    ["network refusal", () => new TypeError("fetch internal secret failure")],
    ["JSON failure", () => new Response("{not-json")],
    ["bare array", () => json([])], ["null body", () => json(null)],
    ["missing results", () => json({})], ["non-array results", () => json({ results: {} })],
    ["missing canonical id", () => json({ results: [searchRow("", "Bad record")] })],
    ["invalid tags", () => json({ results: [searchRow("bad-tags", "Bad tags", { tags: [null] })] })],
  ];
  for (const [name, makeResponse] of searchFailures) await scenario(`${name} is not a successful no-match`, async (h) => {
    await h.open("existing"); await h.search("Warehouse");
    const response = makeResponse();
    if (response instanceof Error) await h.fail(h.pending("GET"), response);
    else await h.reply(h.pending("GET"), response);
    assert.doesNotMatch(h.text(), /No matching locations found/, "failed or malformed search must not claim no matches");
    assert.match(h.text(), /search.*(?:refused|failed|unable|could not|try again)|(?:unable|could not).*search/i);
    assert.equal(h.button(/^Add to Project$/), undefined, "malformed records are not selectable");
    assert.doesNotMatch(h.text(), /fetch internal secret|SyntaxError|Unexpected token/);
  });
  await scenario("new query wins over an older response even if transport ignores abort", async (h) => {
    await h.open("existing"); await h.search("Old query"); const old = h.pending("GET");
    await h.search("Current query"); const current = h.pending("GET", api(projectA) + "/search?q=Current%20query");
    await h.reply(current, json({ results: [searchRow("current", "Current Warehouse")] }));
    assert.match(h.text(), /Current Warehouse/);
    await h.reply(old, json({ results: [searchRow("old", "Old Warehouse")] }));
    assert.match(h.text(), /Current Warehouse/); assert.doesNotMatch(h.text(), /Old Warehouse/);
    assert.equal(old.signal?.aborted, true);
  });
  await scenario("new project wins over a late same-query search response", async (h) => {
    await h.open("existing"); await h.search("Warehouse"); const old = h.pending("GET");
    await h.switchProject(projectB);
    if (!h.control("locations-tab-search-locations")) await h.open("existing");
    await h.search("Warehouse");
    const current = h.pending("GET", api(projectB) + "/search?q=Warehouse");
    await h.reply(current, json({ results: [searchRow("b-location", "Project B Warehouse")] }));
    await h.reply(old, json({ results: [searchRow("a-location", "Project A Warehouse")] }));
    assert.match(h.text(), /Project B Warehouse/); assert.doesNotMatch(h.text(), /Project A Warehouse/);
  });
  await scenario("clearing a query ignores its late failure", async (h) => {
    await h.open("existing"); await h.search("Warehouse"); const old = h.pending("GET");
    h.change("locations-tab-search-locations", "");
    await h.fail(old);
    assert.doesNotMatch(h.text(), /No matching locations|Unable to search|could not.*search/i);
  });
  for (const source of ["location", "listing"]) await scenario(`${source} selection keeps its exact existing payload branch`, async (h) => {
    await h.open("existing"); await h.search("Saved Warehouse");
    await h.reply(h.pending("GET"), json({ results: [searchRow("exact-id", "Saved Warehouse", { source, listingId: source === "listing" ? "exact-listing" : null })] }));
    h.change("locations-tab-project-role", "Backup"); h.change("locations-tab-project-status", "NEEDS_PERMIT");
    h.change("locations-tab-project-notes-2", "  Preserve permit note  ");
    h.click(h.button(/^Add to Project$/)); h.render();
    const request = h.pending("POST");
    assert.equal(request.url, api(projectA)); assert.equal(request.credentials, "include");
    assert.equal(request.contentType, "application/json");
    assert.deepEqual(request.body, { ...(source === "listing" ? { locationListingId: "exact-listing" } : { locationId: "exact-id" }), role: "Backup", status: "NEEDS_PERMIT", notes: "Preserve permit note" });
    await h.reply(request, json(acceptedLink("exact-id"), 201));
    assert.equal(h.cards().length, 1); assert.equal(h.cards()[0].props.id, "location-card-exact-id");
    assert.match(h.text(), /Already added/); assert.equal(h.button(/^Add to Project$/), undefined);
    assert.equal(h.calls("GET", api(projectA)).length, 1, "accepted link response is sufficient");
  });
  await scenario("already linked search results offer no add action", async (h) => {
    await h.open("existing"); await h.search("Saved Warehouse");
    await h.reply(h.pending("GET"), json({ results: [searchRow("saved-location-a", "Saved Warehouse", { alreadyLinked: true })] }));
    assert.match(h.text(), /Already added/); assert.equal(h.button(/^Add to Project$/), undefined);
    assert.equal(h.requests.filter((r) => r.method === "POST").length, 0);
  });
  await scenario("pending repeated Create and Link events submit one sequence", async (h) => {
    await newDraft(h); const action = createAction(h); h.click(action); h.click(action); h.render();
    assert.equal(h.calls("POST", "/api/production/locations").length, 1);
    assert.equal(h.calls("POST", api(projectA)).length, 0);
    assert.ok(h.button(/^Cancel$/)?.props.disabled, "pending creation cannot be cancelled as if nothing happened");
    await h.reply(h.pending("POST"), json({ id: "created-location-a", name: "Recovery Warehouse" }, 201));
    assert.equal(h.calls("POST", api(projectA)).length, 1);
    assert.ok(h.button(/^Cancel$/)?.props.disabled, "pending linking cannot be cancelled either");
  });
  for (const refusal of ["HTTP", "network"]) await scenario(`${refusal} link refusal retains the saved id and retry sends no second creation`, async (h) => {
    await newDraft(h); const link = await createAccepted(h);
    if (refusal === "HTTP") await h.reply(link, json({ error: authoredRefusal }, 500)); else await h.fail(link);
    assertRecovery(h);
    if (refusal === "HTTP") assert.match(h.text(), /The project link was refused/);
    assert.doesNotMatch(h.text(), /fetch internal secret/);
    for (const field of ["name", "city", "state", "address"]) {
      const input = h.control(`locations-tab-${field}`); assert.ok(input?.props.disabled || input?.props.readOnly, `${field} must not suggest editing an already saved canonical record`);
    }
    for (const field of ["role", "status", "project-notes"]) assert.equal(Boolean(h.control(`locations-tab-${field}`)?.props.disabled), false, `${field} remains editable for linking`);
    h.change("locations-tab-role", "Backup"); h.change("locations-tab-status", "BLOCKED"); h.change("locations-tab-project-notes", "  Retry project note  ");
    h.click(createAction(h)); h.render();
    assert.equal(h.calls("POST", "/api/production/locations").length, 1, "never create twice after receiving the canonical id");
    const retry = h.pending("POST", api(projectA));
    assert.deepEqual(retry.body, { locationId: "created-location-a", role: "Backup", status: "BLOCKED", notes: "Retry project note" });
    await h.reply(retry, json(acceptedLink("created-location-a", { role: "Backup", status: "BLOCKED", notes: "Retry project note" }), 201));
    assertCompleted(h);
    assert.equal(h.calls("GET", api(projectA)).length, 1, "confirmed response must not depend on another GET");
    assert.equal(h.control("locations-tab-status-2")?.props.value, "BLOCKED", "expanded project editor uses the accepted status");
    assert.equal(h.control("locations-tab-project-notes-3")?.props.value, "Retry project note");
  });
  await scenario("accepted creation and link insert/expand the card without a follow-up GET", async (h) => {
    await newDraft(h); const request = await createAccepted(h);
    await h.reply(request, json(acceptedLink(), 201));
    assertCompleted(h); assert.equal(h.calls("GET", api(projectA)).length, 1);
    assert.equal(h.control("locations-tab-name-2")?.props.value, "Recovery Warehouse");
    assert.equal(h.control("locations-tab-status-2")?.props.value, "HOLD");
    await h.open("new");
    assert.equal(h.control("locations-tab-name")?.props.value, "");
    assert.equal(Boolean(h.control("locations-tab-name")?.props.disabled), false);
  });
  await scenario("closing and reopening a known-id recovery does not lose that id", async (h) => {
    await newDraft(h); await h.reply(await createAccepted(h), json({ error: authoredRefusal }, 500));
    h.click(h.button(/^Cancel$|^Close$/)); h.render();
    assert.equal(h.control("locations-tab-name"), undefined);
    await h.open("new"); assertRecovery(h);
    h.click(createAction(h)); h.render();
    assert.equal(h.calls("POST", "/api/production/locations").length, 1);
    assert.equal(h.pending("POST", api(projectA)).body.locationId, "created-location-a");
  });
  await scenario("pre-creation refusal retains editable draft and does not claim a directory save", async (h) => {
    await newDraft(h); h.click(createAction(h)); h.render();
    await h.reply(h.pending("POST"), json({ error: "Name needs correction." }, 400));
    assert.equal(h.control("locations-tab-name")?.props.value, newFields.name);
    assert.equal(Boolean(h.control("locations-tab-name")?.props.disabled), false);
    assert.match(h.text(), /Name needs correction/);
    assert.doesNotMatch(h.text(), /(?:saved|created).*directory|directory.*(?:saved|created)/i);
    assert.equal(h.calls("POST", api(projectA)).length, 0);
    h.change("locations-tab-name", "Corrected Warehouse"); h.click(createAction(h)); h.render();
    assert.equal(h.pending("POST", "/api/production/locations").body.name, "Corrected Warehouse");
  });
  for (const [name, response] of [
    ["missing id", () => json({ name: "Recovery Warehouse" }, 201)],
    ["empty id", () => json({ id: "", name: "Recovery Warehouse" }, 201)],
    ["invalid JSON", () => new Response("{not-json", { status: 201 })],
  ] as const) await scenario(`creation ${name} is not a known-id retry`, async (h) => {
    await newDraft(h); h.click(createAction(h)); h.render();
    await h.reply(h.pending("POST"), response());
    assert.equal(h.calls("POST", api(projectA)).length, 0, "do not link an unknown canonical id");
    assert.ok(h.control("locations-tab-name")); assert.equal(h.toast(), undefined);
    assert.match(h.feedback(), /confirm|check.*directory|may have/i, "a lost creation receipt leaves explicit uncertainty");
  });
  for (const result of ["exact match", "wrong location", "HTTP failure", "network failure", "malformed list"]) await scenario(`link 409 confirmation: ${result}`, async (h) => {
    await newDraft(h); const initialLink = await createAccepted(h);
    await h.reply(initialLink, json({ error: authoredRefusal }, 500));
    h.click(createAction(h)); h.render();
    assert.equal(h.calls("POST", "/api/production/locations").length, 1);
    await h.reply(h.pending("POST", api(projectA)), json({ error: "Location is already linked to this project" }, 409));
    const confirm = h.pending("GET", api(projectA));
    if (result === "network failure") await h.fail(confirm);
    else await h.reply(confirm, result === "exact match" ? json([acceptedLink()])
      : result === "wrong location" ? json([acceptedLink("different-location")])
        : result === "HTTP failure" ? json({ error: "Confirmation is temporarily unavailable." }, 503) : json({ results: [acceptedLink()] }));
    if (result === "exact match") assertCompleted(h); else {
      assertRecovery(h); assert.equal(h.cards().length, 0, "wrong or unconfirmed location cannot complete this form");
      h.click(createAction(h)); h.render();
      assert.equal(h.calls("POST", "/api/production/locations").length, 1);
      assert.equal(h.pending("POST", api(projectA)).body.locationId, "created-location-a");
    }
  });
  await scenario("a known id from A cannot be reused as a link to B", async (h) => {
    await newDraft(h); await h.reply(await createAccepted(h), json({ error: authoredRefusal }, 500));
    await h.switchProject(projectB);
    if (!h.control("locations-tab-name")) await h.open("new");
    h.change("locations-tab-name", "New Project B Warehouse"); h.click(createAction(h)); h.render();
    assert.equal(h.calls("POST", api(projectB)).some((r) => r.body.locationId === "created-location-a"), false);
    assert.ok(h.pending("POST", "/api/production/locations"), "project B must start its own explicit creation");
  });
  await scenario("late A link success cannot add its card or close a B draft", async (h) => {
    await newDraft(h); const oldLink = await createAccepted(h);
    await h.switchProject(projectB);
    if (!h.control("locations-tab-name")) await h.open("new");
    h.change("locations-tab-name", "Keep Project B Draft");
    await h.reply(oldLink, json(acceptedLink(), 201));
    // If old code starts a refresh, let that response expose its stale write.
    const staleRead = h.requests.find((r) => !r.settled && r.method === "GET" && r.url === api(projectA));
    if (staleRead) await h.reply(staleRead, json([acceptedLink()]));
    assert.equal(h.control("locations-tab-name")?.props.value, "Keep Project B Draft");
    assert.equal(h.cards().length, 0); assert.equal(h.toast(), undefined);
  });
});

// Additive LL4 gate: a failed read needs a visible retry that does not require
// editing the current query. Existing acceptance assertions remain frozen.
for (const [reason, failure] of [
  ["HTTP", () => json({ error: "Search is temporarily refused. Try again." }, 503)],
  ["network", () => new TypeError("fetch internal secret failure")],
  ["malformed response", () => json({ results: "not an array" })],
] as const) test(`Retry Search recovers unchanged query after ${reason} failure without writes`, async () => {
  const h = mountLocations();
  const query = "  Retry Warehouse  ";
  const url = api(projectA) + "/search?q=Retry%20Warehouse";
  try {
    await h.open("existing"); await h.search(query);
    const response = failure();
    if (response instanceof Error) await h.fail(h.pending("GET", url), response);
    else await h.reply(h.pending("GET", url), response);
    assert.doesNotMatch(h.text(), /No matching locations found/);
    const retry = h.button(/^Retry Search$/i);
    assert.ok(retry, "a failed search must offer a visible Retry Search action");
    assert.equal(Boolean(retry.props.disabled), false);
    h.click(retry); h.render();
    assert.equal(h.control("locations-tab-search-locations")?.props.value, query, "retry must preserve the exact input");
    assert.match(h.text(), /Searching/i, "show that the repeated read is pending");
    const pendingRetry = h.button(/^Retry Search$/i);
    if (pendingRetry) {
      assert.equal(pendingRetry.props.disabled, true, "ordinary repeated clicks cannot enqueue more reads while pending");
      h.click(pendingRetry); h.click(pendingRetry); h.render();
    }
    await h.flushTimers();
    assert.equal(h.calls("GET", url).length, 2, "one original read plus one unchanged-query retry");
    const request = h.pending("GET", url);
    assert.equal(request.credentials, "include");
    await h.reply(request, json({ results: [searchRow("retry-location", "Retry Warehouse Found")] }));
    assert.ok(h.button(/^Add to Project$/)); assert.match(h.text(), /Retry Warehouse Found/);
    assert.doesNotMatch(h.feedback(), /Unable to search|temporarily refused|Searching\.\.\.|No matching locations found/);
    assert.equal(h.requests.filter((item) => item.method !== "GET").length, 0, "read recovery cannot create or link a record");
  } finally { h.unmount(); }
});

// Additive LL4 accepted-card gate: complete only the matching known-id recovery,
// and preserve accepted cards when this project's original read arrives late.
for (const sameRecord of [true, false]) test(sameRecord
  ? "known-id recovery retires when that exact record is accepted through Link Existing"
  : "linking a different existing record preserves the other unfinished creation", async () => {
  const h = mountLocations();
  try {
    await newDraft(h);
    await h.reply(await createAccepted(h), json({ error: authoredRefusal }, 500));
    h.click(h.button(/^Link Existing$/)); h.render();
    await h.search("Warehouse");
    const id = sameRecord ? "created-location-a" : "other-existing-location";
    await h.reply(h.pending("GET"), json({ results: [searchRow(id, sameRecord ? "Recovery Warehouse" : "Other Warehouse")] }));
    h.click(h.button(/^Add to Project$/)); h.render();
    await h.reply(h.pending("POST", api(projectA)), json(acceptedLink(id, { role: "Scout option", status: "SCOUTING", notes: null }), 201));
    assert.equal(h.toast(), "Location added to project");
    assert.equal(h.cards().length, 1);
    assert.equal(h.cards()[0].props.id, `location-card-${id}`);
    assert.equal(h.calls("POST", "/api/production/locations").length, 1);
    if (sameRecord) {
      assert.doesNotMatch(h.feedback(), /Its project link is not confirmed|its project link is not confirmed/i,
        "an accepted exact-id link must not keep claiming it is unconfirmed");
      assert.equal(h.button(/^Resume Link$/), undefined);
      await h.open("new");
      assert.equal(h.control("locations-tab-name")?.props.value, "", "reset the completed creation draft, not a different unfinished form");
      assert.equal(Boolean(h.control("locations-tab-name")?.props.disabled), false);
    } else {
      assert.match(h.feedback(), /Recovery Warehouse is saved in your directory\. Its project link is not confirmed/);
      h.click(h.button(/^Resume Link$/)); h.render();
      assert.equal(h.control("locations-tab-name")?.props.value, newFields.name);
      h.click(createAction(h)); h.render();
      assert.equal(h.pending("POST", api(projectA)).body.locationId, "created-location-a");
      assert.equal(h.calls("POST", "/api/production/locations").length, 1);
    }
  } finally { h.unmount(); }
});

function mountDeferredLocations() {
  const deferred: Array<{ request: RequestRecord; resolve(response: Response): void }> = [];
  const h = mountLocations({ dispatch: (request) => new Promise<Response>((resolve) => deferred.push({ request, resolve })) });
  return {
    h,
    async respond(method: string, url: string, response: Response) {
      const item = deferred.find((entry) => !entry.request.settled && entry.request.method === method && entry.request.url === url);
      assert.ok(item, `pending ${method} ${url}`); item.resolve(response); await h.flush();
    },
  };
}

for (const includesPreexisting of [false, true]) test(includesPreexisting
  ? "a delayed initial list retains its different preexisting row and the accepted new row"
  : "a stale empty initial list cannot erase a subsequently accepted link", async () => {
  const { h, respond } = mountDeferredLocations();
  try {
    // Create New is an actual available control while the initial GET waits.
    h.click(h.button(/^Create New$/)); h.render();
    for (const [field, value] of Object.entries(newFields)) h.change(`locations-tab-${field}`, value);
    h.click(createAction(h)); h.render();
    await respond("POST", "/api/production/locations", json({ id: "created-location-a", name: "Recovery Warehouse" }, 201));
    await respond("POST", api(projectA), json(acceptedLink(), 201));
    assert.equal(h.toast(), "Location added to project");
    const preexisting = acceptedLink("preexisting-location", {
      role: "Backup", status: "NEEDS_PERMIT", notes: "Preexisting permit note",
      location: { ...acceptedLink().location, id: "preexisting-location", name: "Preexisting Warehouse" },
    });
    await respond("GET", api(projectA), json(includesPreexisting ? [preexisting] : []));
    const ids = h.cards().map((card) => card.props.id).sort();
    assert.deepEqual(ids, (includesPreexisting
      ? ["location-card-created-location-a", "location-card-preexisting-location"]
      : ["location-card-created-location-a"]).sort(), "merge the original read with accepted cards, without dropping either identity");
    assert.equal(h.control("locations-tab-name-2")?.props.value, "Recovery Warehouse");
    assert.equal(h.control("locations-tab-status-2")?.props.value, "HOLD");
    if (includesPreexisting) {
      const card = h.cards().find((node) => node.props.id === "location-card-preexisting-location");
      assert.match(text(card), /Preexisting Warehouse/); assert.match(text(card), /Needs Permit/); assert.match(text(card), /Backup/);
    }
    assert.equal(h.calls("GET", api(projectA)).length, 1, "no follow-up GET is needed to display the accepted card");
    assert.equal(h.calls("POST", "/api/production/locations").length, 1);
    assert.equal(h.calls("POST", api(projectA)).length, 1);
  } finally { h.unmount(); }
});

test("an old project's delayed initial list cannot enter the new project", async () => {
  const { h, respond } = mountDeferredLocations();
  try {
    const changing = h.switchProject(projectB);
    await h.flush();
    const current = acceptedLink("project-b-location", {
      projectId: projectB,
      location: { ...acceptedLink().location, id: "project-b-location", name: "Project B Warehouse" },
    });
    await respond("GET", api(projectB), json([current]));
    assert.deepEqual(h.cards().map((card) => card.props.id), ["location-card-project-b-location"]);
    const old = acceptedLink("project-a-location", {
      location: { ...acceptedLink().location, id: "project-a-location", name: "Project A Warehouse" },
    });
    await respond("GET", api(projectA), json([old]));
    await changing;
    assert.deepEqual(h.cards().map((card) => card.props.id), ["location-card-project-b-location"]);
    assert.match(h.text(), /Project B Warehouse/); assert.doesNotMatch(h.text(), /Project A Warehouse/);
    assert.equal(h.requests.filter((request) => request.method !== "GET").length, 0);
  } finally { h.unmount(); }
});

async function startCheckerDatabase() {
  assert.equal(process.env.TEST_DATABASE_URL, undefined, "never use an inherited/shared test database");
  const adminUrl = process.env.TEST_CONCURRENCY_DATABASE_URL;
  assert.ok(adminUrl, "TEST_CONCURRENCY_DATABASE_URL must name the owned local Postgres service; do not skip");
  const parsed = new URL(adminUrl);
  assert.ok(["postgres:", "postgresql:"].includes(parsed.protocol));
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname), "refuse a non-loopback database service");
  const databaseName = "pe_location_gate_" + randomBytes(12).toString("hex");
  assert.match(databaseName, /^pe_location_gate_[a-f0-9]{24}$/);
  const { Client } = await import("pg");
  const admin = new Client({ connectionString: adminUrl }); await admin.connect();
  let created = false;
  let migration: InstanceType<typeof Client> | undefined;
  try {
    await admin.query('CREATE DATABASE "' + databaseName + '"'); created = true;
    const url = new URL(adminUrl); url.pathname = "/" + databaseName; url.searchParams.set("connection_limit", "4");
    migration = new Client({ connectionString: url.toString() }); await migration.connect();
    for (const directory of readdirSync(path.join(ROOT, "prisma/migrations"), { withFileTypes: true }).filter((entry) => entry.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
      await migration.query(readFileSync(path.join(ROOT, "prisma/migrations", directory.name, "migration.sql"), "utf8"));
    }
    await migration.end(); migration = undefined;
    return { url: url.toString(), databaseName, async stop() {
      try { await admin.query('DROP DATABASE "' + databaseName + '"'); } finally { await admin.end(); }
    } };
  } catch (error) {
    await migration?.end();
    try { if (created) await admin.query('DROP DATABASE "' + databaseName + '"'); } finally { await admin.end(); }
    throw error;
  }
}

test("Locations native search output becomes an exact persisted project link", async (t) => {
  const db = await startCheckerDatabase();
  let disconnect = async () => {};
  try {
    assert.equal(new URL(db.url).pathname, "/" + db.databaseName);
    process.env.POSTGRES_PRISMA_URL = db.url; process.env.POSTGRES_URL_NON_POOLING = db.url;
    // Nothing loads env files. Disable optional instrumentation before imports;
    // the executed routes have no network provider calls.
    for (const key of ["SENTRY_DSN", "NEXT_PUBLIC_SENTRY_DSN", "POSTHOG_API_KEY", "NEXT_PUBLIC_POSTHOG_KEY", "RESEND_API_KEY", "AI_GATEWAY_API_KEY"]) delete process.env[key];
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { withTenantRoute } = await import("../../lib/route-tenant");
    const { monitoringActive } = await import("../../lib/observability/monitoring");
    assert.equal(monitoringActive(), false);
    disconnect = () => prisma.$disconnect();
    type Identity = { tenantId: string; role: string; sections?: string[]; accessibleProjectIds?: string[] | null } | null;
    const identities = new AsyncLocalStorage<Identity>();
    const context = () => {
      const identity = identities.getStore();
      return identity ? { ...identity, userId: "synthetic-location-user", status: "ACTIVE" } as unknown as NonNullable<ResolvedRouteContext> : null;
    };
    type Handler = (request: Request, args: { params: Promise<{ id: string }> }) => Promise<Response>;
    const cache = new Map<string, Record<string, Handler>>();
    function load(file: string): Record<string, Handler> {
      const prior = cache.get(file); if (prior) return prior;
      const { outputText } = ts.transpileModule(readFileSync(path.join(ROOT, file), "utf8"), {
        fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      });
      const exports: Record<string, Handler> = {};
      const scopedRequire = (id: string): unknown => {
        if (id === "@/lib/admin-auth") return load("lib/admin-auth.ts");
        if (file === "lib/admin-auth.ts" && id === "./app-auth") return {
          getSession: async () => context() ? { uid: "synthetic-location-user", email: "synthetic@example.test" } : null,
          tenantContextFromSession: async () => context(),
        };
        if (id === "@/lib/route-tenant") return { withTenantRoute: (handler: Handler) => withTenantRoute(handler, async () => context()) };
        return runtimeRequire(id.startsWith("@/") ? path.join(ROOT, id.slice(2)) : id.startsWith(".") ? path.resolve(ROOT, path.dirname(file), id) : id);
      };
      new Function("require", "exports", outputText)(scopedRequire, exports); cache.set(file, exports); return exports;
    }
    const tenantA = await prisma.tenant.create({ data: { slug: "locations-check-a", name: "Synthetic Locations A" } });
    const tenantB = await prisma.tenant.create({ data: { slug: "locations-check-b", name: "Synthetic Locations B" } });
    const owner: Identity = { tenantId: tenantA.id, role: "OWNER" };
    const asTenant = <T>(tenantId: string, fn: () => T | Promise<T>) => withTenant({ tenantId, writable: true }, fn);
    let fixtureSequence = 0;
    const fixture = async (tenantId: string, state = "open") => asTenant(tenantId, async () => {
      const client = await prisma.client.create({ data: { tenantId, name: "Synthetic Locations Client " + ++fixtureSequence } });
      return prisma.project.create({ data: { tenantId, clientId: client.id, name: "Synthetic Locations Project", status: state === "wrap" ? "wrap" : "ACTIVE", phase: state === "wrap" ? "wrap" : "pre_pro", deletedAt: state === "closed" ? new Date("2026-09-01T00:00:00Z") : null } });
    });
    const [open, other, closed, wrap, foreign] = await Promise.all([fixture(tenantA.id), fixture(tenantA.id), fixture(tenantA.id, "closed"), fixture(tenantA.id, "wrap"), fixture(tenantB.id)]);
    const rows = await asTenant(tenantA.id, async () => {
      const create = (id: string, name: string, data: Record<string, unknown> = {}) => prisma.location.create({ data: { tenantId: tenantA.id, id, name, city: "Austin", state: "TX", region: "Central Texas", ...data } });
      const target = await create("native-exact-location", "QA Warehouse Target", { dayRateCents: 123456, amenities: { tags: ["Brick", "Quiet"], locationType: "Warehouse" }, status: "CONFIRMED" });
      const linked = await create("native-already-linked", "QA Warehouse Linked");
      await create("native-disabled", "QA Warehouse Disabled", { isEnabled: false });
      await create("native-city", "City match", { city: "Needle City" });
      await create("native-region", "Region match", { region: "Needle Region" });
      await create("native-address-only", "Address only", { address: "UnsupportedAddressOnly" });
      await create("native-display", "Display QA", { amenities: { tags: ["Useful tag", null, 9, ""] } });
      await prisma.locationListing.create({ data: { tenantId: tenantA.id, name: "ImportedOnlyNeedle", canonicalKey: "imported-only", isEnabled: true } });
      for (let i = 0; i < 55; i++) await create(`native-bounded-${i}`, `Bounded ${String(i).padStart(3, "0")}`);
      await prisma.projectLocation.create({ data: { tenantId: tenantA.id, projectId: open.id, locationId: linked.id } });
      await prisma.projectLocation.create({ data: { tenantId: tenantA.id, projectId: other.id, locationId: target.id } });
      return { target, linked };
    });
    await asTenant(tenantB.id, () => prisma.location.create({ data: { tenantId: tenantB.id, id: "native-foreign-location", name: "QA Warehouse Foreign" } }));
    const invoke = (projectId: string, method = "GET", query?: string, body?: unknown, identity: Identity = owner) => identities.run(identity, () => {
      const search = query !== undefined;
      return load(search ? searchFile : linkFile)[method](new Request("http://localhost" + api(projectId) + (search ? "/search?q=" + encodeURIComponent(query) : ""), {
        method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      }), { params: Promise.resolve({ id: projectId }) });
    });
    const resultRows = async (projectId: string, query: string) => {
      const response = await invoke(projectId, "GET", query); assert.equal(response.status, 200);
      const body = await response.json() as { results?: unknown };
      assert.ok(body && !Array.isArray(body) && Array.isArray(body.results), "actual search route must return { results }, not a bare Location array");
      return body.results as Array<Record<string, unknown>>;
    };
    const snapshot = async () => JSON.stringify(await Promise.all([
      prismaUnsafe.location.findMany({ orderBy: { id: "asc" } }),
      prismaUnsafe.locationListing.findMany({ orderBy: { id: "asc" } }),
      prismaUnsafe.projectLocation.findMany({ orderBy: { id: "asc" } }),
      prismaUnsafe.budgetLineItem.findMany({ orderBy: { id: "asc" } }),
    ]));
    await t.test("canonical results are stable, truthful, enabled and tenant scoped", async () => {
      const before = await snapshot(); const results = await resultRows(open.id, "qa warehouse");
      assert.deepEqual(results.map((row) => row.locationId), [rows.linked.id, rows.target.id]);
      for (const row of results) {
        assert.equal(typeof row.id, "string"); assert.ok(row.id);
        assert.equal(row.source, "location"); assert.equal(row.listingId, null);
        assert.ok(Array.isArray(row.tags) && row.tags.every((tag) => typeof tag === "string"));
        assert.equal(row.city, "Austin"); assert.equal(row.state, "TX"); assert.equal(row.region, "Central Texas");
        assert.ok(row.thumbnailUrl == null, "no photo was stored for these fixtures");
        assert.doesNotMatch(String(row.readiness ?? ""), /available|ready to book|booking ready/i);
        if (row.projectCount != null) assert.equal(row.projectCount, 1, "any displayed project count must be the real count");
      }
      assert.equal(results[0].alreadyLinked, true); assert.equal(results[1].alreadyLinked, false, "another project's link is not this project's link");
      assert.deepEqual((await resultRows(open.id, "qa warehouse")).map((row) => row.id), results.map((row) => row.id));
      assert.equal(await snapshot(), before, "search performs no canonical, listing, link or budget write");
    });
    for (const [query, expected] of [["  QA WAREHOUSE TARGET  ", rows.target.id], ["needle CITY", "native-city"], ["NEEDLE region", "native-region"]]) await t.test(`existing case-insensitive trimmed matching: ${query}`, async () => {
      assert.deepEqual((await resultRows(open.id, query)).map((row) => row.locationId), [expected]);
    });
    await t.test("results remain name ordered and bounded to 50", async () => {
      const results = await resultRows(open.id, "Bounded");
      assert.equal(results.length, 50); assert.deepEqual(results.map((row) => row.name), Array.from({ length: 50 }, (_, i) => `Bounded ${String(i).padStart(3, "0")}`));
    });
    await t.test("blank query preserves enabled ordered bounded directory behavior", async () => {
      const results = await resultRows(open.id, "  ");
      assert.equal(results.length, 50); assert.deepEqual(results.map((row) => row.name), ["Address only", ...Array.from({ length: 49 }, (_, i) => `Bounded ${String(i).padStart(3, "0")}`)]);
    });
    for (const query of ["NoMatchAnywhere", "UnsupportedAddressOnly", "ImportedOnlyNeedle"]) await t.test(`no unsupported search expansion: ${query}`, async () => {
      assert.deepEqual(await resultRows(open.id, query), []);
    });
    await t.test("optional display data cannot introduce non-string tags or invented readiness", async () => {
      const [result] = await resultRows(open.id, "Display QA");
      assert.ok(result); assert.ok(Array.isArray(result.tags));
      assert.ok(result.tags.every((tag) => typeof tag === "string" && tag.trim().length > 0));
      assert.ok(result.tags.every((tag) => tag === "Useful tag"));
      assert.ok(result.thumbnailUrl == null); assert.ok(result.projectCount == null || result.projectCount === 0);
      assert.doesNotMatch(String(result.readiness ?? ""), /available|ready to book|booking ready/i);
    });
    const denials: Array<[string, string, Identity, number]> = [
      ["missing", "missing-project", owner, 404], ["foreign", foreign.id, owner, 404], ["closed", closed.id, owner, 404],
      ["signed out", open.id, null, 401],
      ["section refused", open.id, { tenantId: tenantA.id, role: "MEMBER", sections: [] }, 403],
      ["project scope refused", open.id, { tenantId: tenantA.id, role: "FIELD_PRODUCER", sections: ["production"], accessibleProjectIds: [other.id] }, 404],
    ];
    for (const [name, id, identity, status] of denials) await t.test(`${name} cannot reveal search results or write anything`, async () => {
      const before = await snapshot(); const response = await invoke(id, "GET", "QA Warehouse", undefined, identity);
      const body = await response.json() as Record<string, unknown>; const after = await snapshot();
      assert.equal(response.status, status); assert.equal(typeof body.error, "string"); assert.equal(body.results, undefined); assert.equal(after, before);
    });
    await t.test("wrap remains an open project for searching", async () => { assert.equal((await resultRows(wrap.id, "QA Warehouse")).length, 2); });
    await t.test("actual GET output → live selectable row → actual exact-id accepted link → one card", async () => {
      const before = await snapshot();
      const h = mountLocations({ projectId: open.id, dispatch: (request) => {
        const url = new URL(request.url, "http://localhost");
        assert.ok(url.pathname === api(open.id) || url.pathname === api(open.id) + "/search", "component must stay on this exact project's routes");
        return invoke(open.id, request.method, url.pathname.endsWith("/search") ? url.searchParams.get("q") ?? "" : undefined,
          request.method === "GET" ? undefined : request.body);
      } });
      try {
        await h.open("existing"); await h.search("QA Warehouse Target"); await h.drain();
        assert.ok(h.button(/^Add to Project$/), "actual handler output must become a selectable saved record");
        assert.match(h.text(), /QA Warehouse Target/);
        assert.equal(await snapshot(), before, "opening and searching are read-only");
        h.change("locations-tab-project-role", "Backup"); h.change("locations-tab-project-status", "NEEDS_PERMIT"); h.change("locations-tab-project-notes-2", "  Gate permit note  ");
        h.click(h.button(/^Add to Project$/)); h.render(); await h.drain();
        const writes = h.calls("POST", api(open.id)); assert.equal(writes.length, 1);
        assert.deepEqual(writes[0].body, { locationId: rows.target.id, role: "Backup", status: "NEEDS_PERMIT", notes: "Gate permit note" });
        const persisted = await asTenant(tenantA.id, () => prisma.projectLocation.findMany({ where: { projectId: open.id, locationId: rows.target.id }, include: { location: true } }));
        assert.equal(persisted.length, 1); assert.equal(persisted[0].location.id, rows.target.id); assert.equal(persisted[0].location.dayRateCents, 123456);
        assert.equal(persisted[0].status, "NEEDS_PERMIT"); assert.equal(persisted[0].role, "Backup"); assert.equal(persisted[0].notes, "Gate permit note");
        assert.equal(h.cards().filter((card) => card.props.id === `location-card-${rows.target.id}`).length, 1);
        assert.match(h.text(), /Already added/); assert.equal(h.button(/^Add to Project$/), undefined);
        assert.equal(h.calls("GET", api(open.id)).length, 1, "the accepted response, not another GET, inserts the card");
        const beforeDuplicate = await snapshot(); const duplicate = await invoke(open.id, "POST", undefined, writes[0].body);
        assert.equal(duplicate.status, 409); assert.equal(await snapshot(), beforeDuplicate);
        assert.equal((await resultRows(open.id, "QA Warehouse Target"))[0].alreadyLinked, true);
      } finally { h.unmount(); }
    });
  } finally { try { await disconnect(); } finally { await db.stop(); } }
});
