/**
 * THE GATE'S OWN BEHAVIOUR, PINNED.
 *
 * The em-dash rule used to be one regex over `.tsx`, which made it both too
 * narrow and too blunt: it never saw the copy seeded from `.ts` that every
 * workspace renders, and it flagged the prose in a code comment explaining why
 * the glyph is banned. Widening it to `.ts` gave it three moving parts, so the
 * parts are checked here rather than trusted.
 *
 * The fixtures below deliberately contain banned punctuation. They are strings
 * inside a test that builds files on disk, not copy.
 *
 * CAREFUL: "the gate does not scan tests/" is no longer true of any rule here.
 * The ASCII dash rule claims tests/ and scripts/, and so does the em-dash PROSE
 * rule, which reads the comments this file is full of. A fixture written as a
 * literal in THIS file would be a real violation of both. Every fixture below
 * is therefore composed at runtime (String.fromCharCode for the glyph, a
 * repeat() for the ASCII pair) so the source of this file never contains the
 * sequences it pins.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { checkDeGlm } from "../../scripts/check-de-glm.mjs";

const DASH = String.fromCharCode(0x2014);

/** Run the UI-COPY em-dash rule over a throwaway tree of `lib/` files. */
function run(files: Record<string, string>) {
  const root = mkdtempSync(path.join(tmpdir(), "de-glm-"));
  try {
    for (const [name, body] of Object.entries(files)) {
      const full = path.join(root, "lib", name);
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, body, "utf8");
    }
    return checkDeGlm(root).violations.filter((v: { message: string }) =>
      v.message.startsWith("em dash in UI copy"),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * The same, under any root, filtered by rule. The ASCII dash rule claims roots
 * the em-dash rule does not, so its tests have to be able to write outside
 * lib/ and to tell the two rules' findings apart.
 */
function runUnder(root: string, files: Record<string, string>, prefix: string) {
  const dir = mkdtempSync(path.join(tmpdir(), "de-glm-"));
  try {
    for (const [name, body] of Object.entries(files)) {
      const full = path.join(dir, root, name);
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, body, "utf8");
    }
    return checkDeGlm(dir).violations.filter((v: { message: string }) =>
      v.message.startsWith(prefix),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The banned pair, built rather than written, for the reason in the header. */
const DD = "-".repeat(2);
const dashes = (prefix: string, suffix: string) => `${prefix} ${DD} ${suffix}`;
const ascii = (root: string, files: Record<string, string>) =>
  runUnder(root, files, "ASCII dash");
/** The em-dash rule that reads comments, as opposed to the one that reads copy. */
const prose = (root: string, files: Record<string, string>) =>
  runUnder(root, files, "em dash in prose");
/** The rule over seeded CONTENT files, which are neither code nor comments. */
const content = (root: string, files: Record<string, string>) =>
  runUnder(root, files, "em dash in seeded content");
/** The rule over AUTHORED DOCUMENTATION, which is neither code nor copy. */
const docs = (root: string, files: Record<string, string>) =>
  runUnder(root, files, "em dash in documentation");

test("an em dash in a .ts string is a violation", () => {
  const hits = run({ "copy.ts": `export const a = "Seat limit ${DASH} upgrade";\n` });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].line, 1);
});

test("an em dash in a .tsx string is still a violation", () => {
  const hits = run({ "ui.tsx": `export const a = <p>Seat limit ${DASH} upgrade</p>;\n` });
  assert.equal(hits.length, 1);
});

test("an em dash in a comment is not COPY, and the prose rule has it instead", () => {
  // Both halves matter. The copy rule stays blind to comments on purpose, so
  // it keeps answering "what does a customer read"; the prose rule is what
  // stops a comment from being a free pass. Until it existed, the first
  // assertion alone was the whole story for 686 glyphs.
  const line = `// why the glyph ${DASH} is banned\nexport const a = 1;\n`;
  const block = `/* prose ${DASH} more prose */\nexport const b = 2;\n`;
  assert.deepEqual(run({ "a.ts": line }), []);
  assert.deepEqual(run({ "b.ts": block }), []);
  assert.equal(prose("lib", { "a.ts": line }).length, 1);
  assert.equal(prose("lib", { "b.ts": block }).length, 1);
});

test("stripping a block comment does not shift the reported line number", () => {
  const body = `/*\n * a\n * b\n */\nexport const a = "x ${DASH} y";\n`;
  const hits = run({ "c.ts": body });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].line, 5);
});

