/**
 * A deliverable with no cut yet opened the review room on "Nothing to review
 * yet / Upload the first version", with no way to upload one: the empty state
 * returned before the header, and the team's "Upload version" button lives in
 * the header slot. Seen live on production-engine.com on 2026-09-28.
 *
 * This runs the real ReviewRoom through its load with a small hook runtime and
 * reads the tree it returns for a room with no versions.
 */
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";

const requireHere = createRequire(import.meta.url);

/** useState, useEffect and useRef over slots that persist between renders. */
const HOOKS = `
const h = () => globalThis.__reviewRoomHooks;
export function useState(initial) {
  const s = h(); const i = s.index++;
  if (!(i in s.slots)) s.slots[i] = typeof initial === "function" ? initial() : initial;
  return [s.slots[i], (next) => { s.slots[i] = typeof next === "function" ? next(s.slots[i]) : next; }];
}
export function useRef(initial) {
  const s = h(); const i = s.index++;
  if (!(i in s.slots)) s.slots[i] = { current: initial };
  return s.slots[i];
}
export function useEffect(effect) { h().effects.push(effect); }
`;

async function loadReviewRoom(directory: string) {
  const compiled = await build({
    entryPoints: [resolve("components/review/ReviewRoom.tsx")],
    bundle: true, platform: "node", format: "esm", write: false, jsx: "automatic",
    plugins: [{ name: "review-room-fixture", setup(builder) {
      builder.onResolve({ filter: /^react$/ }, () => ({ path: "react", namespace: "hooks" }));
      builder.onLoad({ filter: /.*/, namespace: "hooks" }, () => ({ contents: HOOKS }));
      builder.onResolve({ filter: /^react\/jsx-runtime$/ }, () => ({ path: requireHere.resolve("react/jsx-runtime"), external: true }));
      builder.onResolve({ filter: /^\.\/(ReviewStage|ReviewNotes)$/ }, (args) => ({ path: args.path, namespace: "children" }));
      builder.onLoad({ filter: /.*/, namespace: "children" }, () => ({
        contents: "export const ReviewStage = () => null; export const ReviewNotes = () => null;" }));
      builder.onResolve({ filter: /\.css$/ }, (args) => ({ path: args.path, namespace: "css" }));
      builder.onLoad({ filter: /.*/, namespace: "css" }, () => ({
        contents: "export default new Proxy({}, { get: (_, key) => String(key) });" }));
    } }],
  });
  const modulePath = join(directory, "ReviewRoom.mjs");
  await writeFile(modulePath, compiled.outputFiles[0].text);
  return (await import(pathToFileURL(modulePath).href)).ReviewRoom as (props: object) => ReactNode;
}

function elements(node: ReactNode): ReactElement<{ children?: ReactNode; className?: string }>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<{ children?: ReactNode }>(node)) return [];
  return [node as ReactElement<{ children?: ReactNode; className?: string }>, ...elements(node.props.children)];
}
function words(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(words).join(" ");
  return isValidElement<{ children?: ReactNode }>(node) ? words(node.props.children) : "";
}

test("a deliverable with no cut still shows the header, so the team can upload the first version", async () => {
  const directory = await mkdtemp(join(tmpdir(), "review-room-empty-"));
  try {
    const ReviewRoom = await loadReviewRoom(directory);
    const payload = { deliverable: { title: "Hero spot 30s" }, versions: [], notes: {} };
    // A settled load, delivered synchronously so the second render sees it.
    const transport = { load: () => ({ then: (done: (r: unknown) => void) => done({ ok: true, value: payload }) }) };
    const headerSlot = createElement("button", { type: "button" }, "Upload version");

    const state = { slots: [] as unknown[], index: 0, effects: [] as (() => void)[] };
    (globalThis as Record<string, unknown>).__reviewRoomHooks = state;
    const render = () => {
      state.index = 0;
      state.effects = [];
      const tree = ReviewRoom({ transport, can: { comment: true, decide: true, internalNotes: true }, headerSlot });
      state.effects.forEach((effect) => effect());
      return tree;
    };

    assert.match(words(render()), /Loading the review/);
    const empty = render();
    const text = words(empty).replace(/\s+/g, " ");
    assert.match(text, /Nothing to review yet/);
    assert.match(text, /Upload version/, "the header slot's upload button is on screen");
    assert.match(text, /Hero spot 30s/, "the deliverable's title heads the room");
    const header = elements(empty).find((el) => el.props.className === "header");
    assert.ok(header && elements(header).some((el) => el === headerSlot), "the slot renders inside the room header");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
