import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const tsx = readFileSync(path.join(ROOT, "app/app/production/projects/[id]/ProjectTruthStrip.tsx"), "utf8");

// The "Where It Stands" card sits beside the app nav and the binder tabs, so it
// is far narrower than the window (976px at most). Viewport breakpoints laid
// its eight figures in eight ~90px columns on a wide screen, clipping the risk
// chip and stacking the next decision one word per line. The card and its
// figures size to their own width instead.

test("the card and its figures use container queries, not viewport breakpoints", () => {
  assert.match(tsx, /<section className="@container /);
  assert.match(tsx, /@4xl:grid-cols-\[1\.4fr_2\.1fr\]/);
  assert.match(tsx, /<div className="@container min-w-0">\s*<div className="grid grid-cols-2 gap-3 @md:grid-cols-4 @5xl:grid-cols-8">/);
  assert.doesNotMatch(tsx, /\b(?:lg|xl|2xl):grid-cols/);
});

test("the risk chip stays inside its column", () => {
  assert.match(tsx, /mt-1 inline-flex max-w-full border px-2 py-0\.5/);
});

// The project header squeezed the title and the client/type meta equally, so
// the title truncated ("SPRING SPOT (E...") with room still beside it, and the
// phase chip broke over two lines ("PRE-" / "PRODUCTION").

const header = readFileSync(
  path.join(ROOT, "components/admin/production/project-shell/ProjectShellHeader.tsx"),
  "utf8",
);

test("the header title fills before client and type get any room", () => {
  assert.match(
    header,
    /md:grid md:min-w-0 md:flex-1 md:grid-cols-\[auto_auto_minmax\(0,max-content\)\] md:items-center lg:grid-cols-\[auto_auto_minmax\(0,max-content\)_minmax\(0,1fr\)_auto\]/,
  );
  assert.match(header, /<div className="@container hidden min-w-0 lg:col-start-4 lg:block">/);
  assert.match(header, /@\[6rem\]:block/);
});

test("the phase chip never wraps", () => {
  assert.match(header, /whitespace-nowrap border border-card-border px-2 py-0\.5[^"]*lg:col-start-5/);
});