test("the marker clears the line it sits on, and the line below it", () => {
  assert.deepEqual(
    run({ "d.ts": `export const a = "x ${DASH} y"; // de-glm-allow-em-dash: prompt text\n` }),
    [],
  );
  assert.deepEqual(
    run({ "e.ts": `// de-glm-allow-em-dash: prompt text\nexport const a = "x ${DASH} y";\n` }),
    [],
  );
});

test("the marker may sit anywhere in the comment block above the line", () => {
  const body =
    `// de-glm-allow-em-dash: this is prompt text.\n` +
    `// A second line of reasoning that does not repeat the marker.\n` +
    `export const a = "x ${DASH} y";\n`;
  assert.deepEqual(run({ "f.ts": body }), []);
});

test("a marker further up, past real code, does not clear the line", () => {
  const body =
    `// de-glm-allow-em-dash: covers the line below only.\n` +
    `export const covered = "x ${DASH} y";\n` +
    `export const naked = "p ${DASH} q";\n`;
  const hits = run({ "g.ts": body });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].line, 3);
});

test("a comment opener inside a string does not hide the copy below it", () => {
  // A glob and a CSS snippet both supply a bare `/*`, and a regex strip blanks
  // from there to the next closer, swallowing whatever sits between. What is
  // swallowed is not a false positive: it is copy the gate reports clean
  // because it never saw it.
  const body =
    `export const glob = "src/**/*.ts /* not a comment";\n` +
    `export const copy = "Deposit ${DASH} Northstar";\n` +
    `export const closer = "*/";\n`;
  const hits = run({ "h.ts": body });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].line, 2);
});

test("a doc comment between two union members is still a comment", () => {
  // It attaches to the `|` token rather than to either member, so a walk over
  // syntax nodes alone never reaches it. Both rules depend on that: the copy
  // rule must not report it, and the prose rule must.
  const body =
    `export type T =\n` +
    `  | { kind: "a" }\n` +
    `  /** prose ${DASH} more prose */\n` +
    `  | { kind: "b" };\n`;
  assert.deepEqual(run({ "i.ts": body }), []);
  const hits = prose("lib", { "i.ts": body });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].line, 3);
});


/* ---------------------------------------------------------------------------
 * ASCII dash punctuation.
 *
 * The em-dash rule pins a codepoint; the house rule bans dash punctuation. The
 * ASCII pair is the same rule broken with different bytes, and it passed a
 * green run twice before this rule existed (PR #618, then PR #621). What is
 * pinned here is the part that is easy to get wrong later: the two shapes that
 * are load-bearing SYNTAX, and the roots, which differ per rule.
 * ------------------------------------------------------------------------ */

test("ASCII dash punctuation in a comment is a violation", () => {
  // The opposite of the em-dash rule, which ignores comments on purpose. Every
  // line the sweep that introduced this rule fixed was a comment.
  const hits = ascii("lib", { "a.ts": `// ${dashes("a sentence", "punctuation")}\nexport const a = 1;\n` });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].line, 1);
});

test("ASCII dash punctuation in a string is a violation", () => {
  const hits = ascii("lib", { "b.ts": `export const b = "${dashes("Seat limit", "upgrade")}";\n` });
  assert.equal(hits.length, 1);
});

test("an ESLint directive reason is not a violation", () => {
  // The token is the separator ESLint itself parses: everything after it is
  // the reason. Rewriting it would fold the reason into the rule list and
  // change which rules are disabled, so this is correctness, not style.
  const body = `/* eslint-disable @typescript-eslint/no-explicit-any ${DD} body is validated */\nexport const c = 1;\n`;
  assert.deepEqual(ascii("lib", { "c.ts": body }), []);
});

test("a CLI argument separator is not a violation", () => {
  const body = `export const d = "npm run seed:example-project ${DD} ${DD}tenant x";\n`;
  assert.deepEqual(ascii("lib", { "d.ts": body }), []);
});

test("a decrement and a CSS custom property are not violations", () => {
  // Neither has the surrounding spaces, which is why the rule requires them.
  const body = `let i = 2;\ni${DD};\nexport const e = "${DD}brand-ink";\n`;
  assert.deepEqual(ascii("lib", { "e.ts": body }), []);
});

test("the rule reaches tests/ and scripts/, which the product rules do not", () => {
  const line = `// ${dashes("a sentence", "punctuation")}\n`;
  assert.equal(ascii("tests", { "f.ts": line }).length, 1);
  assert.equal(ascii("scripts", { "g.mjs": line }).length, 1);
});

