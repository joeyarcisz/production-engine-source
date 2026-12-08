import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { isValidElement, type DependencyList, type EffectCallback, type ReactElement, type ReactNode, type SetStateAction } from "react";
import ts from "typescript";
import type { ShotEntry } from "../../lib/production-types";

const formPath = "app/app/production/projects/[id]/shotlists/[shotListId]/shots/ShotForm.tsx";
// An explicit source snapshot can run the same behavior gate against the
// preserved pre-change form, without replacing any live application file.
const sourceRoot = process.env.PE_SHOT_FORM_TEST_SOURCE_ROOT ?? process.cwd();
const runtimeRequire = createRequire(import.meta.url);
type ShotFormProps = Parameters<typeof import("../../app/app/production/projects/[id]/shotlists/[shotListId]/shots/ShotForm").default>[0];
type FormComponent = (props: ShotFormProps) => ReactElement;
type PreventableEvent = { preventDefault(): void };
type ElementProps = {
  children?: ReactNode;
  id?: string;
  value?: string;
  type?: string;
  role?: string;
  disabled?: boolean;
  href?: string;
  src?: string;
  alt?: string;
  onChange?: (event: { target: { value: string } }) => void;
  onClick?: (event: PreventableEvent) => void | Promise<void>;
  onSubmit?: (event: PreventableEvent) => void | Promise<void>;
  onUpload?: (result: { url: string }) => void;
};
type FormElement = ReactElement<ElementProps>;
type RequestRecord = { url: string; method: string; headers: Headers; body: Record<string, unknown> };
type EffectState = { deps?: DependencyList; cleanup?: () => void };

const listId = "shot-form-list";
const backHref = `/app/production/projects/shot-form-project/shotlists/${listId}`;
const storyboard = "https://media.example.test/storyboard-1a.jpg";
const draft = {
  shotNumber: "1A", size: "CU", movement: "Push In", angle: "Low Angle",
  lens: " 50mm ", frameRate: "24fps", equipment: " Dolly ", lighting: " Softbox ",
  description: "  Instrument panel close-up.  ", notes: "  Keep the display in focus.  ",
};
type Draft = typeof draft;
const expectedPayload = {
  ...draft, lens: "50mm", equipment: "Dolly", lighting: "Softbox",
  description: "Instrument panel close-up.", notes: "Keep the display in focus.", imageUrl: storyboard,
};

function elements(node: ReactNode): FormElement[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<ElementProps>(node)) return [];
  return [node, ...elements(node.props.children)];
}

function textContent(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textContent).join("");
  return isValidElement<ElementProps>(node) ? textContent(node.props.children) : "";
}

function FileUploadSeam() { return null; }

/**
 * Execute the real TSX handlers and JSX. Local hooks retain state between
 * renders; every interaction goes through a rendered control's public props.
 * Only React mounting, router, upload, fetch, and time are supplied here. The
 * shot-number helper and API error handling are the application's real code.
 */
