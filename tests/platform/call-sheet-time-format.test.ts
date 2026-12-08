/**
 * Guard against the defect class "the editor and the printed sheet disagree
 * about what time it is".
 *
 * Time-of-day columns are free-form strings and stored rows hold two shapes:
 * 24-hour "07:00" from an <input type="time">, and a printable label
 * "7:00 AM" from the example seed and the sun-time resolver. A time input
 * renders NOTHING for a value it cannot parse as "HH:mm", so a stored label
 * showed a producer an empty --:-- on the call time field, the single most
 * important field on a call sheet, while the crew's PDF printed 7:00 AM.
 *
 * PR #213 fixed Sunrise and Sunset and left the rest, naming call time and
 * wrap time in its own limits. This locks the whole class down.
 *
 * Three checks, because there are three ways it drifts back:
 *
 * 1. Per field: every <input type="time"> in the call sheet editors must feed
 *    its value through toTimeInputValue. A new field added raw fails here.
 * 2. One copy: the conversion lives in lib/time-of-day and nowhere else. Six
 *    near-identical private copies is how the behavior forked in the first
 *    place, and they HAD forked: some parsed "7:00 p.m." and some did not.
 * 3. Per column: what the editor shows and what the PDF prints must be the
 *    same time, for every stored shape, given the formatter that column's
 *    print layer actually applies.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { toClockLabel, toTimeInputValue } from "../../lib/time-of-day";
import { formatTime } from "../../lib/printable-helpers";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

/** Every editor that binds a stored time column to an <input type="time">. */
const EDITORS = [
  "app/app/production/projects/[id]/callsheets/[callSheetId]/CallSheetEditorExtras.tsx",
  "app/app/production/projects/[id]/callsheets/[callSheetId]/CallSheetDetailClient.tsx",
  "app/app/production/projects/[id]/callsheets/new/NewCallSheetForm.tsx",
  "app/app/production/projects/[id]/talent-callsheets/[talentCallSheetId]/TalentCallSheetDetailClient.tsx",
  "app/app/production/projects/[id]/talent-callsheets/new/NewTalentCallSheetForm.tsx",
  "app/app/production/projects/[id]/schedule/[scheduleDayId]/ScheduleDayDetailClient.tsx",
];

/** Reads `value={...}` out of one JSX element, tracking brace depth. */
function readValueProp(element: string): string | null {
  const at = element.indexOf("value={");
  if (at === -1) return null;
  let depth = 0;
  for (let i = at + "value=".length; i < element.length; i++) {
    if (element[i] === "{") depth++;
    else if (element[i] === "}") {
      depth--;
      if (depth === 0) return element.slice(at + "value={".length, i).trim();
    }
  }
  return null;
}

/** Every <input type="time"> in a file, with the expression it displays. */
function timeInputs(source: string): Array<{ value: string; element: string }> {
  const found: Array<{ value: string; element: string }> = [];
  for (const chunk of source.split("<input").slice(1)) {
    const end = chunk.indexOf("/>");
    const element = end === -1 ? chunk : chunk.slice(0, end);
    if (!/type="time"/.test(element)) continue;
    const value = readValueProp(element);
    if (value !== null) found.push({ value, element });
  }
  return found;
}

test("every time input in the call sheet editors converts what it displays", () => {
  const offenders: string[] = [];
  for (const rel of EDITORS) {
    const source = read(rel);
    const inputs = timeInputs(source);
    assert.ok(inputs.length > 0, `${rel}: no type="time" inputs found, the scan broke`);

    for (const { value } of inputs) {
      // Wrapped right at the binding.
      if (value.includes("toTimeInputValue(")) continue;

      // Or held in state that was seeded through the conversion. The state key
      // is the last path segment: `editData.wrapTime` -> `wrapTime`.
      const key = value.split(".").pop()!.trim();
      if (!/^[A-Za-z_$][\w$]*$/.test(key)) {
        offenders.push(`${rel}: value={${value}} is not a plain state read`);
        continue;
      }
      const Key = key[0].toUpperCase() + key.slice(1);
      const seeded =
        new RegExp(`\\b${key}:\\s*toTimeInputValue\\(`).test(source) ||
        new RegExp(`\\bset${Key}\\(\\s*toTimeInputValue\\(`).test(source) ||
        new RegExp(`\\[\\s*${key}\\s*,[^\\]]*\\]\\s*=\\s*useState\\(\\s*toTimeInputValue\\(`).test(source);
      if (!seeded) offenders.push(`${rel}: value={${value}} never passes through toTimeInputValue`);
    }

    assert.ok(
      source.includes('from "@/lib/time-of-day"'),
      `${rel}: has time inputs but does not import the shared conversion`,
    );
  }
  assert.deepEqual(
    offenders,
    [],
    `A type="time" input renders nothing for a stored "7:00 AM". These display blank:\n  ${offenders.join("\n  ")}`,
  );
});