test("widening one rule's roots did not widen the em-dash rule's", () => {
  // `scan` is per rule. The strings rule now reads tests/ on purpose; the UI
  // copy rule still does not, and this file's fixtures build the glyph from an
  // escape, so none of them is a violation of the gate it is testing.
  const body = `export const h = "Seat limit ${DASH} upgrade";\n`;
  assert.deepEqual(runUnder("tests", { "h.ts": body }, "em dash in UI copy"), []);
  assert.equal(runUnder("lib", { "h.ts": body }, "em dash in UI copy").length, 1);
});

test("the ASCII marker clears the line, and the block above it", () => {
  const line = `export const i = "${dashes("Seat limit", "upgrade")}";\n`;
  assert.deepEqual(ascii("lib", { "i.ts": `${line.trimEnd()} // de-glm-allow-ascii-dash: quoted shell\n` }), []);
  assert.deepEqual(ascii("lib", { "j.ts": `// de-glm-allow-ascii-dash: quoted shell\n${line}` }), []);
});


/* ---------------------------------------------------------------------------
 * The em dash in PROSE.
 *
 * The copy rule strips comments so it can answer "what does a customer read".
 * That is right, and it left the other question unasked: 686 glyphs sat in 664
 * comment lines across 264 files, all of them legal, in the same tree whose
 * copy was gated. This rule is the inverse mask over the prose roots, and what
 * is pinned here is that the two masks stay independent.
 * ------------------------------------------------------------------------ */

test("the prose rule reads comments and ignores strings", () => {
  const inCode = `export const a = "Seat limit ${DASH} upgrade";\n`;
  assert.deepEqual(prose("lib", { "a.ts": inCode }), []);
  assert.equal(prose("lib", { "b.ts": `// Seat limit ${DASH} upgrade\n` }).length, 1);
});

test("a trailing comment on a line of code counts", () => {
  // The masks are per character, not per line: the code half of this line is
  // blanked and the comment half survives.
  const hits = prose("lib", { "c.ts": `export const c = 1; // a ${DASH} b\n` });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].line, 1);
});

test("blanking the code does not shift the reported line number", () => {
  const body = `export const a = 1;\nexport const b = 2;\n\n// prose ${DASH} prose\n`;
  const hits = prose("lib", { "d.ts": body });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].line, 4);
});

test("one line can violate both rules at once, and reports twice", () => {
  // The rules ask different questions of the same line. Neither answer is the
  // other's, so neither may swallow it.
  const body = `export const a = "x ${DASH} y"; // and ${DASH} here\n`;
  assert.equal(run({ "e.ts": body }).length, 1);
  assert.equal(prose("lib", { "e.ts": body }).length, 1);
});

test("the prose rule reaches tests/, scripts/, prisma/ and any root file", () => {
  // Where the sweep that introduced it found most of its work: 264 files, and
  // the product roots alone would have held well under half of them.
  //
  // The last three are the point. PR #625 named instrumentation.ts here by
  // hand, leaving the six code files beside it at the root ungated, and left
  // prisma/ out of every root, which is how three prose dashes in
  // prisma/seed.ts survived that sweep on a fully green check. The root case
  // asserts the DISCOVERY rather than any one name: a file the gate has never
  // heard of is held by it.
  const line = `// prose ${DASH} prose\n`;
  assert.equal(prose("tests", { "f.ts": line }).length, 1);
  assert.equal(prose("scripts", { "g.mjs": line }).length, 1);
  assert.equal(prose("prisma", { "seed.ts": line }).length, 1);
  assert.equal(prose(".", { "instrumentation.ts": line }).length, 1);
  assert.equal(prose(".", { "no-rule-names-this.mts": line }).length, 1);
});

test("a root FILE is a root; the directories beside it are not", () => {
  // The discovered entry is the file, not the tree it sits in. public/ and
  // docs/ hold code the gate deliberately does not read (vendored assets and
  // historical manual snapshots), and reading the root must not drag them in.
  const line = `// prose ${DASH} prose\n`;
  assert.deepEqual(prose("public", { "widget.js": line }), []);
  assert.deepEqual(prose("docs", { "sample.ts": line }), []);
});

test("a stylesheet comment is prose, and a declaration is not", () => {
  // CSS gets a scanner rather than the TypeScript parser, so the mask is a
  // separate code path and is pinned separately. The second assertion is the
  // one that matters: adding the extension alone would report both.
  const header = `/* Workspace settings ${DASH} a paper console. */\n.a { color: red; }\n`;
  const value = `.a { content: "Seat limit ${DASH} upgrade"; }\n`;
  assert.equal(prose("app", { "globals.css": header }).length, 1);
  assert.deepEqual(prose("app", { "value.css": value }), []);
});

