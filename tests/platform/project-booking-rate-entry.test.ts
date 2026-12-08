import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { cloneElement, isValidElement, type ReactElement, type ReactNode, type SetStateAction } from "react";
import ts from "typescript";
import type { CreatedBooking } from "../../app/app/production/projects/[id]/tabs/bookings/BookPersonForm";
import type { PickerResult } from "../../app/app/production/projects/[id]/tabs/bookings/PersonPickerInput";

const componentPath = "app/app/production/projects/[id]/tabs/bookings/BookPersonForm.tsx";
const sourceRoot = process.env.PE_BOOKING_RATE_TEST_SOURCE_ROOT ?? process.cwd();
const runtimeRequire = createRequire(import.meta.url);
const file = path.join(sourceRoot, componentPath);
const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
  fileName: file,
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
});
type ElementProps = {
  children?: ReactNode;
  type?: string;
  id?: string;
  value?: string;
  disabled?: boolean;
  selected?: PickerResult | null;
  "aria-describedby"?: string;
  onChange?: (event: { target: { value: string } }) => unknown;
  onSelect?: (person: PickerResult) => unknown;
  onSubmit?: (event: { preventDefault(): void }) => unknown;
};
type Element = ReactElement<ElementProps>;
type Write = {
  url: string;
  method: string;
  body: Record<string, unknown>;
  contentType: string | null;
  resolve(response: Response): void;
};
function elements(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  return isValidElement<ElementProps>(node) ? [node, ...elements(node.props.children)] : [];
}
function textContent(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textContent).join("");
  return isValidElement<ElementProps>(node) ? textContent(node.props.children) : "";
}

/** Execute the real form, Field and VarianceInline. Only hooks, the independent
 * person/date/conflict controls and fetch are seams; money parsing is live. */
function mountForm() {
  const states: unknown[] = [];
  const writes: Write[] = [];
  const created: CreatedBooking[] = [];
  let index = 0;
  let tree: ReactNode;
  let cancelled = 0;
  function useState<T>(initial: T | (() => T)): [T, (next: SetStateAction<T>) => void] {
    const slot = index++;
    if (!(slot in states)) states[slot] = typeof initial === "function" ? (initial as () => T)() : initial;
    return [states[slot] as T, (next) => {
      states[slot] = typeof next === "function" ? (next as (previous: T) => T)(states[slot] as T) : next;
    }];
  }
  const fetchSeam: typeof fetch = (input, init) => new Promise<Response>((resolve) => {
    writes.push({
      url: String(input), method: init?.method ?? "GET", resolve,
      contentType: new Headers(init?.headers).get("Content-Type"),
      body: typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {},
    });
  });
  const exports: { default?: (props: { projectId: string; onCreated(booking: CreatedBooking): void; onCancel(): void }) => ReactNode } = {};
  const scopedRequire = (id: string): unknown => {
    if (id === "react") return { ...runtimeRequire("react"), useState, useMemo: <T,>(factory: () => T) => factory() };
    if (id === "./PersonPickerInput") return { __esModule: true, default: "person-picker" };
    if (id === "./BookingConflictWarning") return { __esModule: true, default: () => null };
    if (id === "@/components/admin/AdminDateInput") return { AdminDateInput: "input" };
    return runtimeRequire(id.startsWith("@/") ? path.resolve(id.slice(2)) : id);
  };
  new Function("require", "exports", "fetch", outputText)(scopedRequire, exports, fetchSeam);
  assert.ok(exports.default);
  const component = exports.default;
  function renderNode(node: ReactNode): ReactNode {
    if (Array.isArray(node)) return node.map(renderNode);
    if (!isValidElement<ElementProps>(node)) return node;
    if (typeof node.type === "function") return renderNode((node.type as (props: ElementProps) => ReactNode)(node.props));
    return cloneElement(node, { children: renderNode(node.props.children) });
  }
  function render() {
    index = 0;
    tree = renderNode(component({ projectId: "booking-rate-project", onCreated: (booking) => created.push(booking), onCancel: () => { cancelled++; } }));
  }
  function field(label: string): Element {
    const node = elements(tree).find((entry) => entry.type === "label" && textContent(entry).startsWith(label));
    assert.ok(node, `the ${label} field must be visible`);
    return node;
  }
  function control(label: string): Element {
    const node = elements(field(label)).find((entry) => entry.type === "input" || entry.type === "textarea");
    assert.ok(node, `the ${label} field must expose its input`);
    return node;
  }
  function change(label: string, value: string) {
    const node = control(label); assert.ok(node.props.onChange);
    node.props.onChange({ target: { value } }); render();
  }
  function picker(): Element {
    const node = elements(tree).find((entry) => entry.type === "person-picker"); assert.ok(node); return node;
  }
  function submitButton(): Element {
    const node = elements(tree).find((entry) => entry.type === "button" && entry.props.type === "submit"); assert.ok(node); return node;
  }
  render();
  const person: PickerResult = {
    key: "rate-person", id: "rate-person", personId: "rate-person", displayName: "Rate fixture person",
    primaryEmail: null, phoneMobile: null,
    projectionCounts: { contacts: 0, crewMembers: 1, castMembers: 0, talent: 0, vendorContacts: 0 },
    bookableAs: { crew: { id: "rate-crew", role: "Camera operator" }, cast: null },
    activeRateCard: { id: "standing-card", dayRateCents: 120050, halfDayRateCents: null, unit: "DAY" },
  };
  assert.ok(picker().props.onSelect); picker().props.onSelect!(person); render();
  change("Start date", "2026-10-02");
  return {
    writes, created,
    cancelCount: () => cancelled,
    change,
    value: (label: string) => control(label).props.value,
    submitDisabled: () => Boolean(submitButton().props.disabled),
    text: () => textContent(tree),
    rateGuidance() {
      const describedBy = control("Day rate").props["aria-describedby"]?.split(/\s+/) ?? [];
      return [textContent(field("Day rate")), ...elements(tree).filter((entry) => entry.props.id && describedBy.includes(entry.props.id)).map(textContent)].join(" ");
    },
    snapshot: () => ({
      person: picker().props.selected?.key,
      start: control("Start date").props.value, end: control("End date").props.value,
      rate: control("Day rate").props.value, notes: control("Notes").props.value,
      rationale: control("Why this rate").props.value,
    }),
    submit() {
      const form = elements(tree).find((entry) => entry.type === "form"); assert.ok(form?.props.onSubmit);
      form.props.onSubmit({ preventDefault() {} }); render();
    },
    async respond(index: number, status = 201) {
      const booking: CreatedBooking = {
        id: "created-rate-booking", startDate: "2026-10-02T00:00:00Z", endDate: null,
        rate: Number(writes[index].body.dayRateCents), currency: "USD", notes: null,
        cancelledAt: null, cancellationReason: null, createdAt: "2026-09-03T00:00:00Z",
        standingDayRateCentsAtLock: 120050, rateVarianceRationale: null,
        crewMember: { id: "rate-crew", name: "Rate fixture person", personId: "rate-person", person: { id: "rate-person", displayName: "Rate fixture person" } },
        castMember: null,
      };
      writes[index].resolve(Response.json(status === 201 ? { booking } : { error: "This booking could not be saved." }, { status }));
      await new Promise<void>((resolve) => setImmediate(resolve)); render();
    },
  };
}

