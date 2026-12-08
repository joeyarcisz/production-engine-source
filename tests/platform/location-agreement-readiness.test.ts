import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  hasLocationAgreementFile,
  hasSignedLocationAgreement,
  locationAgreementOnFile,
} from "@/lib/production-intelligence/location-agreement";

/**
 * Four surfaces asked "is a location agreement on file?" and all four answered
 * by searching uploaded project files for a RELEASE_LOCATION category or a
 * filename matching /location.*agreement/i. None looked at LocationAgreement,
 * which is the model the Locations tab writes when a producer records an
 * agreement against a location and marks it Signed.
 *
 * So the product had two answers to one question, and the wrong one was
 * blocking. A producer who used the Locations tab as designed never cleared
 * the shoot phase gate and carried "Location agreement is not on file yet"
 * into the shoot. Anyone who dragged in a file called "location agreement
 * DRAFT do not use.pdf" cleared both.
 *
 * The gate and the blocker board were fixed first. The dependency chain and
 * the automation drafts kept their own copy, so the same producer still got a
 * blocked location chain and a standing "Generate Location Agreement
 * Checklist" draft for paperwork they had already recorded. All four ask the
 * shared predicate now.
 */

const GATE = "lib/production-intelligence/phase-gates/evaluate-phase-gate.ts";
const BLOCKERS = "lib/production-intelligence/blockers/evaluate-project-blockers.ts";
const CHAINS = "lib/production-intelligence/dependencies/evaluate-dependency-chains.ts";
const AUTOMATIONS = "lib/production-intelligence/automations/evaluate-automation-drafts.ts";
/** Source with comments removed, for assertions about what the code does. */
const code = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");

type Agreement = { id: string; fileName: string; status: string };

const withLocation = (agreements: Agreement[]) => ({
  projectLocations: [
    {
      id: "pl_1",
      role: null,
      status: "booked",
      location: {
        id: "loc_1",
        name: "Warehouse 12",
        address: null,
        city: null,
        state: null,
        status: "available",
        agreements,
      },
    },
  ],
});

const withFiles = (files: Array<{ category: string; fileName: string }>) => ({
  files: files.map((file, index) => ({
    ...file,
    id: `f_${index}`,
    blobUrl: `https://blob.test/${index}`,
    castMemberId: null,
  })),
});

test("a signed agreement on the location satisfies it", () => {
  assert.equal(
    hasSignedLocationAgreement(
      withLocation([{ id: "a1", fileName: "Warehouse 12 Location Agreement", status: "SIGNED" }]),
    ),
    true,
  );
  // Drafted and sent are not signed. This is the whole point of the status.
  for (const status of ["DRAFT", "SENT"]) {
    assert.equal(
      hasSignedLocationAgreement(withLocation([{ id: "a1", fileName: "x", status }])),
      false,
      status,
    );
  }
  assert.equal(hasSignedLocationAgreement(withLocation([])), false);
  assert.equal(hasSignedLocationAgreement({ projectLocations: [] }), false);
});

test("status casing from the database cannot change the answer", () => {
  // The status route now rejects anything outside DRAFT/SENT/SIGNED, but
  // rows predating that check can hold any casing, and the loader uppercases.
  // A row written as "signed" must not read as unsigned.
  assert.equal(
    hasSignedLocationAgreement(withLocation([{ id: "a1", fileName: "x", status: "signed" }])),
    true,
  );
  assert.equal(
    hasSignedLocationAgreement(withLocation([{ id: "a1", fileName: "x", status: "Signed" }])),
    true,
  );
});

test("one signed agreement among several counts", () => {
  assert.equal(
    hasSignedLocationAgreement(
      withLocation([
        { id: "a1", fileName: "First pass", status: "DRAFT" },
        { id: "a2", fileName: "Executed", status: "SIGNED" },
      ]),
    ),
    true,
  );
});

