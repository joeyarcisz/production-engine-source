#!/usr/bin/env node
/**
 * check:de-glm, the runnable de-GLM grep gate (05-VERIFICATION-MATRIX §7;
 * the authoritative literal list + rationale live in 03-PORT-MAP-AND-DE-GLM).
 *
 * Bans, in product code and UI copy (app/, lib/, components/, proxy.ts):
 *  - GLM identity + tenancy literals (donor branding, the donor's default
 *    tenant id, donor domain);
 *  - hardcoded tenant defaults (timezone, intake addresses): these are
 *    per-tenant TenantConfig data, never literals;
 *  - stale donor/seam references (cookie-auth helpers, withAuth, the old
 *    middleware.ts name, donor filesystem paths);
 *  - the em-dash glyph in rendered .tsx UI copy (NDT rule 10), and the same
 *    glyph in the COMMENTS of the prose roots, which the copy rule cannot see
 *    because it strips them;
 *  - the ASCII double hyphen used as sentence punctuation, in prose as well
 *    as copy, and in tests/ and scripts/ as well as the product tree. NDT
 *    rule 10 bans dash punctuation, not one codepoint, and the rule above
 *    pins only U+2014, so the ASCII form passed a green run twice before this
 *    existed. Required-syntax uses (ESLint directive reasons, CLI argument
 *    separators) are carved out by shape, not by allowlist;
 *  - donor tokens (glm/geared) in directory names under the scan roots,
 *    because those become tenant-visible URL segments in the App Router.
 *
 * Per 05 §7's note, the `estimate-money.ts` stale-citation token was dropped
 * from the list once the money layer landed on main (phase 0, PR #29).
 * Exits 1 with file:line diagnostics on any hit.
 */
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const SCAN = ["app", "lib", "components", "proxy.ts"];
const SCAN_EXT = /\.(ts|tsx|js|jsx|mjs|mts|css)$/;
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "generated"]);

/**
 * Stands in for "every code file at the repository root", expanded per run
 * against the tree actually being scanned.
 *
 * It cannot be a list computed here. checkDeGlm() takes the directory to scan
 * as an argument and the tests hand it a temp tree, so a list read at import
 * time would make a test scan the real repository's root files instead of its
 * own. The sentinel is a Symbol so that no file name can ever collide with it.
 */
const ROOT_FILES = Symbol("root code files");

/**
 * Roots for rules about AUTHORED PROSE rather than shipped product code.
 *
 * The product rules above answer "what can a tenant see", so they scan what a
 * tenant can reach. A punctuation rule answers "how do we write", and we write
 * in test and script headers as much as in components: 44 of the 85 lines the
 * dash sweep fixed were in `tests/` and `scripts/`. Gating only the product
 * tree would have left the larger half of the corpus ungated.
 *
 * The root files are DISCOVERED, not listed. PR #625 named instrumentation.ts
 * here by hand, which left instrumentation-client.ts beside it ungated along
 * with next.config.ts and four more. A hand-written list is a list someone has
 * to remember to extend, and a gate that quietly fails to cover a file is the
 * one failure this gate exists to prevent. Reading the directory makes the
 * next config or setup file gated by existing.
 *
 * prisma/ is the same mistake with the bill already paid: it was in no root at
 * all, so three prose dashes in prisma/seed.ts survived the sweep that PR ran
 * and reached main on a fully green check. It is here and not in SCAN because
 * its only code file is the seed, which no tenant reaches by URL but which we
 * write prose headers in like any other module.
 *
 * A rule opts in with `scan`; without it a rule keeps SCAN, so adding these
 * roots changes nothing for the GLM-literal, seam-name and UI-copy rules.
 */
const PROSE_SCAN = [...SCAN, "tests", "scripts", "prisma", ROOT_FILES];

