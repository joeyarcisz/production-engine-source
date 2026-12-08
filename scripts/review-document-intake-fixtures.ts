/**
 * Deterministic regression harness for uploaded-document intake.
 *
 * Run:
 *   npx tsx scripts/review-document-intake-fixtures.ts
 */
import fs from "node:fs";
import path from "node:path";
import {
  analyzeDocumentIntakeText,
  buildDocumentContext,
  type DocumentIntakePayload,
} from "../lib/document-intake";

type Expectation = {
  label: string;
  needle: string;
};

type ReviewResult = {
  label: string;
  status: "pass" | "fail";
  needle: string;
};

const FIXTURE_PATH = path.resolve(
  process.cwd(),
  "fixtures/document-intake/abilene-mural-reveal-shoot-day.txt"
);

const EXPECTATIONS: Expectation[] = [
  {
    label: "call-sheet shape",
    needle:
      "Call-sheet-style brief: treat schedule, logistics, and missing production details as estimating inputs, not just descriptive text.",
  },
  {
    label: "event window is not whole job",
    needle:
      "Do not price only the visible shoot window; carry pre-departure, travel, load-in, media handoff, and wrap logistics into the estimate.",
  },
  {
    label: "out-of-town travel",
    needle:
      "Out-of-town support detected: confirm origin, drive time, lodging, and whether same-day travel is safe before pricing.",
  },
  {
    label: "heat risk",
    needle:
      "Weather exposure: brief indicates 100F/heat; assume exterior heat management, hydration, shade, and fatigue risk.",
  },
  {
    label: "one-take reveal",
    needle:
      "Hero moment: mural reveal is a one-take event beat; protect reveal timing, crowd coverage, and a backup angle.",
  },
  {
    label: "interview signal",
    needle:
      "Interview coverage requested: manager, city dignitary/mayor, or artist references signal audio, release, schedule-buffer, and location-control needs.",
  },
  {
    label: "board audio",
    needle:
      "Board-audio feed: XLR / 1/4-inch adapter and cable readiness is a production assumption; board feed quality and access are risks until confirmed.",
  },
  {
    label: "no dedicated sound mixer",
    needle:
      "Audio risk: no dedicated sound mixer is evident from the brief; do not assume clean PA or interview audio without a line item or explicit zero.",
  },
  {
    label: "drone gate",
    needle:
      "Drone legal/safety gate: FAA/LAANC/B4UFLY, takeoff area, crowd proximity, weather, and client expectation must be confirmed.",
  },
  {
    label: "hospital missing",
    needle:
      "Nearest hospital/urgent care is missing: flag it as a pre-departure logistics check, not an ignorable omission.",
  },
  {
    label: "permit missing",
    needle: "Permit/insurance/COI status is missing for a public exterior event.",
  },
  {
    label: "post add-on",
    needle:
      "Keep post-production as a separate option/add-on unless the brief names edited deliverables.",
  },
  {
    label: "event-support estimate handling",
    needle:
      "Estimate as event support plus travel/logistics, not as a generic upload or generic event-video pass.",
  },
];

function reviewContext(context: string): ReviewResult[] {
  return EXPECTATIONS.map((expectation) => ({
    label: expectation.label,
    needle: expectation.needle,
    status: context.includes(expectation.needle) ? "pass" : "fail",
  }));
}

function printMarkdown({
  fixturePath,
  fixtureText,
  results,
}: {
  fixturePath: string;
  fixtureText: string;
  results: ReviewResult[];
}): void {
  const failures = results.filter((result) => result.status === "fail");
  const analysis = analyzeDocumentIntakeText(fixtureText, path.basename(fixturePath));

  console.log("# Document Intake Fixture Review");
  console.log("");
  console.log(`- Fixture: ${fixturePath}`);
  console.log(`- Checks passed: ${results.length - failures.length}/${results.length}`);
  console.log(`- Failures: ${failures.length}`);
  console.log(
    `- Signal counts: shape ${analysis.documentShape.length}, schedule ${analysis.schedule.length}, scope ${analysis.productionScope.length}, logistics ${analysis.locationLogistics.length}, audio/media ${analysis.audioAndMedia.length}, risks ${analysis.riskFlags.length}, missing ${analysis.missingDetails.length}, handling ${analysis.estimateGuidance.length}`
  );
  console.log("");
  console.log("| Check | Status |");
  console.log("| --- | --- |");
  for (const result of results) {
    console.log(`| ${result.label} | ${result.status} |`);
  }
  if (failures.length > 0) {
    console.log("");
    console.log("## Missing Signals");
    for (const failure of failures) {
      console.log(`- ${failure.label}: ${failure.needle}`);
    }
  }
}