test("blanking a stylesheet's declarations does not move its line numbers", () => {
  // Same contract as the TypeScript mask: blank with spaces, never delete, or
  // every file:line the gate prints after a multi-line comment is wrong.
  const body = `.a { color: red; }\n/* a\n   b */\n.c { color: blue; }\n/* prose ${DASH} prose */\n`;
  const hits = prose("app", { "lines.css": body });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].line, 5);
});

test("the files the example project attaches are copy, and are held", () => {
  // lib/example-project-seed.ts gives each of these a fileUrl under this path
  // and attaches it in EVERY workspace, so a tenant opens and reads them.
  // They are product copy that happens to live in a .md rather than a .tsx,
  // and four dashes sat in them while every component beside them was gated.
  const md = `Designed around ordinary people${DASH}not abstract technology.\n`;
  const txt = `NORTHSTAR ${DASH} EXAMPLE CALL SHEET NOTES\n`;
  assert.equal(content("public/example-project", { "brief.md": md }).length, 1);
  assert.equal(content("public/example-project", { "notes.txt": txt }).length, 1);
});

test("a content root's extensions do not leak into the code roots", () => {
  // The walk takes its extensions from the root it is walking. Widening
  // SCAN_EXT instead would have pulled docs/, README.md and AGENTS.md into
  // every rule at once. Those are gated now, but by their own roots: a .md
  // dropped into lib/ is still reached by no rule here.
  const md = `prose ${DASH} prose\n`;
  assert.deepEqual(content("lib", { "notes.md": md }), []);
  assert.deepEqual(prose("lib", { "notes.md": md }), []);
  assert.deepEqual(docs("lib", { "notes.md": md }), []);
  assert.deepEqual(content("public", { "loose.md": md }), []);
});

test("widening the prose roots did not widen the product rules", () => {
  // A rule with no `scan` of its own still gets SCAN. The copy rule asks what
  // a tenant can READ, so a config file at the root and the seed are both none
  // of its business, however loudly the prose rule now reads them.
  const copy = `export const a = "Seat limit ${DASH} upgrade";\n`;
  const ui = "em dash in UI copy";
  assert.deepEqual(runUnder(".", { "next.config.ts": copy }, ui), []);
  assert.deepEqual(runUnder("prisma", { "seed.ts": copy }, ui), []);
  assert.equal(runUnder("lib", { "copy.ts": copy }, ui).length, 1);
});

test("the shared marker clears a prose line, and the block above it", () => {
  const line = `// prose ${DASH} prose\n`;
  assert.deepEqual(
    prose("lib", { "h.ts": `// prose ${DASH} prose. de-glm-allow-em-dash: quoted\n` }),
    [],
  );
  assert.deepEqual(prose("lib", { "i.ts": `// de-glm-allow-em-dash: quoted\n${line}` }), []);
});

test("no file is exempt from the em dash rules any more", () => {
  // The prompt and the normalizer were the last whole-file exemptions. Both
  // now spell the glyph as an escape where it is data, so a literal one is new.
  const body = `/** "Dallas${DASH}Fort Worth" becomes "Dallas-Fort Worth". */\nexport const a = 1;\n`;
  assert.equal(prose("lib", { "generated-dashes.ts": body }).length, 1);
  assert.equal(prose("tests", { "platform/generated-dashes.test.ts": body }).length, 1);
  assert.equal(run({ "estimator-prompt.ts": `export const p = "a ${DASH} b";\n` }).length, 1);
});

test("an en dash is left alone, in prose as well as in copy", () => {
  // Rule 10 is about the clause-breaking dash. "August 18-19" with an en dash
  // is a range and is correct.
  const en = String.fromCharCode(0x2013);
  assert.deepEqual(prose("lib", { "j.ts": `// August 18${en}19 on the same unit\n` }), []);
  assert.deepEqual(run({ "j.ts": `export const a = "August 18${en}19";\n` }), []);
});

test("an em dash in documentation is a violation", () => {
  // 498 of them sat in this population while every root beside it was gated,
  // which is more than the product tree and the prose roots held together.
  const md = `The estimator is free ${DASH} paste a brief.\n`;
  assert.equal(docs("docs", { "gtm/README.md": md }).length, 1);
  assert.equal(docs("docs", { "a/b/c/deep.md": md }).length, 1);
});

test("the root documents, the env template and the schema are documentation", () => {
  // None of these is matched by SCAN_EXT, so none was reached by any rule
  // before: the schema alone held prose dashes in its `///` docs.
  const md = `A rule ${DASH} and its reason.\n`;
  assert.equal(docs(".", { "README.md": md }).length, 1);
  assert.equal(docs(".", { "AGENTS.md": md }).length, 1);
  assert.equal(docs(".", { ".env.example": `# a note ${DASH} and more\n` }).length, 1);
  assert.equal(
    docs("prisma", { "schema.prisma": `/// a note ${DASH} and more\n` }).length,
    1,
  );
});

