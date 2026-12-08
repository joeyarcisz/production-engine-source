import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { cloneElement, isValidElement, type DependencyList, type EffectCallback, type ReactElement, type ReactNode, type SetStateAction } from "react";
import ts from "typescript";
import type { CreatedBooking } from "../../app/app/production/projects/[id]/tabs/bookings/BookPersonForm";

const componentPath = "app/app/production/projects/[id]/tabs/bookings/BookingsSection.tsx";
const sourceRoot = process.env.PE_BOOKINGS_TEST_SOURCE_ROOT ?? process.cwd();
const runtimeRequire = createRequire(import.meta.url);
const readError = "Bookings are temporarily unavailable.";
type ElementProps = {
  children?: ReactNode;
  role?: string;
  disabled?: boolean;
  "aria-busy"?: boolean | "true" | "false";
  onClick?: () => unknown;
  bookings?: CreatedBooking[];
  projectId?: string;
};
type Element = ReactElement<ElementProps>;
type PendingRead = {
  url: string;
  method: string;
  credentials: RequestCredentials | undefined;
  resolve(response: Response): void;
  reject(error: Error): void;
};
type EffectSlot = { deps?: DependencyList; cleanup?: () => void };

function booking(id: string, name: string): CreatedBooking {
  return {
    id, startDate: null, endDate: null, rate: null, currency: "USD", notes: null,
    cancelledAt: null, cancellationReason: null, createdAt: "2026-09-03T00:00:00Z",
    standingDayRateCentsAtLock: null, rateVarianceRationale: null,
    crewMember: { id: `crew-${id}`, name, personId: null, person: null }, castMember: null,
  };
}
function elements(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  return isValidElement<ElementProps>(node) ? [node, ...elements(node.props.children)] : [];
}
function textContent(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textContent).join(" ");
  return isValidElement<ElementProps>(node) ? textContent(node.props.children) : "";
}
const sameDeps = (a: DependencyList | undefined, b: DependencyList | undefined) =>
  !!a && !!b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));

/** Execute the live parent TSX, hooks, effects and button callbacks, including
 * the existing LoadFailureNotice JSX. The form/list remain child boundaries;
 * assertions inspect the real list props. useId gets a stable local identifier.
 * Every read is a local deferred promise, including abandoned effect responses.
 * Effect cleanup runs before the next project's effect, as it does in React. */