test("the uploaded-file route still satisfies it", () => {
  // Workspaces have cleared this gate that way since before the Locations tab
  // existed. Taking it away would tell them their paperwork disappeared.
  assert.equal(
    hasLocationAgreementFile(withFiles([{ category: "RELEASE_LOCATION", fileName: "scan.pdf" }])),
    true,
  );
  assert.equal(
    hasLocationAgreementFile(withFiles([{ category: "OTHER", fileName: "Location Agreement.pdf" }])),
    true,
  );
  assert.equal(
    hasLocationAgreementFile(withFiles([{ category: "OTHER", fileName: "callsheet.pdf" }])),
    false,
  );
  assert.equal(hasLocationAgreementFile({ files: [] }), false);
});

test("either route clears the requirement, and neither leaves it cleared", () => {
  const noFiles = { files: [] as ReturnType<typeof withFiles>["files"] };
  const noLocations = { projectLocations: [] as ReturnType<typeof withLocation>["projectLocations"] };

  assert.equal(
    locationAgreementOnFile({
      ...withLocation([{ id: "a1", fileName: "x", status: "SIGNED" }]),
      ...noFiles,
    }),
    true,
    "the model alone is enough",
  );
  assert.equal(
    locationAgreementOnFile({
      ...noLocations,
      ...withFiles([{ category: "RELEASE_LOCATION", fileName: "scan.pdf" }]),
    }),
    true,
    "the file alone is enough",
  );
  assert.equal(
    locationAgreementOnFile({
      ...withLocation([{ id: "a1", fileName: "x", status: "DRAFT" }]),
      ...noFiles,
    }),
    false,
    "an unsigned draft is not an agreement",
  );
});

test("every surface asks the shared predicate, not its own copy", () => {
  for (const path of [GATE, BLOCKERS, CHAINS, AUTOMATIONS]) {
    const source = code(path);
    assert.match(source, /locationAgreementOnFile\(state\)/, path);
    // The duplicated inline test is what let the two answers drift apart. The
    // wrap gate's separate "contracts stored" requirement legitimately reads
    // RELEASE_LOCATION, so the ban is on this exact shape, not the constant.
    assert.doesNotMatch(source, /file\.category === "RELEASE_LOCATION"/, path);
    assert.doesNotMatch(source, /\/location\.\*agreement\/i\.test/, path);
  }
});

test("each call site reads the predicate the right way round", () => {
  // An inverted port is the one way a shared predicate still gives four
  // answers, and it reads fine in a diff.
  assert.match(
    code(CHAINS),
    /const hasLocationAgreement = locationAgreementOnFile\(state\);/,
  );
  // The draft exists to chase missing paperwork, so this one is negated.
  assert.match(
    code(AUTOMATIONS),
    /state\.projectLocations\.length > 0 && !locationAgreementOnFile\(state\)/,
  );
});

test("the producer is pointed at the surface that records the agreement", () => {
  const gate = code(GATE);
  assert.match(gate, /"project_location", "Location agreement", undefined, "locations"/);
  // Files stays offered, because uploading still satisfies it.
  assert.match(gate, /"project_file", "Location agreement", undefined, "files"/);
  const blockers = readFileSync(BLOCKERS, "utf8");
  assert.match(blockers, /Mark one Signed on the location, or upload the paperwork to Files/);
});

test("the loader actually supplies the agreements the predicate reads", () => {
  // A predicate reading a field nothing populates is the same defect wearing a
  // different hat: it would answer false forever and look correct in review.
  const loader = code("lib/production-intelligence/load-project-command-state.ts");
  assert.match(loader, /agreements: \{ select: \{ id: true, status: true, fileName: true \} \}/);
  assert.match(loader, /agreements: row\.location\.agreements\.map/);
  assert.match(loader, /status: agreement\.status\.toUpperCase\(\)/);
  const types = code("lib/production-intelligence/types.ts");
  assert.match(types, /agreements: Array<\{ id: string; fileName: string; status: string \}>/);
});