test("a dated record is gated like any other document", () => {
  // The records were swept, so a dash written into one is a new dash.
  const md = `Captured ${DASH} as it stood.\n`;
  const under = (p: string) => docs("docs", { [p]: md });
  assert.equal(under("operating-manual/history/v1.1/CHANGELOG.md").length, 1);
  assert.equal(under("operating-manual/audits/IMPORT.md").length, 1);
  assert.equal(under("operating-manual/v1.3/reference/v1_0/SPEC.md").length, 1);
  assert.equal(under("operating-manual/v1.3/validation/ACCEPTANCE.md").length, 1);
});

test("the records' HTML, JSON, CSV and YAML are read too", () => {
  const line = `Production Engine ${DASH} Start here\n`;
  for (const f of ["a.html", "b.json", "c.csv", "d.yaml"]) {
    assert.equal(docs("docs", { [`operating-manual/audits/${f}`]: line }).length, 1, f);
  }
});

test("a documentation root scans its own extensions and no others", () => {
  // Each root brings its extensions, so gating documents here leaves the code
  // roots exactly as they were.
  const body = `prose ${DASH} prose\n`;
  assert.deepEqual(docs("docs", { "notes.txt": body }), []);
  assert.deepEqual(docs("docs", { "script.ts": body }), []);
});

test("the ASCII half of the ban reaches documentation too", () => {
  // Pinning only U+2014 here would repeat the mistake that rule exists to
  // fix: the ASCII form is the same punctuation and passed two green runs.
  const md = `${dashes("A claim", "its reason")}\n`;
  assert.equal(ascii("docs", { "gtm/README.md": md }).length, 1);
  assert.equal(ascii(".", { "AGENTS.md": md }).length, 1);
});

test("an argument separator inside a code span is not punctuation", () => {
  // `git log -- '<glob>'` and `npm run test -- <files>` are the two shapes
  // documentation quotes. The backticks are what says they are commands.
  const git = "`git log " + DD + " '*money*'` is empty.\n";
  const npm = "Run `npm run test " + DD + " a.test.ts` first.\n";
  assert.deepEqual(ascii("docs", { "a.md": git }), []);
  assert.deepEqual(ascii("docs", { "b.md": npm }), []);
  // Outside the span it is punctuation again, on the very same line shape.
  assert.equal(ascii("docs", { "c.md": `git log ${DD} is empty.\n` }).length, 1);
});

test("a preserved line inside a live document carries the marker itself", () => {
  // Both real cases are rows in a markdown table, where a marker comment on
  // the line above would end the table. Exempting the whole file instead
  // would leave two documents in which the next dash went unseen.
  const row = `| a | quoted ${DASH} verbatim |`;
  assert.equal(docs("docs", { "x.md": `${row}\n` }).length, 1);
  assert.deepEqual(
    docs("docs", { "x.md": `${row} <!-- de-glm-allow-em-dash: why -->\n` }),
    [],
  );
});

test("the ignore file is documentation too", () => {
  // It is prose we maintain in comments, and it was swept with the rest; a
  // swept file the gate cannot see is where the next dash walks straight in.
  assert.equal(docs(".", { ".gitignore": `# a note ${DASH} and more\n` }).length, 1);
});

test("migrations and the data corpus are documentation too", () => {
  // Both were swept after the docs, and a swept root the gate cannot see is
  // where the next dash walks straight in.
  assert.equal(docs("prisma/migrations", { "x/migration.sql": `-- note ${DASH} more\n` }).length, 1);
  assert.equal(docs("data", { "b/x.jsonl": `{"d":"natural${DASH}nothing"}\n` }).length, 1);
});

test("a backfill that spells the glyph as chr(8212) passes", () => {
  const sql = `UPDATE "P" SET name = 'A: B' WHERE name = 'A ' || chr(8212) || ' B';\n`;
  assert.deepEqual(docs("prisma/migrations", { "x/migration.sql": sql }), []);
});

test("a dash in a test or script string is held, and an escape is not", () => {
  const strings = (root: string, files: Record<string, string>) =>
    runUnder(root, files, "em dash in test and script strings");
  assert.equal(strings("tests", { "a.test.ts": `test("x ${DASH} y", () => {});\n` }).length, 1);
  assert.equal(strings("scripts", { "b.mjs": `console.log("x ${DASH} y");\n` }).length, 1);
  assert.deepEqual(strings("tests", { "c.test.ts": `assert.doesNotMatch(s, /\\u2014/);\n` }), []);
});