function mountForm(props: Partial<ShotFormProps> = {}) {
  const hookSlots: unknown[] = [];
  let hookIndex = 0;
  let tree: ReactNode;
  let now = 0;
  const timers: Array<{ due: number; callback: () => void }> = [];
  const effects: Array<() => void> = [];
  const replies: Array<() => Promise<Response>> = [];
  const requests: RequestRecord[] = [];
  const pushes: string[] = [];
  let refreshCount = 0;

  function useState<T>(initial: T | (() => T)): [T, (value: SetStateAction<T>) => void] {
    const index = hookIndex++;
    if (!(index in hookSlots)) hookSlots[index] = typeof initial === "function" ? (initial as () => T)() : initial;
    return [hookSlots[index] as T, (value) => {
      hookSlots[index] = typeof value === "function" ? (value as (previous: T) => T)(hookSlots[index] as T) : value;
    }];
  }

  function useRef<T>(initial: T): { current: T } {
    const index = hookIndex++;
    if (!(index in hookSlots)) hookSlots[index] = { current: initial };
    return hookSlots[index] as { current: T };
  }

  function useEffect(effect: EffectCallback, deps?: DependencyList) {
    const index = hookIndex++;
    const previous = hookSlots[index] as EffectState | undefined;
    if (previous?.deps && deps && deps.length === previous.deps.length && deps.every((value, i) => Object.is(value, previous.deps![i]))) return;
    effects.push(() => {
      previous?.cleanup?.();
      const cleanup = effect();
      hookSlots[index] = { deps, cleanup: typeof cleanup === "function" ? cleanup : undefined } satisfies EffectState;
    });
  }

  const fetchSeam: typeof fetch = async (input, init) => {
    assert.equal(typeof init?.body, "string", "the form must send its JSON draft");
    requests.push({
      url: String(input), method: init?.method ?? "GET", headers: new Headers(init?.headers),
      body: JSON.parse(init!.body as string) as Record<string, unknown>,
    });
    const reply = replies.shift();
    assert.ok(reply, "an unexpected network request was attempted");
    return reply();
  };
  const file = path.join(sourceRoot, formPath);
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const exports: { default?: FormComponent } = {};
  const scopedRequire = (id: string): unknown => {
    if (id === "react") return { ...runtimeRequire("react"), useState, useRef, useEffect };
    if (id === "next/navigation") return { useRouter: () => ({ push: (href: string) => pushes.push(href), refresh: () => { refreshCount++; } }) };
    if (id === "next/image") return { __esModule: true, default: "img" };
    if (id === "next/link") return { __esModule: true, default: "a" };
    if (id === "@/components/admin/FileUpload") return { __esModule: true, default: FileUploadSeam };
    if (id.startsWith(".")) return runtimeRequire(path.resolve(path.dirname(file), id));
    return runtimeRequire(id.startsWith("@/") ? path.resolve(id.slice(2)) : id);
  };
  new Function("require", "exports", "fetch", "setTimeout", outputText)(
    scopedRequire, exports, fetchSeam,
    (callback: () => void, delay = 0) => timers.push({ due: now + delay, callback }),
  );
  assert.ok(exports.default, "ShotForm must export its component");
  const component = exports.default;
  const formProps: ShotFormProps = { shotListId: listId, backHref, ...props };

  function render() {
    hookIndex = 0;
    tree = component(formProps);
    for (const effect of effects.splice(0)) effect();
  }
  function one(predicate: (element: FormElement) => boolean): FormElement {
    const matches = elements(tree).filter(predicate);
    assert.equal(matches.length, 1, "expected one matching form control");
    return matches[0];
  }
  function button(label: string): FormElement {
    return one((element) => element.type === "button" && textContent(element) === label);
  }
  async function act(handler: ((event: PreventableEvent) => void | Promise<void>) | undefined) {
    assert.ok(handler, "the rendered control must have a handler");
    const result = handler({ preventDefault() {} });
    render();
    await result;
    render();
  }
  render();

  return {
    requests, pushes,
    refreshes: () => refreshCount,
    respond(status = 201, body: unknown = { shotNumber: "1A" }) {
      replies.push(async () => Response.json(body, { status }));
    },
    failNetwork() { replies.push(async () => { throw new TypeError("Failed to fetch"); }); },
    deferResponse() {
      let resolve!: (response: Response) => void;
      const response = new Promise<Response>((done) => { resolve = done; });
      replies.push(() => response);
      return resolve;
    },
    change(id: keyof Draft, value: string) {
      const control = one((element) => element.props.id === id);
      assert.ok(control.props.onChange);
      control.props.onChange({ target: { value } });
      render();
    },
    upload(url: string) {
      const upload = one((element) => element.type === FileUploadSeam);
      assert.ok(upload.props.onUpload);
      upload.props.onUpload({ url });
      render();
    },
    values(): Draft {
      return Object.fromEntries(Object.keys(draft).map((id) => {
        const value = one((element) => element.props.id === id).props.value;
        assert.equal(typeof value, "string");
        return [id, value];
      })) as Draft;
    },
    images: () => elements(tree).filter((element) => element.type === "img" && element.props.alt === "Storyboard").map((element) => element.props.src),
    alerts: () => elements(tree).filter((element) => element.props.role === "alert").map(textContent),
    statuses: () => elements(tree).filter((element) => element.props.role === "status").map(textContent),
    saving: () => elements(tree).filter((element) => element.type === "button" && textContent(element) === "Saving...").map((element) => element.props.disabled),
    hasAddAnother: () => elements(tree).some((element) => element.type === "button" && textContent(element) === "Save & Add Another"),
    addAnother: () => act(button("Save & Add Another").props.onClick),
    submit: () => act(one((element) => element.type === "form").props.onSubmit),
    advance(milliseconds: number) {
      now += milliseconds;
      for (;;) {
        const index = timers.findIndex((timer) => timer.due <= now);
        if (index < 0) break;
        timers.splice(index, 1)[0].callback();
      }
      render();
    },
  };
}

type FormHarness = ReturnType<typeof mountForm>;

function fillDraft(form: FormHarness) {
  for (const [id, value] of Object.entries(draft)) form.change(id as keyof Draft, value);
  form.upload(storyboard);
}

function assertNextShot(form: FormHarness) {
  assert.deepEqual(form.values(), {
    shotNumber: "1B", size: "", movement: "", angle: "", lens: draft.lens,
    frameRate: draft.frameRate, equipment: draft.equipment, lighting: "", description: "", notes: "",
  });
  assert.deepEqual(form.images(), [], "the storyboard from shot 1A must not carry into shot 1B");
  assert.equal(form.statuses().length, 1);
  assert.match(form.statuses()[0], /Shot 1A saved\./);
  assert.deepEqual(form.alerts(), []);
}

test("Save & Add Another posts once, advances 1A to 1B, and clears the prior storyboard", async () => {
  const form = mountForm();
  fillDraft(form);
  form.respond();
  await form.addAnother();
  assert.equal(form.requests.length, 1);
  assert.equal(form.requests[0].method, "POST");
  assert.equal(form.requests[0].url, `/api/production/shotlists/${listId}/shots`);
  assert.equal(form.requests[0].headers.get("content-type"), "application/json");
  assert.deepEqual(form.requests[0].body, expectedPayload);
  assertNextShot(form);
  assert.deepEqual(form.pushes, []);
  assert.equal(form.refreshes(), 1);
});