for (const [entry, cents] of [
  ["1200", 120000], ["1200.50", 120050], ["0", 0],
  ["1,200", 120000], ["$1,200.50", 120050], ["10.005", 1001], ["1.005", 101],
] as const) {
  test(`booking rate ${entry} submits exactly ${cents} cents`, async () => {
    const ui = mountForm(); ui.change("Day rate", entry);
    assert.equal(ui.submitDisabled(), false, "a valid USD amount must be bookable");
    ui.submit(); assert.equal(ui.writes.length, 1);
    const write = ui.writes[0];
    assert.equal(write.url, "/api/production/projects/booking-rate-project/bookings");
    assert.equal(write.method, "POST"); assert.equal(write.contentType, "application/json");
    assert.equal(write.body.dayRateCents, cents); assert.ok(Number.isSafeInteger(write.body.dayRateCents));
    assert.equal(write.body.personId, "rate-person"); assert.equal(write.body.projection, "crew");
    assert.equal(write.body.currency, "USD");
    assert.equal(ui.value("Day rate"), entry, "pending submission must retain the entered amount");
    await ui.respond(0); assert.equal(ui.created.length, 1);
  });
}

for (const entry of ["12,00", "1200oops", "-1"] as const) {
  test(`invalid booking rate ${entry} stays editable with guidance and sends no POST`, () => {
    const ui = mountForm(); ui.change("Day rate", entry); ui.submit();
    assert.equal(ui.writes.length, 0, "invalid amounts must not reach a booking write");
    assert.equal(ui.created.length, 0); assert.equal(ui.cancelCount(), 0);
    assert.equal(ui.value("Day rate"), entry);
    assert.match(ui.rateGuidance(), /\b(?:enter|use|invalid|valid|nonnegative|non-negative|number|amount)\b/i, "the rate field must explain how to correct the amount");
  });
}

test("Standing and both directions of variance display every cent", () => {
  const ui = mountForm();
  const standing = ui.text().includes("Usual rate: $1,200.50 per day");
  ui.change("Day rate", "1200.75"); const over = ui.text().includes("+$0.25 over usual rate");
  ui.change("Day rate", "1200.25"); const under = ui.text().includes("-$0.25 under usual rate");
  assert.deepEqual({ standing, over, under }, { standing: true, over: true, under: true });
  assert.equal(ui.writes.length, 0);
});

test("a refused booking preserves the complete rate draft and retries the same payload", async () => {
  const ui = mountForm();
  ui.change("End date", "2026-10-03"); ui.change("Day rate", "1250.50");
  ui.change("Notes", "Bring the compact kit"); ui.change("Why this rate", "Additional rigging time");
  const draft = ui.snapshot(); ui.submit();
  assert.equal(ui.writes.length, 1); assert.deepEqual(ui.snapshot(), draft);
  await ui.respond(0, 409);
  assert.deepEqual(ui.snapshot(), draft); assert.ok(ui.text().includes("This booking could not be saved."));
  assert.equal(ui.created.length, 0); assert.equal(ui.cancelCount(), 0); assert.equal(ui.submitDisabled(), false);
  ui.submit(); assert.equal(ui.writes.length, 2); assert.deepEqual(ui.writes[1].body, ui.writes[0].body);
  await ui.respond(1); assert.equal(ui.created.length, 1);
});
