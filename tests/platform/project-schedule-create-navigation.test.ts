import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import ts from "typescript";
import { adminErrorMessage } from "../../lib/admin-fetch";
import { projectScheduleHref } from "../../lib/project-schedule-navigation";

const SOURCE_PATH = path.resolve(
  import.meta.dirname,
  "../../app/app/production/projects/[id]/tabs/ScheduleTab.tsx",
);
const sourceFile = ts.createSourceFile(
  SOURCE_PATH,
  readFileSync(SOURCE_PATH, "utf8"),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);

function liveFunction(name: string): string {
  const matches: ts.FunctionDeclaration[] = [];
  function visit(node: ts.Node) {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) matches.push(node);
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  assert.equal(matches.length, 1, `The live ScheduleTab must define exactly one ${name}`);
  return matches[0].getText(sourceFile);
}

// Run the actual handler, not a duplicate of its navigation decisions. Its
// request is deferred locally; no browser, server, or database is involved.
const liveHandler = ts.transpileModule(
  `${liveFunction("formatDate")}\n${liveFunction("handleCreateSchedule")}`,
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
).outputText;

type NavigationCall =
  | { method: "replace"; href: string; options?: { scroll: boolean } }
  | { method: "refresh" };

interface HandlerDependencies {
  setCreatingForDayId: (dayId: string | null) => void;
  setCreationError: (error: { dayId: string; message: string } | null) => void;
  adminOk: (input: RequestInfo | URL, init?: RequestInit, fallback?: string) => Promise<void>;
  router: {
    replace: (href: string, options?: { scroll: boolean }) => void;
    refresh: () => void;
  };
  projectScheduleHref: typeof projectScheduleHref;
  projectId: string;
  search: string;
  adminErrorMessage: typeof adminErrorMessage;
  mountedRef: { current: boolean };
  window: { location: { href: string } };
}

const makeHandler = new Function("dependencies", `
  const {
    setCreatingForDayId, setCreationError, adminOk, router,
    projectScheduleHref, projectId, search, adminErrorMessage,
    mountedRef, window,
  } = dependencies;
  ${liveHandler}
  return handleCreateSchedule;
`) as (dependencies: HandlerDependencies) => (dayId: string, dayDate: string) => Promise<void>;

const PROJECT_ID = "schedule-project-a";
const DAY_ID = "day-a";
const SEARCH = "tab=schedule&mode=tools";
const ORIGIN_HREF = `http://production-engine.test/app/production/projects/${PROJECT_ID}?${SEARCH}`;

function createHarness() {
  const navigation: NavigationCall[] = [];
  const requests: { input: RequestInfo | URL; init?: RequestInit }[] = [];
  const location = { href: ORIGIN_HREF };
  const mountedRef = { current: true };
  const state: { creatingForDayId: string | null } = { creatingForDayId: null };
  let resolveRequest!: () => void;
  const response = new Promise<void>((resolve) => { resolveRequest = resolve; });
  const handleCreateSchedule = makeHandler({
    setCreatingForDayId: (dayId) => { state.creatingForDayId = dayId; },
    setCreationError: () => {},
    adminOk: (input, init) => {
      requests.push({ input, init });
      return response;
    },
    router: {
      replace: (href, options) => {
        navigation.push({ method: "replace", href, options });
        location.href = new URL(href, ORIGIN_HREF).href;
      },
      refresh: () => { navigation.push({ method: "refresh" }); },
    },
    projectScheduleHref,
    projectId: PROJECT_ID,
    search: SEARCH,
    adminErrorMessage,
    mountedRef,
    window: { location },
  });

  return {
    navigation, requests, location, mountedRef, state, resolveRequest,
    start: () => handleCreateSchedule(DAY_ID, "2026-09-03T00:00:00.000Z"),
  };
}

test("schedule creation still opens and refreshes the day in its unchanged mounted view", async () => {
  const harness = createHarness();
  const pending = harness.start();
  assert.equal(harness.state.creatingForDayId, DAY_ID);
  assert.equal(harness.requests.length, 1);
  assert.equal(harness.requests[0].input, "/api/production/shoot-day-schedules");
  assert.equal(harness.requests[0].init?.method, "POST");
  const payload = JSON.parse(String(harness.requests[0].init?.body));
  assert.equal(payload.projectId, PROJECT_ID);
  assert.equal(payload.scheduleDayId, DAY_ID);
  assert.deepEqual(harness.navigation, [], "Do not navigate before creation succeeds");

  harness.resolveRequest();
  await pending;
  const href = projectScheduleHref(PROJECT_ID, DAY_ID, SEARCH);
  assert.deepEqual(harness.navigation, [
    { method: "replace", href, options: { scroll: false } },
    { method: "refresh" },
  ]);
  assert.equal(harness.location.href, new URL(href, ORIGIN_HREF).href);
  assert.equal(harness.state.creatingForDayId, null);
});

for (const [destination, pathname] of [
  ["Files", `/app/production/projects/${PROJECT_ID}?tab=files`],
  ["another project", "/app/production/projects/project-b/book"],
] as const) {
  test(`a late schedule creation response preserves navigation to ${destination}`, async () => {
    const harness = createHarness();
    const pending = harness.start();
    const newerHref = new URL(pathname, ORIGIN_HREF).href;
    harness.location.href = newerHref;

    // The write may still succeed after leaving. This only guards UI
    // navigation; it does not pretend to cancel or undo the server write.
    harness.resolveRequest();
    await pending;
    assert.equal(harness.requests.length, 1);
    assert.deepEqual(harness.navigation, [], "A stale response must not replace or refresh the newer route");
    assert.equal(harness.location.href, newerHref);
  });
}

test("a late schedule creation response does not navigate or refresh an unmounted view", async () => {
  const harness = createHarness();
  const pending = harness.start();
  harness.mountedRef.current = false;
  harness.resolveRequest();
  await pending;
  assert.equal(harness.requests.length, 1);
  assert.deepEqual(harness.navigation, [], "An unmounted view must not replace or refresh the route");
  assert.equal(harness.location.href, ORIGIN_HREF);
});