/**
 * Roots holding CONTENT rather than code, each with the extensions that are
 * content in it.
 *
 * public/example-project is the files the example project ATTACHES in every
 * workspace (lib/example-project-seed.ts gives each one a fileUrl under this
 * path), so a tenant opens and reads them. They are product copy that happens
 * to live in a .md instead of a .tsx, and four dashes sat in them, two in the
 * tight clause-breaking form, while every component beside them was gated.
 *
 * Per-root, and deliberately not a widening of SCAN_EXT: .md everywhere would
 * pull in docs/, README.md and AGENTS.md, which is a separate decision that
 * nobody has made.
 */
const CONTENT_ROOTS = new Map([["public/example-project", /\.(md|txt)$/]]);
const CONTENT_SCAN = [...CONTENT_ROOTS.keys()];

/**
 * Roots holding AUTHORED DOCUMENTATION: prose we write for each other rather
 * than copy a tenant reads.
 *
 * The comment above CONTENT_ROOTS called this "a separate decision that nobody
 * has made". It is made now. 498 dashes sat in this population while every
 * root beside it was gated, which is more than the product tree and the prose
 * roots held together, and the rule was never in doubt for any of them: the
 * ban is on how we write, and we write here most of all.
 *
 * Each root carries its own extensions, as the content roots do, so gating a
 * `.md` here does not widen SCAN_EXT for the code roots. The three single
 * files are named because they are not directories: schema.prisma is prose we
 * maintain in `///` docs but is not matched by SCAN_EXT, and the two root
 * documents are read before anything else in the repository.
 */
const DOC_ROOTS = new Map([
  // The dated records under docs/operating-manual were swept too, and they
  // carry HTML renders, JSON check receipts, CSV inventories and a YAML spec
  // beside the Markdown, so the root reads all five. Their SHA256 manifests
  // and the v1.3 frozen reference baseline were re-hashed in the same change,
  // and docs/operating-manual/v1.3/build/validate.py still passes.
  ["docs", /\.(md|html|json|csv|yaml)$/],
  ["README.md", /\.md$/],
  ["AGENTS.md", /\.md$/],
  [".env.example", /\.example$/],
  [".gitignore", /\.gitignore$/],
  ["prisma/schema.prisma", /\.prisma$/],
  // Migrations and the calibration corpus were left out of the docs sweep and
  // swept on their own. An applied migration can be edited safely: `prisma
  // migrate deploy` and `migrate status` both exit 0 on a changed checksum,
  // proven against a throwaway database. A backfill that must MATCH an old
  // dashed value spells the glyph as chr(8212) instead of typing it, so the
  // statement is identical at runtime and the file still reads clean.
  ["prisma/migrations", /\.sql$/],
  ["data", /\.jsonl$/],
]);
const DOC_SCAN = [...DOC_ROOTS.keys()];

/** Each root's own extensions; anything not listed here is scanned as code. */
const EXT_BY_ROOT = new Map([...CONTENT_ROOTS, ...DOC_ROOTS]);
const ALL_SCAN = [...new Set([...SCAN, ...PROSE_SCAN, ...CONTENT_SCAN, ...DOC_SCAN])];

/**
 * lib/platform/mail.ts is the ONE module allowed to carry the platform's
 * own front-door intake address: that string is platform identity (SaaS
 * marketing/auth/legal surfaces), not tenant leakage into TenantConfig.
 * The exemption is per-rule and per-file: only the "hardcoded tenant
 * default" rule skips this file; every OTHER rule (GLM identity, stale
 * seam references, em-dash, etc.) still scans it normally.
 */
const PLATFORM_MAIL_ALLOWLIST = new Set(["lib/platform/mail.ts"]);

/* lib/platform/legal.ts is the ONE module allowed to carry the platform's
 * operating entity name (the SaaS's own legal identity on privacy/terms/DPA),
 * mirroring the mail allowlist above. Pages reference its constants, so the
 * identity rule still catches any inlined copy of the name. */
const PLATFORM_LEGAL_ALLOWLIST = new Set(["lib/platform/legal.ts"]);