test("the conversion has exactly one definition", () => {
  // The private copies had already forked: four parsed "7:00 PM" only in the
  // (AM|PM) spelling, PR #213's parsed "7:00 p.m." and rejected "0:30 AM".
  const owner = "lib/time-of-day.ts";
  const source = read(owner);
  assert.match(source, /export function toTimeInputValue\(/);
  assert.match(source, /export function toClockLabel\(/);

  for (const rel of EDITORS) {
    const editor = read(rel);
    assert.ok(
      !/function\s+(normalizeTimeValue|toTimeInputValue|toClockLabel)\s*\(/.test(editor),
      `${rel} defines a private time converter. Import it from @/${owner} instead.`,
    );
  }
});

/** Every .ts/.tsx under app/ and components/. */
function sourceFiles(ext: RegExp): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(path.join(ROOT, dir))) {
      if (entry === "node_modules" || entry === ".next" || entry === ".git") continue;
      const rel = path.join(dir, entry);
      if (statSync(path.join(ROOT, rel)).isDirectory()) walk(rel);
      else if (ext.test(rel)) out.push(rel);
    }
  };
  walk("app");
  walk("components");
  return out;
}

test("only one function turns a stored time into something a person reads", () => {
  // formatTime had been copied into nine files. Two copies were broken:
  // ShootDayScheduleEditor's rendered "6:30 PM" as "6:30 PM AM", and
  // ProductionBook's was `return t || ""`, a stub that printed 07:00 to a
  // client-facing book. A copy is how a formatter stops matching the PDF.
  const offenders: string[] = [];
  for (const rel of sourceFiles(/\.tsx?$/)) {
    const source = read(rel);
    const local = source.match(/function\s+(formatTime\w*|formatClock\w*)\s*\(/g) ?? [];
    for (const decl of local) {
      // Timestamp/date helpers are a different job and stay local.
      if (/formatTimestamp|formatTimeOfDay/.test(decl)) continue;
      offenders.push(`${rel}: ${decl.trim()}`);
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `Time formatting belongs to lib/printable-helpers.formatTime, the one the PDF uses:\n  ${offenders.join("\n  ")}`,
  );
});

test("every surface that displays a stored time formats it", () => {
  // A raw render puts the stored string on screen, so a row holding "07:00"
  // reads as military time in the app while the PDF prints 7:00 AM for the
  // same field. Only RENDERED positions are checked: `{x.callTime}` as a JSX
  // child and `${x.callTime}` in a template literal. An attribute
  // (`value={...}`), a truthiness guard, and a prop pass-through are not
  // renders, and editable time fields are covered by the per-field test above.
  const COLUMN_NAMES = [
    ...COLUMNS.map((c) => c.column as string),
    "startTime",
    "endTime",
    "lunchTime",
  ].join("|");
  const asChild = new RegExp(`(^|[^=\\w])\\{[^{}]*\\.(${COLUMN_NAMES})\\b[^{}]*\\}`);
  const inTemplate = new RegExp(`\\$\\{[^{}]*\\.(${COLUMN_NAMES})\\b[^{}]*\\}`);
  const formatted = /formatTime\(|toTimeInputValue\(|toClockLabel\(/;

  const offenders: string[] = [];
  for (const rel of sourceFiles(/\.tsx$/)) {
    read(rel).split("\n").forEach((line, i) => {
      const text = line.trim();
      if (text.startsWith("//") || text.startsWith("*") || text.startsWith("/*")) return;
      if (!asChild.test(line) && !inTemplate.test(line)) return;
      if (formatted.test(line)) return;
      // Guards, fallback chains, ternaries, queries and type declarations.
      if (/&&|\?\?|\?\s|orderBy|:\s*(string|Date)/.test(line)) return;
      offenders.push(`${rel}:${i + 1}: ${text.slice(0, 100)}`);
    });
  }
  assert.deepEqual(
    offenders,
    [],
    `These render a stored time raw, so the app disagrees with the printed sheet:\n  ${offenders.join("\n  ")}`,
  );
});

/**
 * Storage shape per column, decided by what that column's print layer does.
 *
 * `printsVerbatim` columns are rendered with no formatter, so the editor has
 * to store the crew-facing label. Everything else prints through formatTime,
 * which turns "07:00" into 7:00 AM, so the editor stores the input's own
 * 24-hour value. That shape is also what the database sorts on.
 */
const COLUMNS = [
  { column: "callTime", printFile: "lib/call-sheet-print.tsx", printsVerbatim: false },
  { column: "wrapTime", printFile: "lib/call-sheet-print.tsx", printsVerbatim: false },
  { column: "sunrise", printFile: "lib/call-sheet-print.tsx", printsVerbatim: true },
  { column: "sunset", printFile: "lib/call-sheet-print.tsx", printsVerbatim: true },
  { column: "generalCallTime", printFile: "lib/talent-call-sheet-print.tsx", printsVerbatim: false },
  { column: "hmuTime", printFile: "lib/talent-call-sheet-print.tsx", printsVerbatim: false },
  { column: "wardrobeTime", printFile: "lib/talent-call-sheet-print.tsx", printsVerbatim: false },
  { column: "onSetTime", printFile: "lib/talent-call-sheet-print.tsx", printsVerbatim: false },
] as const;

const MINUTES = [0, 1, 59, 60, 419, 420, 719, 720, 721, 780, 1080, 1110, 1439];
const hhmm = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const label = (m: number) => {
  const h = Math.floor(m / 60);
  return `${h % 12 || 12}:${String(m % 60).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
};

test("the print layer still applies the formatter each column is stored for", () => {
  for (const { column, printFile, printsVerbatim } of COLUMNS) {
    const source = read(printFile);
    const wrapped = new RegExp(`formatTime\\([A-Za-z_$][\\w$]*\\.${column}\\b`).test(source);
    assert.equal(
      wrapped,
      !printsVerbatim,
      printsVerbatim
        ? `${printFile} now runs ${column} through formatTime. The editor stores it as a clock label because this column printed verbatim; it should store the 24-hour value instead.`
        : `${printFile} no longer runs ${column} through formatTime. The editor stores the 24-hour value for this column, so the crew would now read military time.`,
    );
  }
});

test("what the editor displays and what the PDF prints are the same time", () => {
  for (const { column, printsVerbatim } of COLUMNS) {
    const store = printsVerbatim ? toClockLabel : toTimeInputValue;
    const print = (stored: string) => (printsVerbatim ? stored : formatTime(stored) ?? "");

    for (const m of MINUTES) {
      // A row written by this editor, and the two shapes already in the wild.
      for (const stored of [store(hhmm(m)), hhmm(m), label(m)]) {
        const displayed = toTimeInputValue(stored);
        assert.equal(
          displayed,
          hhmm(m),
          `${column}: stored ${JSON.stringify(stored)} shows ${JSON.stringify(displayed)} in the editor, not ${hhmm(m)}`,
        );
        assert.equal(
          toClockLabel(displayed),
          toClockLabel(print(stored)),
          `${column}: editor shows ${JSON.stringify(displayed)} but the sheet prints ${JSON.stringify(print(stored))}`,
        );
      }

      // The crew never reads military time off a printed page.
      assert.equal(
        print(store(hhmm(m))),
        label(m),
        `${column}: a producer entering ${hhmm(m)} prints ${JSON.stringify(print(store(hhmm(m))))} to the crew`,
      );
    }
  }
});

test("columns the database orders by are stored in a shape that sorts", () => {
  // `orderBy: { callTime: "asc" }` sorts the raw string. Clock labels sort a
  // 6:30 PM crew member above the 7:00 AM call; 24-hour sorts chronologically.
  const ordered = MINUTES.map(hhmm);
  assert.deepEqual([...ordered].sort(), ordered, "24-hour values must sort chronologically");

  const asLabels = MINUTES.map(label);
  assert.notDeepEqual(
    [...asLabels].sort(),
    asLabels,
    "clock labels are expected NOT to sort, which is why sorted columns store 24-hour",
  );

  for (const { column, printsVerbatim } of COLUMNS) {
    if (!printsVerbatim) continue;
    const sorted = new RegExp(`orderBy:\\s*\\{\\s*${column}:`);
    for (const rel of ["lib/call-sheet-print.tsx", "lib/talent-call-sheet-print.tsx"]) {
      assert.ok(
        !sorted.test(read(rel)),
        `${rel} now sorts by ${column}, which is stored as a clock label and does not sort chronologically.`,
      );
    }
  }
});
