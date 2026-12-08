import assert from "node:assert/strict";
import test from "node:test";
import { createTreatmentNavigationGuard, requestProjectNavigation } from "../../lib/treatment-navigation";

const currentHref = "https://production.example/app/production/projects/project-1/treatment";
const destination = "/app/production/projects/project-1/callsheets?day=2#morning";

function setup(dirty = true) {
  const navigationTarget = new EventTarget();
  const linkTarget = new EventTarget();
  const destinations: string[] = [];
  const confirmations: Array<(accepted: boolean) => void> = [];
  const guard = createTreatmentNavigationGuard({
    navigationTarget, linkTarget,
    currentHref: () => currentHref,
    isDirty: () => dirty,
    confirm: () => new Promise<boolean>((resolve) => confirmations.push(resolve)),
    navigateLink: (href) => destinations.push(href),
  });
  return { navigationTarget, linkTarget, destinations, confirmations, guard };
}

function clickLink(target: EventTarget, href: string, options: { target?: string; download?: boolean; ctrlKey?: boolean; button?: number } = {}) {
  const click = new Event("click", { cancelable: true });
  const anchor = { href, target: options.target ?? "", hasAttribute: (name: string) => name === "download" && Boolean(options.download) };
  Object.defineProperties(click, {
    target: { value: { closest: () => anchor } }, button: { value: options.button ?? 0 },
    ctrlKey: { value: options.ctrlKey ?? false }, metaKey: { value: false }, shiftKey: { value: false }, altKey: { value: false },
  });
  target.dispatchEvent(click);
  return click;
}

test("ordinary project navigation runs synchronously without a treatment guard", () => {
  const destinations: string[] = [];
  requestProjectNavigation(destination, (href) => destinations.push(href), new EventTarget());
  assert.deepEqual(destinations, [destination]);
});

test("clean treatment navigation remains unchanged and opens no confirmation", () => {
  const state = setup(false);
  requestProjectNavigation(destination, (href) => state.destinations.push(href), state.navigationTarget);
  assert.deepEqual(state.destinations, [destination]);
  assert.equal(state.confirmations.length, 0);
  state.guard.dispose();
});

test("Keep editing cancels project navigation without clearing unsaved work", async () => {
  const state = setup();
  requestProjectNavigation(destination, (href) => state.destinations.push(href), state.navigationTarget);
  assert.equal(state.confirmations.length, 1);
  assert.deepEqual(state.destinations, []);
  state.confirmations[0](false);
  await Promise.resolve();
  assert.deepEqual(state.destinations, []);
  assert.equal(state.guard.shouldWarnOnUnload(), true);
  requestProjectNavigation(destination, (href) => state.destinations.push(href), state.navigationTarget);
  assert.equal(state.confirmations.length, 2, "cancellation leaves the guard active for a later attempt");
  state.guard.dispose();
});

test("Discard resumes only the exact first destination once despite repeated clicks", async () => {
  const state = setup();
  requestProjectNavigation(destination, (href) => state.destinations.push(href), state.navigationTarget);
  requestProjectNavigation("/app/production/projects", (href) => state.destinations.push(href), state.navigationTarget);
  assert.equal(state.confirmations.length, 1);
  state.confirmations[0](true);
  await Promise.resolve();
  assert.deepEqual(state.destinations, [destination]);
  assert.equal(state.guard.shouldWarnOnUnload(), false, "accepted leave does not immediately show a second native prompt");
  state.guard.dispose();
});

test("same-tab link is stopped before its normal handler and resumes its full URL only after Discard", async () => {
  const state = setup();
  let normalHandlerRuns = 0;
  state.linkTarget.addEventListener("click", () => { normalHandlerRuns += 1; });
  const href = new URL(destination, currentHref).href;
  const click = clickLink(state.linkTarget, href);
  assert.equal(click.defaultPrevented, true);
  assert.equal(normalHandlerRuns, 0);
  assert.deepEqual(state.destinations, []);
  state.confirmations[0](true);
  await Promise.resolve();
  assert.deepEqual(state.destinations, [href]);
  state.guard.dispose();
});

test("Keep editing also preserves work after a same-tab external link attempt", async () => {
  const state = setup();
  const click = clickLink(state.linkTarget, "https://example.test/reference");
  assert.equal(click.defaultPrevented, true);
  state.confirmations[0](false);
  await Promise.resolve();
  assert.deepEqual(state.destinations, []);
  assert.equal(state.guard.shouldWarnOnUnload(), true);
  state.guard.dispose();
});

test("downloads, new tabs, modified clicks, and same-page anchors do not interrupt editing", () => {
  const state = setup();
  for (const [href, options] of [
    ["https://example.test/reference", { target: "_blank" }],
    ["https://example.test/reference", { download: true }],
    ["https://example.test/reference", { ctrlKey: true }],
    ["https://example.test/reference", { button: 1 }],
    [`${currentHref}#page-2`, {}],
    ["mailto:producer@example.test", {}],
  ] as const) assert.equal(clickLink(state.linkTarget, href, options).defaultPrevented, false);
  requestProjectNavigation(`${currentHref}#page-2`, (href) => state.destinations.push(href), state.navigationTarget);
  assert.equal(state.confirmations.length, 0);
  assert.deepEqual(state.destinations, [`${currentHref}#page-2`]);
  state.guard.dispose();
});