/**
 * Phase 5 pipeline assertions (05 §4.4): manifest fields present, detect
 * BEFORE extract, quarantine degrades to manual review (never silent
 * success). Pure: uses the deterministic detector + an AI-reader spy, so the
 * gate runs with no network, DB, or gateway.
 */
async function reviewIntakePipeline(fixtureText: string): Promise<ReviewResult[]> {
  const { detectContentType } = await import("../lib/intake/content-detector");
  const { extractContent } = await import("../lib/intake/extract");
  const results: ReviewResult[] = [];
  const push = (label: string, pass: boolean, needle: string) =>
    results.push({ label, needle, status: pass ? "pass" : "fail" });

  // 1. Manifest fields present on a real fixture.
  const textBytes = new TextEncoder().encode(fixtureText);
  const manifest = await detectContentType(textBytes, { filename: path.basename(FIXTURE_PATH) });
  const manifestComplete =
    /^[0-9a-f]{64}$/.test(manifest.sha256) &&
    manifest.label.length > 0 &&
    manifest.mime.length > 0 &&
    manifest.score >= 0 &&
    manifest.score <= 1 &&
    (manifest.route === "EXTRACT" || manifest.route === "QUARANTINE") &&
    manifest.detector.length > 0;
  push("manifest fields present", manifestComplete, "sha256 + label + mime + score + route + detector");

  // 2. Detect-before-extract: quarantined bytes NEVER reach an extractor.
  const elfBytes = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 1, 1, 1, 0, 0, 0, 0, 0]);
  const elfManifest = await detectContentType(elfBytes, { filename: "payload.bin" });
  let aiReaderCalled = false;
  const spyReader = async () => {
    aiReaderCalled = true;
    throw new Error("extractor must not run on quarantined content");
  };
  const quarantined = await extractContent({
    bytes: elfBytes,
    manifest: elfManifest,
    filename: "payload.bin",
    aiRead: spyReader,
  });
  push("quarantine routes before extraction", elfManifest.route === "QUARANTINE", "ELF bytes → QUARANTINE");
  push(
    "quarantined content never reaches an extractor",
    !aiReaderCalled && quarantined.converter === "none",
    "no converter ran on quarantined bytes"
  );

  // 3. Quarantine degrades to manual review, never silent success.
  push(
    "quarantine degrades to manual review",
    quarantined.status === "MANUAL_REVIEW" && quarantined.text === null,
    "MANUAL_REVIEW with no fabricated text"
  );

  // 4. Clean text extracts through the named, versioned converter.
  const extracted = await extractContent({
    bytes: textBytes,
    manifest,
    filename: path.basename(FIXTURE_PATH),
    aiRead: spyReader,
  });
  push(
    "clean text extracts with converter provenance",
    extracted.status === "SUCCEEDED" &&
      extracted.converter === "direct_text" &&
      /@v\d+$/.test(extracted.converterVersion) &&
      (extracted.text?.length ?? 0) > 0,
    "SUCCEEDED via direct_text@vN"
  );

  return results;
}

async function main(): Promise<void> {
  const text = fs.readFileSync(FIXTURE_PATH, "utf8");
  const payload: DocumentIntakePayload = {
    fileName: path.basename(FIXTURE_PATH),
    mediaType: "text/plain",
    size: Buffer.byteLength(text),
    sourceMode: "direct_text",
    text,
    warnings: [],
  };
  const context = buildDocumentContext(payload);
  const results = reviewContext(context);
  printMarkdown({ fixturePath: FIXTURE_PATH, fixtureText: text, results });

  const pipelineResults = await reviewIntakePipeline(text);
  console.log("");
  console.log("## Phase 5 Intake Pipeline Checks");
  console.log("");
  console.log("| Check | Status |");
  console.log("| --- | --- |");
  for (const result of pipelineResults) {
    console.log(`| ${result.label} | ${result.status} |`);
  }

  if ([...results, ...pipelineResults].some((result) => result.status === "fail")) {
    process.exitCode = 1;
  }
}

void main();
