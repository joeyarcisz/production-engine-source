/**
 * The project page computed a full command audit that nothing drew.
 *
 * app/app/production/projects/[id]/page.tsx has always run
 * getProjectCommandAudit: readiness, blockers, risks, required decisions,
 * dependency chains, accuracy issues, and handed the result to
 * ProjectDetailClient as `commandAudit`. ProjectDetailClient declared the prop
 * and never destructured it. ProjectTruthStrip, the component that renders
 * exactly those numbers, had zero importers in the whole repository. The donor
 * carries the same dead prop, so this was never a PE regression; it was a wire
 * neither tree ever connected.
 *
 * Two things are pinned here, because the failure had two independent halves
 * and either one alone would have hidden it:
 *
 *  1. The strip is mounted, and mounted with the audit.
 *  2. ProjectDetailClient does not declare props it never reads. That is the
 *     shape that let a whole component sit unrendered for months without a
 *     single warning: TypeScript is perfectly happy to check a prop that
 *     nothing consumes.
 *
 * A rendering test would be better than a source test and is not possible
 * here: the page is an async server component behind tenant scope, and the
 * strip's numbers come from a live audit run. tests/e2e covers the page load.
 * This covers the wire.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

const ROOT = path.resolve(import.meta.dirname, "../..");
const DIR = "app/app/production/projects/[id]";

function read(file: string): string {
  return readFileSync(path.join(ROOT, DIR, file), "utf8");
}

/** Source with block and line comments removed, so prose cannot satisfy a match. */
function code(file: string): string {
  return read(file)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

test("the project page renders the truth strip it pays to compute", () => {
  const page = code("page.tsx");

  assert.match(
    page,
    /import ProjectTruthStrip from "\.\/ProjectTruthStrip"/,
    "page.tsx must import the strip",
  );
  assert.match(
    page,
    /<ProjectTruthStrip/,
    "importing it is not rendering it; the strip must appear in the tree",
  );
  assert.match(
    page,
    /audit=\{commandAudit\}/,
    "the strip must receive the audit the page already ran",
  );

  // The audit is expensive: a cache miss runs the whole evaluation pipeline.
  // If nothing renders it, the right fix is to stop computing it, not to keep
  // paying for it in silence.
  assert.match(
    page,
    /getProjectCommandAudit\(/,
    "the page still runs the audit, which is only defensible because it is drawn",
  );
});

test("the truth strip is handed down as a node, not as an audit object", () => {
  const client = code("ProjectDetailClient.tsx");

  assert.match(
    client,
    /truthStrip: ReactNode/,
    "the client takes the rendered strip, so the audit stays on the server",
  );
  assert.doesNotMatch(
    client,
    /commandAudit/,
    "the dead prop must be gone, not merely unused",
  );
  assert.doesNotMatch(
    client,
    /lastAuditAt/,
    "the dead prop must be gone, not merely unused",
  );
  assert.match(
    client,
    /\{truthStrip\}/,
    "the node must actually be placed in the returned tree",
  );
});

test("ProjectDetailClient declares no prop it does not read", () => {
  const source = read("ProjectDetailClient.tsx");
  const stripped = code("ProjectDetailClient.tsx");

  const shape = source.match(
    /interface ProjectDetailClientProps \{([\s\S]*?)\n\}/,
  );
  assert.ok(shape, "the props interface must be findable to be checked");

  const declared = shape[1]
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .split("\n")
    .map((line) => line.match(/^\s*(\w+)\??:/)?.[1])
    .filter((name): name is string => Boolean(name));

  assert.ok(
    declared.length >= 8,
    `expected the real props interface, parsed ${declared.length} names`,
  );

  const signature = stripped.match(
    /export default function ProjectDetailClient\(\{([\s\S]*?)\}: ProjectDetailClientProps/,
  );
  assert.ok(signature, "the component signature must be findable");

  // A prop can be renamed on the way in (`project: initialProject`), so the
  // left side of the colon is what counts.
  const destructured = new Set(
    signature[1]
      .split(",")
      .map((part) => part.split(":")[0].trim())
      .filter(Boolean),
  );

  const unread = declared.filter((name) => !destructured.has(name));
  assert.deepEqual(
    unread,
    [],
    `these props are declared and never read: ${unread.join(", ")}. Either render them or delete them.`,
  );
});

test("the strip is calibrated for the cream canvas it renders on", () => {
  const strip = read("ProjectTruthStrip.tsx");

  // ProjectDetailClient is on the papered list in
  // tests/platform/workspace-paper-coverage.test.ts, and the strip now renders
  // inside its AdminPaperPage. The paper scope remaps design tokens, so
  // `text-muted` and `bg-card` follow the canvas. Literal Tailwind palette
  // colours do not: `text-red-200` stays near-white and disappears on cream.
  // That is why the paper sweep's own pass over this file (commit 49752138)
  // could not be verified: nothing rendered it.
  assert.doesNotMatch(
    code("ProjectTruthStrip.tsx"),
    /\b(?:text|bg|border)-red-\d{2,3}\b/,
    "raw red palette classes are illegible on paper; use the paper maroon",
  );
  assert.doesNotMatch(
    code("ProjectTruthStrip.tsx"),
    /bg-black\//,
    "a translucent black panel belongs to the dark canvas, not this one",
  );

  // The negative ink is the same maroon lib/paper-chip-colors.ts maps red to,
  // so a conflict flag here and a red status chip elsewhere on the page agree.
  assert.match(
    strip,
    /#7e2f2f/,
    "conflicts and critical risk share the paper maroon",
  );

  const mapper = readFileSync(
    path.join(ROOT, "lib/paper-chip-colors.ts"),
    "utf8",
  );
  assert.match(
    mapper,
    /#7e2f2f/,
    "the maroon must still be the mapper's red, or these two surfaces have drifted",
  );
});