test("disposing a pending guard never resumes a stale navigation", async () => {
  const state = setup();
  requestProjectNavigation(destination, (href) => state.destinations.push(href), state.navigationTarget);
  state.guard.dispose();
  state.confirmations[0](true);
  await Promise.resolve();
  assert.deepEqual(state.destinations, []);
});

test("new input after an accepted leave restores the unload warning if navigation has not completed", async () => {
  const state = setup();
  requestProjectNavigation(destination, (href) => state.destinations.push(href), state.navigationTarget);
  state.confirmations[0](true);
  await Promise.resolve();
  state.linkTarget.dispatchEvent(new Event("input"));
  assert.equal(state.guard.shouldWarnOnUnload(), true);
  state.guard.dispose();
});

type HistoryEntry = { key: string; id: string; url: string; sameDocument: boolean };
type HistoryAttempt = Event & { navigationType: string; destination: HistoryEntry; info?: unknown };

// Browser-history model: entries are never added, replaced or re-ordered. A
// canceled attempt leaves the current entry in place; traverseTo dispatches a
// fresh navigate event before committing the named existing entry.
class TreatmentHistory extends EventTarget {
  readonly entries: HistoryEntry[] = [
    { key: "older", id: "older-id", url: "https://production.example/app/production/projects", sameDocument: true },
    { key: "back", id: "back-id", url: new URL(destination, currentHref).href, sameDocument: true },
    { key: "treatment", id: "treatment-id", url: currentHref, sameDocument: true },
    { key: "forward", id: "forward-id", url: new URL(destination, currentHref).href, sameDocument: true },
  ];
  index = 2;
  readonly traversals: Array<{ key: string; info: unknown }> = [];
  readonly attempts: HistoryAttempt[] = [];
  readonly commits: string[] = [];
  failReplay = false;
  get currentEntry() { return this.entries[this.index]; }
  attempt(key: string, options: { cancelable?: boolean; navigationType?: string; info?: unknown; sameDocument?: boolean } = {}) {
    const entry = this.entries.find((item) => item.key === key)!;
    const event = new Event("navigate", { cancelable: options.cancelable ?? true }) as HistoryAttempt;
    Object.defineProperties(event, {
      navigationType: { value: options.navigationType ?? "traverse" },
      destination: { value: { ...entry, sameDocument: options.sameDocument ?? entry.sameDocument } },
      info: { value: options.info },
    });
    this.attempts.push(event);
    if (this.dispatchEvent(event)) {
      this.index = this.entries.indexOf(entry);
      this.commits.push(key);
    }
    return event;
  }
  traverseTo(key: string, options?: { info?: unknown }) {
    this.traversals.push({ key, info: options?.info });
    if (this.failReplay) return {
      committed: Promise.reject(new Error("Entry is no longer available")),
      finished: Promise.reject(new Error("Entry is no longer available")),
    };
    this.attempt(key, { info: options?.info });
    return { committed: Promise.resolve(this.currentEntry), finished: Promise.resolve(this.currentEntry) };
  }
}

function setupHistory(dirty = true) {
  const history = new TreatmentHistory();
  const navigationTarget = new EventTarget();
  const linkTarget = new EventTarget();
  const confirmations: Array<(accepted: boolean) => void> = [];
  const links: string[] = [];
  let discarded = 0;
  let errors = 0;
  const options = {
    navigationTarget, linkTarget, historyNavigation: history,
    currentHref: () => history.currentEntry.url,
    isDirty: () => dirty,
    confirm: () => new Promise<boolean>((resolve) => confirmations.push(resolve)),
    navigateLink: (href: string) => links.push(href),
    onDiscard: () => { discarded += 1; },
    onNavigationError: () => { errors += 1; },
  };
  const guard = createTreatmentNavigationGuard(options);
  return { history, navigationTarget, linkTarget, confirmations, links, guard,
    get discarded() { return discarded; }, get errors() { return errors; } };
}

const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