test("the saved-shot confirmation persists while the next draft is entered", async () => {
  const form = mountForm();
  fillDraft(form);
  form.respond();
  await form.addAnother();
  const status = form.statuses();
  assert.equal(status.length, 1);
  form.change("description", "Next angle");
  form.advance(10_000);
  assert.deepEqual(form.statuses(), status);
  assert.equal(form.values().description, "Next angle");
  assert.equal(form.requests.length, 1);
  assert.deepEqual(form.pushes, []);
});

for (const action of ["addAnother", "submit"] as const) {
  for (const failure of ["409", "500", "network"] as const) {
    test(`${action}: ${failure} preserves every field and storyboard, then retry saves`, async () => {
      const form = mountForm();
      fillDraft(form);
      if (failure === "network") form.failNetwork();
      else form.respond(Number(failure), { error: failure === "409" ? "Project is closed. Reopen it to add a shot." : "The shot could not be saved. Try again." });
      await form[action]();
      assert.equal(form.requests.length, 1);
      assert.deepEqual(form.requests[0].body, expectedPayload);
      assert.deepEqual(form.values(), draft);
      assert.deepEqual(form.images(), [storyboard]);
      assert.deepEqual(form.statuses(), []);
      assert.equal(form.alerts().length, 1);
      assert.match(form.alerts()[0], failure === "409" ? /Project is closed\. Reopen it/ : /could not be saved\. Try again\./);
      assert.doesNotMatch(form.alerts()[0], /TypeError|Failed to fetch/);
      assert.deepEqual(form.pushes, []);
      assert.equal(form.refreshes(), 0);
      assert.deepEqual(form.saving(), []);

      form.respond();
      await form[action]();
      assert.equal(form.requests.length, 2);
      assert.deepEqual(form.requests[1].body, expectedPayload, "retry must send the retained draft unchanged");
      assert.deepEqual(form.alerts(), []);
      assert.equal(form.refreshes(), 1);
      if (action === "addAnother") {
        assertNextShot(form);
        assert.deepEqual(form.pushes, []);
      } else {
        assert.deepEqual(form.pushes, [backHref]);
      }
    });
  }
}

test("Save & Return waits for the POST receipt before navigating to the owning list", async () => {
  const form = mountForm();
  fillDraft(form);
  const resolve = form.deferResponse();
  const saving = form.submit();
  assert.equal(form.requests.length, 1);
  assert.equal(form.requests[0].method, "POST");
  assert.equal(form.requests[0].url, `/api/production/shotlists/${listId}/shots`);
  assert.deepEqual(form.requests[0].body, expectedPayload);
  assert.deepEqual(form.saving(), [true, true]);
  assert.deepEqual(form.pushes, []);
  assert.equal(form.refreshes(), 0);
  resolve(Response.json({ shotNumber: "1A" }, { status: 201 }));
  await saving;
  assert.deepEqual(form.pushes, [backHref]);
  assert.equal(form.refreshes(), 1);
});

test("editing sends PATCH to the exact list and shot, preserving the existing storyboard", async () => {
  const shot: ShotEntry = {
    ...draft, id: "shot-1a", imageUrl: storyboard, completed: false, ingestStatus: "NOT_RECEIVED",
    sourceLabel: null, fileCount: null, missingMedia: false, ingestNotes: null,
    ingestedAt: null, taggedAt: null, deliveredAt: null, sortOrder: 0,
    estimatedDuration: null, locationId: null, blockingNotes: null,
    cameraPlacement: null, lightingPlotNotes: null,
  };
  const form = mountForm({ shot });
  assert.equal(form.hasAddAnother(), false);
  form.change("description", "  Revised close-up.  ");
  form.respond(200);
  await form.submit();
  assert.equal(form.requests.length, 1);
  assert.equal(form.requests[0].method, "PATCH");
  assert.equal(form.requests[0].url, `/api/production/shotlists/${listId}/shots/${shot.id}`);
  assert.deepEqual(form.requests[0].body, { ...expectedPayload, description: "Revised close-up." });
  assert.deepEqual(form.pushes, [backHref]);
  assert.equal(form.refreshes(), 1);
});

test("a failed subsequent save clears the previous success and keeps the new draft", async () => {
  const form = mountForm();
  fillDraft(form);
  form.respond();
  await form.addAnother();
  assert.equal(form.statuses().length, 1);
  form.change("description", "Second angle");
  const nextImage = "https://media.example.test/storyboard-1b.jpg";
  form.upload(nextImage);
  const nextDraft = form.values();
  form.respond(500, { error: "The shot could not be saved. Try again." });
  await form.addAnother();
  assert.deepEqual(form.statuses(), []);
  assert.equal(form.alerts().length, 1);
  assert.deepEqual(form.values(), nextDraft);
  assert.deepEqual(form.images(), [nextImage]);
  assert.deepEqual(form.pushes, []);
  assert.equal(form.refreshes(), 1, "a failed second request must not refresh the list");
});
