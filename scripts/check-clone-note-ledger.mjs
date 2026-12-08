import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { contradictedHandlers } from "./lib/clone-note-claims.mjs";

const ledgerPath = "docs/build-package-v2/CLONE-NOTE-CLOSEOUT-LEDGER.md";
const ledger = readFileSync(ledgerPath, "utf8");
const accounted = new Set(
  [...ledger.matchAll(/^\| `([^`]+)` \| (GATED_EXTERNAL|OUT_OF_SCOPE|INTENTIONAL_SEAM) \|/gm)]
    .map((match) => match[1]),
);
const found = new Set(
  execFileSync("rg", ["-l", "CLONE-NOTE", "app", "lib", "components", "prisma/schema.prisma"], { encoding: "utf8" })
    .trim()
    .split("\n")
    .filter(Boolean),
);
const unaccounted = [...found].filter((path) => !accounted.has(path)).sort();
const stale = [...accounted].filter((path) => !found.has(path)).sort();

/*
 * Second gate: a CLONE-NOTE may not deny a schema column that exists.
 *
 * Why this gate exists. app/estimate/[token]/page.tsx carried a note reading
 * "PE's Estimate model carries neither column" about
 * Estimate.shootStartDate / shootEndDate. Both columns existed and were
 * populated. The client-facing estimate omitted its shoot window on the
 * strength of that claim, and because the omission was documented as a
 * deliberate trim, it read as settled to everyone who opened the file. A
 * missing feature gets found; a false explanation stops the search.
 *
 * Staying quiet. Most notes legitimately deny things that are NOT schema
 * elements ("PE has no legal-copy subsystem", "PE has no MCP layer yet",
 * "The twin has no sanctioned tenant-resolution crossing for ProjectFile" --
 * note that ProjectFile IS a model, so denial + known identifier alone would
 * be a false positive). The narrowing rule: only a denial whose object is a
 * MODEL COLUMN counts, and it must name that column as `Model.field`. A
 * denial about a route, module, layer, subsystem, or crossing is none of this
 * gate's business.
 */
const DENIAL = /\b(carries? (?:neither|no)\b|ha(?:s|ve) no\b|do(?:es)? not (?:have|carry)\b|lacks?\b|no such\b|is absent\b|are absent\b|do(?:es)? not exist\b|never had\b)/i;
const SCHEMA_NOUN = /\b(column|columns|field|fields)\b/i;
const DOTTED = /\b([A-Z][A-Za-z0-9]*)\.([a-z][A-Za-z0-9]*)\b/g;
// `Estimate.shootStartDate / shootEndDate`, the trailing names are bare but
// belong to the same model. Without this the real defect only half-matches.
const CONTINUATION = /\s*(?:\/|,|\bor\b|\band\b)\s*([a-z][A-Za-z0-9]*)\b/y;

function parseSchemaModels(schemaText) {
  const lines = schemaText.split("\n");
  const models = new Map();
  let current = null;
  lines.forEach((line, index) => {
    const open = line.match(/^\s*model\s+([A-Za-z0-9_]+)\s*\{/);
    if (open) {
      current = { name: open[1], fields: new Map() };
      models.set(open[1], current);
      return;
    }
    if (current && /^\s*\}/.test(line)) {
      current = null;
      return;
    }
    if (current) {
      const field = line.match(/^\s*([a-zA-Z][A-Za-z0-9_]*)\s+\S/);
      // Skip block attributes (@@index, @@unique) and comment lines.
      if (field && !line.trimStart().startsWith("@@") && !line.trimStart().startsWith("//")) {
        if (!current.fields.has(field[1])) {
          current.fields.set(field[1], { line: index + 1, text: line.trim() });
        }
      }
    }
  });
  return models;
}

/*
 * Collect the whole comment a CLONE-NOTE lives in. Three shapes appear in this
 * repo and the block comment matters most: a JSX `{​/* ... *​/}` note wraps onto
 * continuation lines that carry NO comment marker at all, so a marker-only
 * scanner reads just the first line and misses the sentence holding the claim.
 * That is how the first version of this gate passed the very note it was
 * written to catch.
 */
function extractNoteBlocks(text) {
  const lines = text.split("\n");
  const blocks = [];
  lines.forEach((line, index) => {
    if (!line.includes("CLONE-NOTE")) return;
    const closesHere = line.includes("*/");
    const opensBlock = line.includes("/*") && !closesHere;
    const collected = [line];
    if (opensBlock) {
      // Unterminated block comment: take everything up to the close.
      for (let i = index + 1; i < lines.length && collected.length < 12; i += 1) {
        collected.push(lines[i]);
        if (lines[i].includes("*/")) break;
      }
    } else if (!closesHere && /^\s*\/\//.test(line)) {
      // Consecutive line comments.
      for (let i = index + 1; i < lines.length && collected.length < 12; i += 1) {
        if (!/^\s*\/\//.test(lines[i])) break;
        collected.push(lines[i]);
      }
    }
    blocks.push({ startLine: index + 1, text: collected.join(" ") });
  });
  return blocks;
}

/*
 * Third gate: a CLONE-NOTE may not say a handler is trimmed while the file
 * exports it.
 *
 * Why this gate exists. The note on
 * app/api/production/projects/[id]/files/[fileId]/route.ts read "PATCH is
 * trimmed entirely (Next returns 405); it restores verbatim with module 6".
 * Module 6 landed, PATCH was exported eleven lines below the sentence denying
 * it, and the Files tab had been calling it for weeks. Same failure as the
 * schema gate above and not caught by it, because the denial's object was a
 * handler rather than a column.
 *
 * Staying quiet. The claim must be present tense and in the same clause as the
 * method: "PATCH is trimmed", "DELETE returns 405". Past tense is how a note
 * records its own withdrawal ("this note used to say PATCH was trimmed"), and
 * a note that already corrected itself is the outcome this gate wants, not a
 * violation. Nor does a stray "405" somewhere in a paragraph that happens to
 * mention DELETE count; that fired on the very note written to close this.
 *
 * The predicate lives in scripts/lib/clone-note-claims.mjs so its cases can be
 * pinned by a test without this file reading the repo and exiting.
 */

const models = parseSchemaModels(readFileSync("prisma/schema.prisma", "utf8"));
const contradictions = [];

for (const path of [...found].sort()) {
  const text = readFileSync(path, "utf8");
  for (const block of extractNoteBlocks(text)) {
    const flat = block.text.replace(/\s+/g, " ");

    for (const method of contradictedHandlers(block.text, text)) {
      contradictions.push(
        `${path}:${block.startLine}\n` +
          `  claim:  ${flat.slice(0, 240)}\n` +
          `  but:    the file exports ${method}`,
      );
    }

    if (!DENIAL.test(flat)) continue;
    // The denial must be about a schema column, named as Model.field.
    if (!SCHEMA_NOUN.test(flat)) continue;
    DOTTED.lastIndex = 0;
    let match;
    while ((match = DOTTED.exec(flat)) !== null) {
      const [, modelName, fieldName] = match;
      const model = models.get(modelName);
      if (!model) continue;
      const candidates = [fieldName];
      CONTINUATION.lastIndex = DOTTED.lastIndex;
      let more;
      while ((more = CONTINUATION.exec(flat)) !== null) {
        candidates.push(more[1]);
        CONTINUATION.lastIndex = CONTINUATION.lastIndex;
      }
      for (const candidate of candidates) {
        const field = model.fields.get(candidate);
        if (!field) continue;
        contradictions.push(
          `${path}:${block.startLine}\n` +
            `  claim:  ${flat.slice(0, 240)}\n` +
            `  but:    prisma/schema.prisma:${field.line}  model ${modelName} { ${field.text} }`,
        );
      }
    }
  }
}

if (unaccounted.length || stale.length || contradictions.length) {
  if (unaccounted.length) console.error(`Unaccounted CLONE-NOTE files:\n${unaccounted.join("\n")}`);
  if (stale.length) console.error(`Stale ledger entries:\n${stale.join("\n")}`);
  if (contradictions.length) {
    console.error(
      `A CLONE-NOTE contradicts the code it sits on.\n` +
        `A note may trim a feature, but it may not misstate what the platform can do.\n\n` +
        `${contradictions.join("\n\n")}\n`,
    );
  }
  process.exit(1);
}
console.log(
  `check:clone-notes ✓ ${found.size} files accounted, ${models.size} schema models cross-checked`,
);