for (const key of ["back", "forward"] as const) {
  test(`browser ${key}: Keep editing cancels traversal with every history entry unchanged`, async () => {
    const state = setupHistory();
    const original = structuredClone(state.history.entries);
    const attempt = state.history.attempt(key);
    assert.equal(attempt.defaultPrevented, true);
    assert.equal(state.confirmations.length, 1);
    assert.equal(state.history.currentEntry.key, "treatment");
    state.confirmations[0](false);
    await settled();
    assert.equal(state.history.currentEntry.key, "treatment");
    assert.deepEqual(state.history.entries, original);
    assert.deepEqual(state.history.traversals, []);
    assert.equal(state.discarded, 0);
    assert.equal(state.guard.shouldWarnOnUnload(), true);
    state.guard.dispose();
  });

  test(`browser ${key}: Discard resumes the exact existing entry once, including duplicate destination URLs`, async () => {
    const state = setupHistory();
    const original = structuredClone(state.history.entries);
    state.history.attempt(key);
    state.history.attempt(key === "back" ? "forward" : "back");
    state.history.attempt("older");
    assert.equal(state.confirmations.length, 1);
    assert.equal(state.history.currentEntry.key, "treatment");
    state.confirmations[0](true);
    await settled();
    assert.deepEqual(state.history.traversals.map((entry) => entry.key), [key]);
    assert.deepEqual(state.history.commits, [key]);
    assert.equal(state.history.currentEntry.key, key);
    assert.deepEqual(state.history.entries, original);
    assert.deepEqual(state.links, [], "history must never be replayed as a fresh link/router push");
    assert.equal(state.confirmations.length, 1, "the guarded replay must not ask again");
    assert.equal(state.discarded, 1);
    assert.equal(state.guard.shouldWarnOnUnload(), false);
    state.guard.dispose();
  });
}

test("history replay approval is one-use and cannot authorize a later traversal", async () => {
  const state = setupHistory();
  state.history.attempt("back");
  state.confirmations[0](true);
  await settled();
  const replay = state.history.traversals[0];
  assert.ok(replay);
  state.history.index = 2;
  const later = state.history.attempt("back", { info: replay.info });
  assert.equal(later.defaultPrevented, true);
  assert.equal(state.confirmations.length, 2);
  assert.equal(state.discarded, 1);
  state.confirmations[1](false);
  await settled();
  state.guard.dispose();
});

for (const stale of ["disposed", "entry-key", "entry-id", "source-url"] as const) test(`pending history confirmation cannot navigate after its source becomes ${stale}`, async () => {
  const state = setupHistory();
  state.history.attempt("back");
  assert.equal(state.confirmations.length, 1);
  if (stale === "disposed") state.guard.dispose();
  if (stale === "entry-key") state.history.index = 0;
  if (stale === "entry-id") state.history.entries[2].id = "replacement-entry";
  if (stale === "source-url") state.history.entries[2].url = `${currentHref}?version=other`;
  state.confirmations[0](true);
  await settled();
  assert.deepEqual(state.history.traversals, []);
  assert.deepEqual(state.links, []);
  assert.equal(state.discarded, 0, "a stale dialog must not discard the current draft");
  state.guard.dispose();
});

test("noncancelable browser traversal proceeds without pretending a discard dialog can stop it", () => {
  const state = setupHistory();
  const attempt = state.history.attempt("back", { cancelable: false });
  assert.equal(attempt.defaultPrevented, false);
  assert.equal(state.history.currentEntry.key, "back");
  assert.equal(state.confirmations.length, 0);
  assert.equal(state.discarded, 0, "private recovery must retain this draft on unpreventable traversal");
  state.guard.dispose();
});

test("clean history and non-traversal navigation remain browser-owned", () => {
  const clean = setupHistory(false);
  assert.equal(clean.history.attempt("back").defaultPrevented, false);
  assert.equal(clean.confirmations.length, 0);
  clean.guard.dispose();
  for (const navigationType of ["push", "replace", "reload"]) {
    const state = setupHistory();
    assert.equal(state.history.attempt("back", { navigationType }).defaultPrevented, false);
    assert.equal(state.confirmations.length, 0);
    assert.equal(state.discarded, 0);
    state.guard.dispose();
  }
});

test("cross-document traversal remains under native unload handling", () => {
  const state = setupHistory();
  assert.equal(state.history.attempt("back", { sameDocument: false }).defaultPrevented, false);
  assert.equal(state.confirmations.length, 0);
  assert.equal(state.guard.shouldWarnOnUnload(), true);
  state.guard.dispose();
});

test("history replay failure is handled and restores the leave warning", async () => {
  const state = setupHistory();
  state.history.failReplay = true;
  state.history.attempt("back");
  assert.equal(state.confirmations.length, 1);
  state.confirmations[0](true);
  await settled();
  assert.equal(state.errors, 1, "committed and finished rejections report one failed continuation");
  assert.equal(state.history.currentEntry.key, "treatment");
  assert.equal(state.guard.shouldWarnOnUnload(), true);
  state.guard.dispose();
});

test("project and link attempts share the pending history dialog without replacing its destination", async () => {
  const state = setupHistory();
  state.history.attempt("back");
  requestProjectNavigation("/app/production/projects/other", (href) => state.links.push(href), state.navigationTarget);
  clickLink(state.linkTarget, "https://example.test/other");
  assert.equal(state.confirmations.length, 1);
  state.confirmations[0](true);
  await settled();
  assert.deepEqual(state.history.traversals.map((entry) => entry.key), ["back"]);
  assert.deepEqual(state.links, []);
  state.guard.dispose();
});