// This taxonomy is preserved for offline corpus review only. Tenant runtime
// retrieval is fail-closed in lib/estimator-kb.ts; named donor/client traces
// remain visible here so a future curated ingest can classify or remove them.
const UNREVIEWED_KB_ALLOWLIST = new Set(["lib/estimator-kb-taxonomy.ts"]);

// App Router directory names become tenant-visible URL segments which content
// RULES cannot see. Only directory names are checked here, deliberately not
// file names: lib/glm-engagement.ts is a sanctioned internal module name and
// file basenames never become URL segments.
const DIR_NAME_RE = /glm|geared/i;

// lib/entity.ts is the ONE module allowed to name the studio and founder
// behind the product: it feeds the public site's Organization/Person JSON-LD
// and /llms.txt (PR #381), where the names are the point. Tenant-facing code
// still imports nothing from it.
const PUBLIC_ENTITY_ALLOWLIST = new Set(["lib/entity.ts"]);

/**
 * The one opt-out from the em-dash ban, declared per line with a reason.
 *
 * NDT rule 10 is about what a customer reads. Model prompts are not that: the
 * estimator's rate blocks, its schema field descriptions and the intake system
 * prompt are bytes sent to a model whose output is benchmarked, so editing them
 * for punctuation changes a measured artifact for no reader's benefit. Those
 * lines carry this marker and the reason they carry it.
 *
 * The marker is deliberately ugly and deliberately per-line. A file-level
 * allowlist would have exempted lib/intake/pipeline.ts entirely, and that file
 * holds one prompt string and one placeholder a producer actually reads.
 */
const EM_DASH_ALLOW_MARKER = "de-glm-allow-em-dash";

/**
 * The two preserved records outside the record subtrees carry the marker on
 * their own line rather than an exemption for the whole file.
 *
 * Both are rows in a markdown table, so a marker comment ABOVE either one
 * would end the table. markedAbove() reads the offending line before it looks
 * up, so a trailing HTML comment on the row itself works and renders as
 * nothing. A whole-file exemption would have been two files in which the next
 * dash went unseen, which is the failure this gate exists to prevent.
 */

/**
 * The opt-out from the ASCII dash-punctuation ban, declared per line.
 *
 * The house rule bans dash punctuation, not a codepoint. The em-dash rule
 * above pins U+2014 and nothing else, so the ASCII double hyphen used as
 * sentence punctuation passed a fully green run and landed on main twice
 * (PR #618, then five more lines found by the sweep in PR #621). This rule
 * closes that, and the marker is for prose that quotes a shell command whose
 * own syntax needs the token, which SYNTAX_DASH below cannot recognize.
 */
const ASCII_DASH_ALLOW_MARKER = "de-glm-allow-ascii-dash";

/**
 * Lines where the ASCII double hyphen is REQUIRED SYNTAX, not punctuation.
 *
 * Two shapes, both load-bearing:
 *
 *   - An ESLint directive. Everything after the token is the human reason for
 *     the disable, and ESLint parses it that way. Rewriting it would fold the
 *     reason into the rule list and silently change which rules are disabled,
 *     so this is a correctness carve-out, not a style concession. 21 lines.
 *
 *   - A CLI argument separator, always followed immediately by another flag,
 *     as in the seeder's documented `npm run seed:example-project` invocation.
 *     The lookahead in the rule itself covers this shape. 4 lines.
 *
 * A `git grep` pathspec separator is a third real shape, but it is followed by
 * a quote rather than a flag and reads exactly like prose to any pattern that
 * would catch it. Its one occurrence carries the per-line marker instead,
 * which is the honest trade: a narrow rule plus a visible exception beats a
 * broad rule that quietly stops catching things.
 */
const SYNTAX_DASH = /eslint-(disable|enable)/;

/**
 * A ` -- ` inside an inline code span is an argument separator being quoted,
 * not punctuation being written: `git log -- '<glob>'` and `npm run test --
 * <files>` are the two shapes documentation uses. Six of the nine candidate
 * lines in docs/ are one of these, and the backticks are what says so.
 */
