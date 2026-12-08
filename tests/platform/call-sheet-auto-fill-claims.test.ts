/**
 * Structural guard against the defect class "the caption promises a fill
 * nothing performs".
 *
 * The call sheet editor captioned Sunrise and Sunset "auto from weather".
 * The only weather sync, POST /api/production/callsheets/[id]/weather, wrote
 * six weather columns and weatherFetchedAt and never touched either sun
 * column. The sibling fields DID populate, so the caption was credible: a
 * producer ran the sync, watched the forecast land, and printed a safety
 * document with no light times on it.
 *
 * The rule this enforces: an EDITABLE FIELD in the call sheet editor whose
 * caption claims it fills itself must have a server-side writer for its
 * column, and that writer must be reachable from the UI. A read-only derived
 * display is out of scope on purpose. It has no stored column to promise, and
 * what it shows is computed in front of the reader.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const EDITOR = "app/app/production/projects/[id]/callsheets/[callSheetId]/CallSheetEditorExtras.tsx";

/**
 * A field cell in this editor is a <label> followed by its control and its
 * caption, so labels are the cell boundary. Within one cell, an input id
 * names the field and any caption matching the auto vocabulary is that
 * field's claim.
 */
const AUTO_CLAIM = /\bauto(?:matic|matically)?\b/i;
const INPUT_ID = /id="call-sheet-editor-extras-([a-z0-9-]+)"/;
/** Rendered prose only. Anything with a brace, quote or operator is code. */
const PROSE = /^[A-Za-z0-9 ,.'-]+$/;

function extractAutoClaims(source: string): Array<{ field: string; claim: string }> {
  const cells = source.split(/<label\b/);
  const found: Array<{ field: string; claim: string }> = [];
  for (const cell of cells) {
    const id = cell.match(INPUT_ID);
    if (!id) continue; // read-only display, no stored column to promise
    // Only text a reader sees, never the id/className attributes.
    const captions = cell.match(/>[^<>{}]*</g) ?? [];
    for (const raw of captions) {
      const text = raw.slice(1, -1).replace(/\s+/g, " ").trim();
      if (!text || !PROSE.test(text) || !AUTO_CLAIM.test(text)) continue;
      found.push({ field: id[1], claim: text });
    }
  }
  return found;
}

/**
 * Registered claims. A field here promises an automatic fill, so the writer
 * must exist and the UI must be able to reach it.
 */
const REGISTERED: Record<
  string,
  { column: string; writers: string[]; callerLiteral: string }
> = {
  sunrise: {
    column: "sunrise",
    writers: [
      "app/api/production/callsheets/[id]/weather/sun/route.ts",
      "app/api/production/callsheets/[id]/weather/route.ts",
    ],
    callerLiteral: "/weather/sun",
  },
  sunset: {
    column: "sunset",
    writers: [
      "app/api/production/callsheets/[id]/weather/sun/route.ts",
      "app/api/production/callsheets/[id]/weather/route.ts",
    ],
    callerLiteral: "/weather/sun",
  },
};

/* ── The extractor has to work, or the guard below proves nothing ── */

test("the claim extractor catches the exact caption that shipped broken", () => {
  // Verbatim from the pre-fix editor, both cells.
  const shipped = `
          <div className="px-4 py-3.5 border-b md:border-b-0 md:border-r border-card-border">
            <label htmlFor="call-sheet-editor-extras-sunrise" className="text-[9px]">Sunrise</label>
            <input id="call-sheet-editor-extras-sunrise" type="time" value={form.sunrise} />
            <div className="font-mono text-[9px] text-[#2f6b7a] mt-0.5">auto from weather</div>
          </div>
          <div className="px-4 py-3.5 border-b md:border-b-0 md:border-r border-card-border">
            <label htmlFor="call-sheet-editor-extras-sunset" className="text-[9px]">Sunset</label>
            <input id="call-sheet-editor-extras-sunset" type="time" value={form.sunset} />
            <div className="font-mono text-[9px] text-[#2f6b7a] mt-0.5">auto from weather</div>
          </div>`;
  const claims = extractAutoClaims(shipped);
  assert.deepEqual(
    claims.map((c) => c.field).sort(),
    ["sunrise", "sunset"],
    "the guard cannot regress-proof a caption it fails to see",
  );
  assert.equal(claims[0].claim, "auto from weather");
});

test("the claim extractor ignores a read-only derived display", () => {
  // Section 01's Day of Shoot. No input, no stored column, nothing promised.
  const derived = `
        <div className="flex flex-col gap-1 min-w-0">
          <label className="text-[9px]">Day of Shoot</label>
          <div className="bg-black/60 text-sm px-3 py-2">{dayLabel}</div>
          <span className="font-mono text-[10px]">Auto from the project shoot days</span>
        </div>`;
  assert.deepEqual(extractAutoClaims(derived), []);
});

/* ── The live guard ── */

test("every automatic-fill claim in the call sheet editor is registered", () => {
  const source = readFileSync(path.join(ROOT, EDITOR), "utf8");
  for (const { field, claim } of extractAutoClaims(source)) {
    assert.ok(
      REGISTERED[field],
      `${EDITOR} captions "${field}" as "${claim}" but no writer is registered for it. ` +
        `Either wire a writer and register it here, or say what is true about the field.`,
    );
  }
});

test("the sunrise and sunset captions no longer promise a weather sync that never wrote them", () => {
  const source = readFileSync(path.join(ROOT, EDITOR), "utf8");
  assert.equal(
    source.includes("auto from weather"),
    false,
    "the caption that misled producers into printing blank light times is back",
  );
});

for (const [field, spec] of Object.entries(REGISTERED)) {
  test(`a server-side writer for ${spec.column} exists and persists it`, () => {
    for (const writer of spec.writers) {
      const file = path.join(ROOT, writer);
      assert.ok(existsSync(file), `${writer} is missing, so ${field} has no writer`);
      const src = readFileSync(file, "utf8");
      assert.match(
        src,
        /prisma\.callSheet\.update\(/,
        `${writer} never updates a call sheet`,
      );
      assert.match(
        src,
        new RegExp(`\\b${spec.column}\\b`),
        `${writer} does not name ${spec.column}`,
      );
    }
  });

  test(`the ${spec.column} writer is reachable from the editor UI`, () => {
    // weather-resolve.ts was a complete, correct, keyless resolver with zero
    // importers for the life of the defect. A writer nothing calls is the
    // same blank field to a crew.
    const source = readFileSync(path.join(ROOT, EDITOR), "utf8");
    assert.ok(
      source.includes(spec.callerLiteral),
      `nothing in ${EDITOR} calls ${spec.callerLiteral}, so ${field} still cannot fill itself`,
    );
  });
}

test("the Tomorrow.io weather sync fills the sun times alongside the forecast", () => {
  // The failure mode was proximity: the producer runs one sync, sees the
  // weather block populate, and reads the sun times as handled.
  const src = readFileSync(
    path.join(ROOT, "app/api/production/callsheets/[id]/weather/route.ts"),
    "utf8",
  );
  assert.match(src, /resolveCallSheetSunTimes/);
  assert.match(
    src,
    /sunrise: true/,
    "the sync must return the sun times it wrote",
  );
});

test("the sun times fill without a Tomorrow.io key", () => {
  // Most workspaces have no TOMORROW_IO_API_KEY. The keyed weather block is
  // allowed to degrade; a crew's light times are not.
  const resolver = readFileSync(
    path.join(ROOT, "lib/production-intelligence/weather-resolve.ts"),
    "utf8",
  );
  assert.match(resolver, /api\.open-meteo\.com/);
  assert.equal(
    /TOMORROW_IO/.test(resolver),
    false,
    "the sun resolver must not depend on the paid weather key",
  );

  const sunRoute = readFileSync(
    path.join(ROOT, "app/api/production/callsheets/[id]/weather/sun/route.ts"),
    "utf8",
  );
  assert.equal(
    /from "@\/lib\/weather\/tomorrow-io"|process\.env\.TOMORROW_IO/.test(sunRoute),
    false,
    "the sun route must not depend on the keyed provider",
  );

  const syncRoute = readFileSync(
    path.join(ROOT, "app/api/production/callsheets/[id]/weather/route.ts"),
    "utf8",
  );
  // The sun fill has to be resolved before the no_key early return, or a
  // keyless workspace silently gets nothing.
  const sunAt = syncRoute.indexOf("resolveCallSheetSunTimes(callSheet)");
  const bailAt = syncRoute.indexOf("if (!result.ok)");
  assert.ok(sunAt > -1 && bailAt > -1);
  assert.ok(
    sunAt < bailAt,
    "the sun fill must run before the Tomorrow.io failure returns",
  );
});