function mountBookings(initialProjectId = "bookings-project-a") {
  const slots: unknown[] = [];
  const effectSlots = new Map<number, EffectSlot>();
  const effects: Array<() => void> = [];
  const reads: PendingRead[] = [];
  let index = 0;
  let dirty = false;
  let projectId = initialProjectId;
  let tree: ReactNode;
  function useState<T>(initial: T | (() => T)): [T, (next: SetStateAction<T>) => void] {
    const slot = index++;
    if (!(slot in slots)) slots[slot] = typeof initial === "function" ? (initial as () => T)() : initial;
    return [slots[slot] as T, (next) => {
      const value = typeof next === "function" ? (next as (previous: T) => T)(slots[slot] as T) : next;
      if (!Object.is(value, slots[slot])) dirty = true;
      slots[slot] = value;
    }];
  }
  function useRef<T>(initial: T): { current: T } {
    const slot = index++;
    if (!(slot in slots)) slots[slot] = { current: initial };
    return slots[slot] as { current: T };
  }
  function useMemo<T>(create: () => T, deps: DependencyList): T {
    const slot = index++;
    const prior = slots[slot] as { value: T; deps: DependencyList } | undefined;
    if (!prior || !sameDeps(prior.deps, deps)) slots[slot] = { value: create(), deps };
    return (slots[slot] as { value: T }).value;
  }
  function useCallback<T>(callback: T, deps: DependencyList): T {
    return useMemo(() => callback, deps);
  }
  function useEffect(effect: EffectCallback, deps?: DependencyList) {
    const slot = index++;
    const prior = effectSlots.get(slot);
    if (prior && sameDeps(prior.deps, deps)) return;
    effects.push(() => {
      prior?.cleanup?.();
      const cleanup = effect();
      effectSlots.set(slot, { deps, cleanup: typeof cleanup === "function" ? cleanup : undefined });
    });
  }
  const fetchSeam: typeof fetch = (input, init) => {
    const method = init?.method ?? "GET";
    assert.equal(method, "GET", "this gate permits only booking reads");
    return new Promise<Response>((resolve, reject) => reads.push({
      url: String(input), method, credentials: init?.credentials, resolve, reject,
    }));
  };
  function compile(file: string): string {
    return ts.transpileModule(readFileSync(file, "utf8"), {
      fileName: file,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    }).outputText;
  }
  const scopedRequire = (id: string): unknown => {
    if (id === "react") return { ...runtimeRequire("react"), useState, useEffect, useRef, useMemo, useCallback, useId: () => "booking-load-notice" };
    if (id === "./BookPersonForm") return { __esModule: true, default: "book-person-form" };
    if (id === "./ProjectBookingsList") return { __esModule: true, default: "project-bookings-list" };
    if (id === "@/components/app/LoadFailureNotice") {
      const noticeExports = {};
      new Function("require", "exports", compile(path.resolve("components/app/LoadFailureNotice.tsx")))(scopedRequire, noticeExports);
      return noticeExports;
    }
    return runtimeRequire(id.startsWith("@/") ? path.resolve(id.slice(2)) : id);
  };
  const exports: { default?: (props: { projectId: string }) => ReactNode } = {};
  new Function("require", "exports", "fetch", compile(path.join(sourceRoot, componentPath)))(scopedRequire, exports, fetchSeam);
  assert.ok(exports.default);
  const component = exports.default;
  function renderNode(node: ReactNode): ReactNode {
    if (Array.isArray(node)) return node.map(renderNode);
    if (!isValidElement<ElementProps>(node)) return node;
    if (typeof node.type === "function") return renderNode((node.type as (props: ElementProps) => ReactNode)(node.props));
    return cloneElement(node, { children: renderNode(node.props.children) });
  }
  function render() {
    let passes = 0;
    do {
      dirty = false; index = 0;
      tree = renderNode(component({ projectId }));
      for (const effect of effects.splice(0)) effect();
      assert.ok(++passes < 10, "the component render must settle");
    } while (dirty);
  }
  async function flush() {
    await new Promise<void>((resolve) => setImmediate(resolve));
    render();
  }
  const retryControl = () => elements(tree).find((node) => node.type === "button" && /^(?:retry\b|load\b.*\bbookings\b.*\bagain\b)/i.test(textContent(node).trim()));
  render();
  return {
    reads,
    text: () => textContent(tree),
    list: () => elements(tree).find((node) => node.type === "project-bookings-list")?.props,
    retryControl,
    isLoading: () => /loading/i.test(textContent(tree)) || elements(tree).some((node) =>
      node.props["aria-busy"] === true || node.props["aria-busy"] === "true" || node.props.role === "progressbar"),
    retry() {
      const control = retryControl();
      assert.ok(control?.props.onClick, "a visible Retry button must let the producer reload bookings");
      assert.ok(!control.props.disabled, "Retry must be enabled after a failed read");
      control.props.onClick(); render();
    },
    setProject(nextProjectId: string) { projectId = nextProjectId; render(); },
    async respond(readIndex: number, status: number, body: unknown) {
      assert.ok(reads[readIndex], `read ${readIndex} must exist before responding`);
      reads[readIndex].resolve(Response.json(body, { status }));
      await flush();
    },
    async reject(readIndex: number) {
      assert.ok(reads[readIndex], `read ${readIndex} must exist before rejecting`);
      reads[readIndex].reject(new TypeError("Failed to fetch"));
      await flush();
    },
  };
}