const CODE_SPAN_DASH = /`[^`]* -{2} [^`]*`/;
const DOC_SYNTAX_DASH = new RegExp(`${SYNTAX_DASH.source}|${CODE_SPAN_DASH.source}`);

// Client names this guard also bans are read from an optional file under /data,
// which stays out of the public copy of the repository.
const PRIVATE_CLIENT_TERMS = existsSync("data/private-client-terms.json")
  ? JSON.parse(readFileSync("data/private-client-terms.json", "utf8"))
  : [];
const escapeRegExp = (term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const RULES = [
  {
    name: "GLM identity/tenancy literal",
    re: /Geared Like A Machine|glm-mark|GLM-[0-9]|clmtnt_glm|gearedlikeamachine\.com/i,
    allowFiles: new Set([...PLATFORM_LEGAL_ALLOWLIST, ...PUBLIC_ENTITY_ALLOWLIST]),
  },
  {
    name: "founder/client/donor runtime literal",
    re: new RegExp(
      [
        "Joey Arcisz",
        ...PRIVATE_CLIENT_TERMS.map(escapeRegExp),
        "assigned GLM crew",
        "GLM engaged",
        "GLM-supplied",
        "GLM's Project Engine",
        "GLM-driven project",
        "GLM Shield",
        "Pickup at GLM",
      ].join("|"),
      "i",
    ),
    allowFiles: new Set([...UNREVIEWED_KB_ALLOWLIST, ...PUBLIC_ENTITY_ALLOWLIST]),
  },
  {
    name: "hidden DFW runtime default",
    re: /useState\(["']DFW["']\)|\?\?\s*["']DFW["']/,
  },
  {
    name: "hardcoded tenant default (belongs in TenantConfig)",
    re: /America\/Chicago|intake@|JOEY_EMAIL|glm_admin_token/,
    allowFiles: PLATFORM_MAIL_ALLOWLIST,
  },
  {
    // requireAdminUser + authorizeRequest were REMOVED from this list
    // 2026-07-10 (clone mandate): lib/admin-auth.ts exports both as the
    // sanctioned donor-contract adapters over native sessions, so cloned
    // donor routes copy verbatim. The donor's cookie/token internals stay
    // banned (glm_admin_token above).
    name: "stale donor auth/seam reference (auth seam is withAppTenant)",
    re: /\/Users\/jeanclawd/,
  },
  {
    name: "stale seam name (the seam is withAppTenant; no lib/pe-auth.ts)",
    re: /\bwithAuth\b|pe-auth/,
  },
  {
    name: "stale middleware.ts reference (renamed proxy.ts, PR #25)",
    re: /\bmiddleware\.ts\b/,
  },
  {
    name: "em dash in UI copy (NDT rule 10: commas, colons, parentheses)",
    re: /\u2014/,
    ext: /\.(ts|tsx)$/,
    stripComments: true,
    allowMarker: EM_DASH_ALLOW_MARKER,
  },
  {
    // Test and script STRINGS: assertion messages, test names, fixtures and
    // console output. The prose rule below already reads their comments, and
    // the copy rule above never reached these roots, so 43 dashes sat in their
    // strings on a green run. Where a test needs the glyph as data it spells
    // it \u2014, which this rule cannot see and does not need to.
    name: "em dash in test and script strings (NDT rule 10: commas, colons, parentheses)",
    re: /\u2014/,
    scan: ["tests", "scripts"],
    ext: SCAN_EXT,
    stripComments: true,
    allowMarker: EM_DASH_ALLOW_MARKER,
  },
  {
    name: "em dash in prose (NDT rule 10: commas, colons, parentheses)",
    re: /\u2014/,
    // The exact inverse of the rule above, and the reason both exist. That one
    // asks what a CUSTOMER reads, so it strips comments and sees only copy.
    // This one asks how WE write, so it strips code and sees only comments.
    // While only the first existed, 686 glyphs sat legally in 664 comment
    // lines across 264 files, in the same tree whose copy was gated.
    // No `ext`: prose is prose in every file the walk yields. The list this
    // replaces was SCAN_EXT minus css, which left three dashes in stylesheet
    // headers under app/ and components/ legal on a fully green run.
    scan: PROSE_SCAN,
    commentsOnly: true,
    // The same marker as the copy rule, so one opt-out serves both and a line
    // already carrying a reason does not need a second one.
    allowMarker: EM_DASH_ALLOW_MARKER,
  },
  {
    // Seeded CONTENT, so no mask: a .md has no comments, and stripping either
    // side of a file that has only one side would blank all of it.
    name: "em dash in seeded content (NDT rule 10: commas, colons, parentheses)",
    re: /\u2014/,
    scan: CONTENT_SCAN,
    allowMarker: EM_DASH_ALLOW_MARKER,
  },
  {
    // Authored documentation, so no mask either, and for the same reason: a
    // .md has no comments to strip and no code to keep.
    name: "em dash in documentation (NDT rule 10: commas, colons, parentheses)",
    re: /\u2014/,
    scan: DOC_SCAN,
    allowMarker: EM_DASH_ALLOW_MARKER,
  },
  {
    name: "ASCII dash punctuation (NDT rule 10: commas, colons, parentheses)",
    // Written with a quantifier on purpose: spelled literally, this line would
    // be the pattern, and the gate would report itself on the line that
    // defines it. The negative lookahead is the CLI-separator carve-out.
    re: / -{2} (?!-)/,
    // Comments are scanned, which is the difference from the em-dash rule
    // above. That rule asks what a customer reads, so it strips comments to
    // see only copy. This one asks how we write, and every line the sweep
    // fixed was a comment, so stripping them would have left it with nothing
    // to find.
    // The documentation roots are here too. Pinning only U+2014 there would
    // repeat the mistake this rule exists to fix: the ASCII form is the same
    // punctuation and passed two green runs before the rule was written.
    ext: /\.(ts|tsx|js|jsx|mjs|mts|md|prisma|example)$/,
    scan: [...PROSE_SCAN, ...DOC_SCAN],
    skip: DOC_SYNTAX_DASH,
    allowMarker: ASCII_DASH_ALLOW_MARKER,
  },
];

/**
 * A file's source with comments blanked out, one output line per input line so
 * violation line numbers stay true.
 *
 * Comment ranges come from the TypeScript parser rather than a regex, because
 * a regex cannot tell a comment from a string that merely contains one.
 * A regex strip blanks from any comment opener to the next closer, wherever
 * either happens to sit, and a glob or a CSS snippet in a string literal
 * supplies both:
 *
 *   export const GLOB = "src/[*][*]/[*].ts /[*] not a comment";
 *   export const COPY = "Deposit <em dash> Northstar";   // never scanned
 *   export const CLOSER = "*" + "/";
 *
 * Everything between is deleted before matching, so COPY is not a false
 * positive: it is copy the gate reports clean because it never saw it. That is
 * the one failure this gate exists to prevent, so the strip has to parse.
 *
 * Trailing comments are blanked too, which the regex could not do safely (it
 * skipped any line not starting with `//`, so that a `https://` in code was
 * never mistaken for one). A parser has no such ambiguity. The marker is still
 * read from the RAW lines by markedAbove, so blanking the comment it lives in
 * does not clear it.
 */
/**
 * CSS has exactly one comment form and nothing ambiguous inside it, so it gets
 * a scanner rather than the TypeScript parser below.
 *
 * Handing a stylesheet to createSourceFile produces a parse-error tree, and
 * the token walk that finds a comment attached to a `|` depends on that tree
 * being real. A scanner cannot be wrong about a block comment in a language
 * that has no other comment form and no template literal to hide one in.
 */
function cssCommentRanges(source) {
  const ranges = [];
  const comment = /\/\*[\s\S]*?\*\//g;
  for (let hit = comment.exec(source); hit; hit = comment.exec(source)) {
    ranges.push({ pos: hit.index, end: hit.index + hit[0].length });
  }
  return ranges;
}

function commentRanges(source, filePath) {
  if (/\.css$/.test(filePath)) return cssCommentRanges(source);

  const sourceFile = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    /* setParentNodes */ true,
    /\.tsx$/.test(filePath) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

  const ranges = [];
  const seen = new Set();
  const collect = (found) => {
    for (const range of found ?? []) {
      const key = `${range.pos}:${range.end}`;
      if (!seen.has(key)) {
        seen.add(key);
        ranges.push(range);
      }
    }
  };
  // getChildren, not forEachChild: every comment is leading trivia of exactly
  // one TOKEN, and forEachChild walks syntax nodes only. A doc comment between
  // two members of a union type belongs to the `|` before the second member,
  // which forEachChild never visits, so it survived the blanking and the
  // gate reported the module's own prose as copy. The token tree covers the
  // whole file, including the EOF token a trailing comment attaches to.
  const visit = (node) => {
    collect(ts.getLeadingCommentRanges(source, node.getFullStart()));
    collect(ts.getTrailingCommentRanges(source, node.getEnd()));
    for (const child of node.getChildren(sourceFile)) visit(child);
  };
  visit(sourceFile);

  ranges.sort((a, b) => a.pos - b.pos);
  return ranges;
}

/**
 * Blank one side of the comment ranges, keeping the other.
 *
 * Spaces, not deletion: newlines survive so line numbers stay true, and columns
 * stay put too, which is what lets a rule test the masked line while the
 * violation it reports still points at the real one.
 */
function mask(source, filePath, keep) {
  let out = "";
  let cursor = 0;
  const blank = (text) => text.replace(/[^\n]/g, " ");
  for (const range of commentRanges(source, filePath)) {
    if (range.pos < cursor) continue; // already inside a blanked range
    const before = source.slice(cursor, range.pos);
    const inside = source.slice(range.pos, range.end);
    out += keep === "comments" ? blank(before) + inside : before + blank(inside);
    cursor = range.end;
  }
  const tail = source.slice(cursor);
  out += keep === "comments" ? blank(tail) : tail;
  return out.split("\n");
}

const stripComments = (source, filePath) => mask(source, filePath, "code");

/**
 * A file's comments, with every line of code blanked out. The mirror of
 * stripComments: a rule about authored PROSE tests this, so a glyph inside a
 * string literal is invisible to it exactly as a glyph inside a comment is
 * invisible to the copy rule.
 */
const stripCode = (source, filePath) => mask(source, filePath, "comments");

function* walk(entry, ext) {
  const stat = statSync(entry);
  if (stat.isFile()) {
    if (ext.test(entry)) yield { type: "file", path: entry };
    return;
  }
  // Yield the directory itself so empty dirs are still checked by name.
  yield { type: "dir", path: entry };
  for (const child of readdirSync(entry, { withFileTypes: true })) {
    if (child.isDirectory()) {
      if (!SKIP_DIRS.has(child.name)) {
        yield* walk(path.join(entry, child.name), ext);
      }
    } else if (ext.test(child.name)) {
      yield { type: "file", path: path.join(entry, child.name) };
    }
  }
}

/**
 * True when `marker` appears on line `idx`, or in the unbroken block of comment
 * lines immediately above it.
 */
function markedAbove(lines, idx, marker) {
  if (lines[idx].includes(marker)) return true;
  for (let i = idx - 1; i >= 0; i -= 1) {
    const line = lines[i].trim();
    if (!line.startsWith("//") && !line.startsWith("*") && !line.startsWith("/*")) {
      return false;
    }
    if (lines[i].includes(marker)) return true;
  }
  return false;
}

export function checkDeGlm(rootDir) {
  const violations = [];
  // Resolved against THIS tree, once, before any file is read. Both the roots
  // to walk and each rule's claim on them are expanded from the same list, so
  // a rule cannot claim a root the walk never visits.
  const rootFiles = readdirSync(rootDir, { withFileTypes: true })
    .filter((child) => child.isFile() && SCAN_EXT.test(child.name))
    .map((child) => child.name)
    .sort();
  const expand = (roots) =>
    roots.flatMap((root) => (root === ROOT_FILES ? rootFiles : [root]));
  const claimed = new Map(
    RULES.map((rule) => [rule, new Set(expand(rule.scan ?? SCAN))]),
  );
  for (const target of new Set(expand(ALL_SCAN))) {
    const abs = path.join(rootDir, target);
    if (!existsSync(abs)) continue;
    // Whether this root is part of the shipped product. The directory-name
    // check below asks whether a tenant would READ the name in a URL, which is
    // only true of the product tree, so widening the roots for a prose rule
    // must not widen that check with it.
    const productRoot = SCAN.includes(target);
    // A content root brings its own extensions; every other root is code.
    for (const entry of walk(abs, EXT_BY_ROOT.get(target) ?? SCAN_EXT)) {
      const rel = path.relative(rootDir, entry.path).split(path.sep).join("/");
      if (entry.type === "dir") {
        // Do not flag the SCAN roots themselves (e.g. "app"), only descendants.
        if (rel === "" || rel === target) continue;
        if (!productRoot) continue;
        const base = path.basename(entry.path);
        if (DIR_NAME_RE.test(base)) {
          violations.push({
            file: rel,
            line: 1,
            message:
              "donor token in directory name (tenant-visible URL segment): rename it",
          });
        }
        continue;
      }
      const source = readFileSync(entry.path, "utf8");
      const lines = source.split("\n");
      // Parsing is only needed by a rule that strips comments, and stripping
      // only ever REMOVES text: a pattern absent from the raw line cannot
      // appear in the stripped copy. So the raw line is tested first and a
      // file no stripping rule could hit is never parsed.
      let stripped = null;
      let commentsOnly = null;
      const code = () => (stripped ??= stripComments(source, entry.path));
      const comments = () =>
        (commentsOnly ??= stripCode(source, entry.path));
      lines.forEach((line, idx) => {
        for (const rule of RULES) {
          // Roots first, before anything that could parse the file: a rule
          // that does not claim this root must not make its files pay for the
          // check, and stripComments() is the expensive one.
          if (!claimed.get(rule).has(target)) continue;
          if (rule.ext && !rule.ext.test(entry.path)) continue;
          if (rule.allowFiles?.has(rel)) continue;
          // A path the rule does not reach, such as a preserved record.
          if (rule.skipPaths?.test(rel)) continue;
          // A line whose token is required syntax rather than punctuation.
          if (rule.skip?.test(line)) continue;
          // The marker is read from the RAW lines, because it lives in the
          // comment the stripped copy has already removed. It counts on the
          // offending line, or anywhere in the run of comment lines directly
          // above it: the reason usually wants more than one line, and the
          // marker should not have to be the last thing written.
          if (rule.allowMarker && markedAbove(lines, idx, rule.allowMarker)) {
            continue;
          }
          if (!rule.re.test(line)) continue;
          if (rule.stripComments && !rule.re.test(code()[idx])) continue;
          if (rule.commentsOnly && !rule.re.test(comments()[idx])) continue;
          violations.push({ file: rel, line: idx + 1, message: rule.name });
        }
      });
    }
  }
  return { violations };
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const { violations } = checkDeGlm(process.cwd());
  if (violations.length > 0) {
    for (const v of violations) {
      console.error(`${v.file}:${v.line}  ${v.message}`);
    }
    console.error(`check:de-glm ✗ ${violations.length} violation(s)`);
    process.exit(1);
  }
  console.log("check:de-glm ✓ no GLM literals, stale seams, or dash punctuation");
}
