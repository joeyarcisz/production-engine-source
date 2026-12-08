import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";

/**
 * sonner's `toast()` writes into a store that only renders where a `<Toaster />`
 * is mounted. With none mounted, every call succeeds, returns an id, throws
 * nothing, and shows the user nothing.
 *
 * That was the state of this codebase: eight files called toast() on save,
 * share, delete and failure, and not one of them ever displayed. A producer
 * clicking Save got no confirmation, and when a save failed they got no error
 * either. Nothing in TypeScript, lint, or the test suite could see it, because
 * every individual call site was correct.
 *
 * So the guard is about REACHABILITY, not about the calls. `<Toaster />` is
 * mounted once, in components/app/AppToaster.tsx, rendered by AppShell, which
 * frames every page under app/app. Anything calling toast() from outside that
 * tree is invisible again, and this fails before it ships.
 *
 * Deliberately not mounted at the root layout: the public marketing pages and
 * the token-gated client documents have no toasts and should not carry the
 * runtime. If a toast is ever genuinely needed out there, mount a second
 * Toaster in that tree and add it to COVERED_TREES with the reason. Widening
 * this list is a decision; silently drifting out of coverage is not.
 */

/** Trees framed by a layout that renders <Toaster />. */
const COVERED_TREES = [
  // app/app/layout.tsx -> AppShell -> AppToaster
  "app/app",
];

const MOUNT_FILE = "components/app/AppToaster.tsx";
const SHELL_FILE = "components/app/AppShell.tsx";

const SEARCH_ROOTS = ["app", "components", "lib"];

/**
 * Only the route tree can be checked for coverage.
 *
 * A file under app/ has exactly one layout chain, so whether a Toaster frames
 * it is a fact. A component under components/ has no fixed mount point: the
 * same form can be rendered by a page inside the shell and by a token-gated
 * public document outside it, and no static rule can say which. Flagging those
 * would make this gate wrong more often than right, and a gate that cries wolf
 * gets deleted, taking the real check with it.
 *
 * So the reachability assertion covers app/ and the duplicate-mount assertion
 * covers everything.
 */
const REACHABILITY_ROOT = "app";
const SKIP_DIRS = new Set(["node_modules", ".next", "__snapshots__"]);

function walk(dir: string): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  const found: string[] = [];
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      found.push(...walk(full));
    } else if (/\.tsx?$/.test(entry)) {
      found.push(full);
    }
  }
  return found;
}

/** Files under `root` that call sonner's toast(), excluding the mount itself. */
function toastCallers(root: string): string[] {
  return walk(root).filter((file) => {
    if (file === MOUNT_FILE) return false;
    const source = readFileSync(file, "utf8");
    return /from\s+"sonner"/.test(source) && /\btoast\s*[.(]/.test(source);
  });
}

test("exactly one Toaster is mounted, and the shell renders it", () => {
  const mount = readFileSync(MOUNT_FILE, "utf8");
  assert.match(
    mount,
    /<Toaster\b/,
    `${MOUNT_FILE} is the designated mount and no longer renders a <Toaster />`,
  );
  assert.match(
    readFileSync(SHELL_FILE, "utf8"),
    /<AppToaster\s*\/>/,
    `${SHELL_FILE} must render <AppToaster />, or every toast() under app/app ` +
      `goes back to being a silent no-op`,
  );

  // A second mount would stack duplicate toasts rather than fail loudly, which
  // is the kind of bug that gets lived with. One mount, one place to style.
  const others = SEARCH_ROOTS.flatMap((root) => walk(root))
    .filter((file) => file !== MOUNT_FILE)
    .filter((file) => /<Toaster\b/.test(readFileSync(file, "utf8")));
  assert.deepEqual(
    others,
    [],
    `<Toaster /> is mounted outside ${MOUNT_FILE}; two mounts render every toast twice`,
  );
});

test("every routed toast() call sits under a tree that mounts the Toaster", () => {
  const callers = toastCallers(REACHABILITY_ROOT);
  assert.ok(
    callers.length > 0,
    "no page or route calls toast() any more; if sonner is genuinely unused, " +
      "remove the dependency and this test rather than leaving a guard over nothing",
  );

  const orphans = callers.filter(
    (file) => !COVERED_TREES.some((tree) => file.startsWith(`${tree}${path.sep}`)),
  );
  assert.deepEqual(
    orphans,
    [],
    `these files call toast() outside every tree that mounts a <Toaster />, so ` +
      `their toasts render nowhere and fail silently: ${orphans.join(", ")}. ` +
      `Either move the call under ${COVERED_TREES.join(", ")}, or mount a Toaster ` +
      `in that tree and add it to COVERED_TREES with the reason.`,
  );
});