test("initial HTTP failure exposes the booking error and Retry without claiming an empty list", async () => {
  const ui = mountBookings();
  await ui.respond(0, 500, { error: readError });
  assert.ok(ui.text().includes(readError), "the authored read error must be visible on the initial failure");
  assert.ok(ui.retryControl(), "a failed read must offer Retry");
  assert.doesNotMatch(ui.text(), /no bookings yet/i);
  assert.equal(ui.list(), undefined);
});

test("initial network failure exposes safe booking guidance and Retry without claiming an empty list", async () => {
  const ui = mountBookings();
  await ui.reject(0);
  assert.match(ui.text(), /not loaded|could not be loaded|couldn't load/i);
  assert.ok(ui.retryControl(), "a thrown read must offer Retry");
  assert.doesNotMatch(ui.text(), /no bookings yet|Failed to fetch/i);
  assert.equal(ui.list(), undefined);
});

test("Retry shows loading and restores accepted booking rows while clearing the error", async () => {
  const ui = mountBookings();
  await ui.respond(0, 500, { error: readError });
  ui.retry();
  assert.equal(ui.reads.length, 2, "Retry must start one new read");
  assert.equal(ui.reads[1].url, "/api/production/projects/bookings-project-a/bookings");
  assert.equal(ui.reads[1].credentials, "include");
  assert.ok(ui.isLoading(), "the pending retry must show a loading state");
  assert.doesNotMatch(ui.text(), /no bookings yet/i);
  const bookings = [booking("booking-a", "Synthetic Alex"), booking("booking-b", "Synthetic Blair")];
  await ui.respond(1, 200, { bookings });
  assert.deepEqual(ui.list()?.bookings, bookings, "the existing list must receive the accepted booking rows");
  assert.equal(ui.list()?.projectId, "bookings-project-a");
  assert.ok(!ui.text().includes(readError));
  assert.equal(ui.retryControl(), undefined);
  assert.equal(ui.isLoading(), false);
  assert.doesNotMatch(ui.text(), /no bookings yet/i);
});

test("an accepted empty booking list retains the real empty-state action", async () => {
  const ui = mountBookings();
  assert.equal(ui.reads.length, 1);
  assert.equal(ui.reads[0].url, "/api/production/projects/bookings-project-a/bookings");
  assert.equal(ui.reads[0].credentials, "include");
  await ui.respond(0, 200, { bookings: [] });
  assert.match(ui.text(), /no bookings yet/i);
  assert.match(ui.text(), /book a person/i);
  assert.doesNotMatch(ui.text(), /could not|couldn't|unavailable/i);
  assert.equal(ui.retryControl(), undefined);
  assert.equal(ui.list(), undefined);
  assert.equal(ui.isLoading(), false);
});

test("abandoned project reads cannot replace the current project's bookings or error state", async () => {
  for (const outcome of ["success", "http-failure", "network-failure"] as const) {
    const ui = mountBookings();
    ui.setProject("bookings-project-b");
    assert.equal(ui.reads.length, 2);
    assert.equal(ui.reads[1].url, "/api/production/projects/bookings-project-b/bookings");
    const currentBookings = [booking("booking-current", "Synthetic Current")];
    await ui.respond(1, 200, { bookings: currentBookings });
    assert.deepEqual(ui.list()?.bookings, currentBookings);
    if (outcome === "success") await ui.respond(0, 200, { bookings: [booking("booking-old", "Synthetic Old")] });
    else if (outcome === "http-failure") await ui.respond(0, 500, { error: "Old project booking read failed." });
    else await ui.reject(0);
    assert.deepEqual(ui.list()?.bookings, currentBookings, `${outcome} from the abandoned effect must not replace current rows`);
    assert.equal(ui.list()?.projectId, "bookings-project-b");
    assert.doesNotMatch(ui.text(), /no bookings yet|Old project|could not|couldn't|Failed to fetch/i);
    assert.equal(ui.retryControl(), undefined);
    assert.equal(ui.isLoading(), false);
  }
});
