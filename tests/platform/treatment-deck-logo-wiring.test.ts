/**
 * The treatment deck draws the workspace logo, and nothing ever gave it one.
 *
 * cornerLogoUrl is threaded from TreatmentDeck into all eight slide layouts
 * and down to an img in SlideFrame, and ClosingSlide suppresses the small
 * corner mark so it can draw the same logo large and centred above the closing
 * line. That whole design was dead: the only call site that passed the prop at
 * all was the public viewer, and it passed a literal null. Every workspace's
 * client-facing treatment rendered unbranded while every other client-facing
 * document in the product carries the logo through getWorkspaceBrand.
 *
 * Guarded at the source because the failure is wiring, not rendering. A render
 * test would need seeded slides and a loadable image to say the same thing,
 * and would still pass if a later edit reintroduced the hardcoded null on the
 * producer's side only.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (f: string) => readFileSync(path.join(ROOT, f), "utf8");

/** Comments here explain the old null, so assertions must read code only. */
const code = (f: string) =>
  read(f)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

const PUBLIC_VIEWER = "app/treatment/[token]/page.tsx";
const PRODUCER_PAGE = "app/app/production/projects/[id]/treatment/page.tsx";
const BUILDER = "app/app/production/projects/[id]/treatment/TreatmentBuilderClient.tsx";
const PREVIEW = "app/app/production/projects/[id]/treatment/PreviewPane.tsx";

test("the client's treatment is given the workspace logo, not a literal null", () => {
  const src = code(PUBLIC_VIEWER);
  assert.doesNotMatch(
    src,
    /cornerLogoUrl=\{null\}/,
    "the public treatment viewer passes a hardcoded null again, so the client's copy renders unbranded",
  );
  assert.match(
    src,
    /cornerLogoUrl=\{brand\.logoUrl\}/,
    "the public viewer must pass the resolved workspace logo",
  );
  assert.match(
    src,
    /getWorkspaceBrand/,
    "the logo must come from getWorkspaceBrand, which runs it through sanitizeHttpsUrl before it becomes an img src on a public page",
  );
});

test("the producer's preview is given the same logo as the client's copy", () => {
  assert.match(
    code(PRODUCER_PAGE),
    /cornerLogoUrl=\{brand\.logoUrl\}/,
    "the treatment builder page must resolve the logo and hand it down",
  );
  assert.match(
    code(BUILDER),
    /cornerLogoUrl=\{cornerLogoUrl\}/,
    "the builder must forward the logo to the preview pane",
  );
  assert.match(
    code(PREVIEW),
    /cornerLogoUrl=\{cornerLogoUrl\}/,
    "the preview pane must hand the logo to the same TreatmentDeck the client opens",
  );
});

test("the deck still has a logo to draw", () => {
  // If this ever fails the prop was removed, and the two tests above are
  // asserting on wiring that no longer reaches anything.
  assert.match(
    code("components/admin/production/treatment/slides/SlideFrame.tsx"),
    /cornerLogoUrl \?/,
    "SlideFrame no longer renders cornerLogoUrl",
  );
});
