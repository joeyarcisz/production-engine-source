import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");
const DIR = "app/app/production/projects/[id]";

test("a file row keeps size, uploader and date whole and lets the name truncate", () => {
  const tsx = read(`${DIR}/tabs/FilesTab.tsx`);
  assert.match(tsx, /className="flex flex-1 items-center gap-3 min-w-0"/);
  assert.match(tsx, /className="min-w-0 flex-1">\s*<a/);
  assert.match(tsx, /text-sm text-steel hover:text-white truncate block/);
  assert.match(tsx, /className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-0\.5"/);
  assert.match(tsx, /whitespace-nowrap text-\[10px\] text-muted">\s*\{formatFileSize\(file\.fileSize\)\}/);
  assert.match(tsx, /whitespace-nowrap text-\[10px\] text-muted">\s*\{file\.uploadedByName\}/);
  assert.match(tsx, /whitespace-nowrap text-\[10px\] text-muted">\s*\{formatDate\(file\.createdAt\)\}/);
});

test("a document row wraps its actions under the title, each on one line", () => {
  const tsx = read(`${DIR}/tabs/DocumentsTab.tsx`);
  assert.match(tsx, /flex flex-wrap items-center justify-between gap-x-3 gap-y-2 p-3/);
  assert.match(tsx, /<div className="flex shrink-0 items-center gap-2">/);
  assert.match(tsx, /whitespace-nowrap text-\[10px\] px-2 py-0\.5 rounded/);
  assert.match(tsx, /whitespace-nowrap text-\[10px\] text-muted hover:text-steel"[\s\S]*?Copy Link/);
  assert.match(tsx, /whitespace-nowrap text-\[10px\] text-red-400\/60[^"]*"\s*>\s*Remove/);
});

test("the Notes cards use the page gutter on phones and gap dates never split", () => {
  const tsx = read(`${DIR}/tabs/TasksTab.tsx`);
  assert.match(tsx, /<div className="py-6 sm:px-6 space-y-6">/);
  assert.doesNotMatch(tsx, /className="p-6 space-y-6"/);
  assert.match(tsx, /const ISO_DATE = \/\(\\d\{4\}-\\d\{2\}-\\d\{2\}\)\//);
  assert.match(tsx, /<span key=\{i\} className="whitespace-nowrap">/);
  assert.match(tsx, /\{keepDatesWhole\(gap\.title\)\}/);
});

test("a suggestion chip wraps as one left-aligned run with its hint kept whole", () => {
  const tsx = read("components/admin/ai/AssistRow.tsx");
  const chip = tsx.match(/key=\{item\.key\}[\s\S]*?<\/button>/)![0];
  assert.match(chip, /className="inline-block max-w-full text-left /);
  assert.doesNotMatch(chip, /inline-flex/);
  assert.match(chip, /className="ml-1 whitespace-nowrap text-\[10px\] text-muted">\{item\.hint\}/);
});

test("the truth strip meta line never strands a slash at a line edge", () => {
  const tsx = read(`${DIR}/ProjectTruthStrip.tsx`);
  // The slot the row is pulled left by must equal the separator's box plus margin.
  assert.match(tsx, /<div className="mt-2 overflow-hidden text-\[11px\] text-chrome">/);
  assert.match(tsx, /<div className="-ml-3 flex flex-wrap gap-x-2 gap-y-2">/);
  assert.match(tsx, /before:mr-2 before:inline-block before:w-1 before:text-center before:text-muted before:content-\['\/'\]/);
  assert.doesNotMatch(tsx, /<span className="text-muted">\/<\/span>/);
});

test("every AssistRow className override keeps the row's flex layout and chip gap", () => {
  // className replaces the default row classes outright, so a caller that
  // passes one and drops the flex leaves chips stacked with no gap.
  const callers = ["BudgetTab", "CastTab", "CrewTab", "EquipmentTab", "LocationsTab"];
  for (const name of callers) {
    const tsx = read(`${DIR}/tabs/${name}.tsx`);
    for (const row of tsx.match(/<AssistRow[\s\S]*?\/>/g) ?? []) {
      const cls = row.match(/className="([^"]*)"/);
      if (cls) assert.match(cls[1], /\bflex flex-wrap items-center gap-1\.5\b/, `${name}: ${cls[1]}`);
    }
  }
  assert.match(read(`${DIR}/tabs/BudgetTab.tsx`), /className="flex flex-wrap items-center gap-1\.5 px-0 pb-3"/);
});

test("a chip label never breaks inside a number range such as 18-100mm", () => {
  const tsx = read("components/admin/ai/AssistRow.tsx");
  assert.match(tsx, /const NUMBER_RANGE_WORD = \/\(\\S\*\\d-\\d\\S\*\)\/;/);
  assert.match(tsx, /<span key=\{i\} className="whitespace-nowrap">/);
  assert.match(tsx, /\{keepNumberRangesWhole\(item\.label\)\}/);
  const NUMBER_RANGE_WORD = /(\S*\d-\d\S*)/;
  assert.deepEqual("Prime Lens Set (6 lenses, 18-100mm)".split(NUMBER_RANGE_WORD), [
    "Prime Lens Set (6 lenses, ",
    "18-100mm)",
    "",
  ]);
  // Hyphens between letters stay breakable so long names still wrap.
  assert.deepEqual("Sennheiser EW-DP Lav 2-Pack".split(NUMBER_RANGE_WORD), ["Sennheiser EW-DP Lav 2-Pack"]);
});

test("an equipment row stacks its actions on phones so Remove stays in the card", () => {
  const tsx = read(`${DIR}/tabs/EquipmentTab.tsx`);
  // The readable item minimum applies from tablet up, where the table scrolls sideways.
  assert.match(tsx, /px-4 py-3 sm:min-w-\[11rem\]">\s*Item/);
  assert.doesNotMatch(tsx, /py-3 min-w-\[11rem\]/);
  // Edit/Remove and Save/Cancel stack on phones and sit side by side from sm up.
  const stacked = tsx.match(
    /<div className="flex flex-col items-end gap-2 sm:flex-row sm:items-center sm:justify-end">/g,
  );
  assert.equal(stacked?.length, 2);
  assert.doesNotMatch(tsx, /<div className="flex items-center justify-end gap-2">/);
});
