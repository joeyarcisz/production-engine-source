#!/usr/bin/env node
/**
 * check:migration-drops guards against the two-deploy trap in a Prisma /
 * Vercel build: `vercel-build` runs `prisma migrate deploy` before the new
 * code serves, and Prisma selects every scalar column on a model, so the
 * PREVIOUS deployment's code keeps selecting a column (or table) a new
 * migration just dropped, until the new deploy goes Ready. That window 500'd
 * on "column does not exist" for PR #941 (commit 91996e77), which dropped
 * Deliverable.currentReviewRound and the DeliverableReview table.
 *
 * The safe path is two merges: first mark the field `@ignore` (the model
 * `@@ignore`) and stop using it, then drop it in a later PR. This gate
 * compares the new migrations at HEAD against the base schema (the schema
 * as it stood at BASE, before those migrations existed) and fails when a
 * dropped or renamed table/column is still mapped there and not ignored.
 *
 * Scope: this is a lexical check over migration.sql text and schema.prisma
 * model blocks. It does not run any SQL and does not require a database.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();
const MIGRATIONS_DIR = path.join(ROOT, "prisma", "migrations");

/**
 * Strips `--` line comments and `/* *\/` block comments from SQL text so
 * commented-out DROP statements are never mistaken for real hazards.
 */
export function stripSqlComments(sql) {
  let out = "";
  let i = 0;
  const n = sql.length;
  while (i < n) {
    if (sql[i] === "-" && sql[i + 1] === "-") {
      while (i < n && sql[i] !== "\n") i++;
      continue;
    }
    if (sql[i] === "/" && sql[i + 1] === "*") {
      i += 2;
      while (i < n && !(sql[i] === "*" && sql[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    out += sql[i];
    i++;
  }
  return out;
}

const IDENT = String.raw`(?:"[^"]+"|[A-Za-z_][A-Za-z0-9_]*)`;
const QUALIFIED_TABLE = new RegExp(`(?:${IDENT}\\.)?(${IDENT})`);

function unquote(ident) {
  if (ident.startsWith('"') && ident.endsWith('"')) return ident.slice(1, -1);
  return ident;
}

/**
 * Parses hazards (table drops, column drops, table renames, column renames)
 * out of one migration.sql's text (already comment-stripped). Returns an
 * array of { kind: "table" | "column", table, column? }.
 */
export function parseMigrationHazards(sqlNoComments) {
  const hazards = [];

  // DROP TABLE [IF EXISTS] "X"[, "Y", ...]
  const dropTableRe = new RegExp(
    `DROP\\s+TABLE\\s+(?:IF\\s+EXISTS\\s+)?(${QUALIFIED_TABLE.source}(?:\\s*,\\s*${QUALIFIED_TABLE.source})*)`,
    "gi",
  );
  for (const match of sqlNoComments.matchAll(dropTableRe)) {
    const list = match[1];
    for (const tableMatch of list.matchAll(new RegExp(QUALIFIED_TABLE.source, "g"))) {
      hazards.push({ kind: "table", table: unquote(tableMatch[1]) });
    }
  }

  // ALTER TABLE [IF EXISTS] [ONLY] "X" <actions, comma separated>
  const alterTableRe = new RegExp(
    `ALTER\\s+TABLE\\s+(?:IF\\s+EXISTS\\s+)?(?:ONLY\\s+)?${QUALIFIED_TABLE.source}\\s+([^;]+);`,
    "gi",
  );
  for (const match of sqlNoComments.matchAll(alterTableRe)) {
    const table = unquote(match[1]);
    const actionsText = match[2];
    const actions = splitAlterActions(actionsText);
    for (const action of actions) {
      const dropColMatch = action.match(
        new RegExp(`^\\s*DROP\\s+COLUMN\\s+(?:IF\\s+EXISTS\\s+)?${IDENT}`, "i"),
      );
      if (dropColMatch) {
        const colMatch = action.match(new RegExp(`DROP\\s+COLUMN\\s+(?:IF\\s+EXISTS\\s+)?(${IDENT})`, "i"));
        if (colMatch) hazards.push({ kind: "column", table, column: unquote(colMatch[1]) });
        continue;
      }
      const renameColMatch = action.match(
        new RegExp(`^\\s*RENAME\\s+COLUMN\\s+(${IDENT})\\s+TO\\s+${IDENT}`, "i"),
      );
      if (renameColMatch) {
        hazards.push({ kind: "column", table, column: unquote(renameColMatch[1]) });
        continue;
      }
      const renameTableMatch = action.match(new RegExp(`^\\s*RENAME\\s+TO\\s+${IDENT}`, "i"));
      if (renameTableMatch) {
        hazards.push({ kind: "table", table });
        continue;
      }
    }
  }

  return hazards;
}

/**
 * Splits the action list of a single ALTER TABLE statement on top-level
 * commas, i.e. commas not inside a quoted identifier or parentheses.
 */
function splitAlterActions(text) {
  const actions = [];
  let depth = 0;
  let inQuote = false;
  let current = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') inQuote = !inQuote;
    if (!inQuote) {
      if (ch === "(") depth++;
      if (ch === ")") depth--;
      if (ch === "," && depth === 0) {
        actions.push(current);
        current = "";
        continue;
      }
    }
    current += ch;
  }
  if (current.trim()) actions.push(current);
  return actions;
}

/**
 * Parses a schema.prisma text into a map of tableName -> { ignored,
 * columns: Map<columnName, { ignored }> }. Only scalar/enum fields count as
 * columns; relation fields (whose type is another model name) are skipped.
 */
export function parseSchemaMap(schemaText) {
  const lines = schemaText.split("\n");
  const modelNames = new Set();
  for (const line of lines) {
    const open = line.match(/^\s*model\s+([A-Za-z0-9_]+)\s*\{/);
    if (open) modelNames.add(open[1]);
  }

  const tables = new Map(); // tableName -> { ignored, columns }
  let current = null; // { name, tableName, ignored, columns }

  const flush = () => {
    if (!current) return;
    tables.set(current.tableName, {
      ignored: current.ignored,
      columns: current.columns,
    });
    current = null;
  };

  for (const rawLine of lines) {
    const line = rawLine;
    const open = line.match(/^\s*model\s+([A-Za-z0-9_]+)\s*\{/);
    if (open) {
      current = {
        name: open[1],
        tableName: open[1],
        ignored: false,
        columns: new Map(),
      };
      continue;
    }
    if (!current) continue;
    if (/^\s*\}/.test(line)) {
      flush();
      continue;
    }
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("///")) continue;

    if (trimmed.startsWith("@@")) {
      const mapMatch = trimmed.match(/^@@map\("([^"]+)"\)/);
      if (mapMatch) current.tableName = mapMatch[1];
      if (/^@@ignore\b/.test(trimmed)) current.ignored = true;
      continue;
    }

    // Field line: `name  Type  attrs...`
    const fieldMatch = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s+([A-Za-z0-9_]+)(\?|\[\])?\s*(.*)$/);
    if (!fieldMatch) continue;
    const [, fieldName, fieldType, , attrs] = fieldMatch;
    if (modelNames.has(fieldType)) continue; // relation field
    const colMapMatch = attrs.match(/@map\("([^"]+)"\)/);
    const columnName = colMapMatch ? colMapMatch[1] : fieldName;
    const ignored = /@ignore\b/.test(attrs);
    current.columns.set(columnName, { ignored });
  }
  flush();

  return tables;
}

/**
 * Evaluates one hazard against the base schema map. Returns null when the
 * hazard is safe (table/column not mapped, or ignored). Returns a failure
 * descriptor otherwise.
 */
export function evaluateHazard(hazard, schemaMap) {
  const table = schemaMap.get(hazard.table);
  if (!table) return null; // base schema does not map this table at all

  if (hazard.kind === "table") {
    if (table.ignored) return null;
    return { table: hazard.table, column: null };
  }

  if (table.ignored) return null; // whole model ignored, columns don't matter
  const column = table.columns.get(hazard.column);
  if (!column) return null; // base schema does not map this column
  if (column.ignored) return null;
  return { table: hazard.table, column: hazard.column };
}

/**
 * Looks for the escape hatch line in the raw (non-comment-stripped)
 * migration text, so the reason inside the `--` comment is preserved.
 */
export function findEscapeHatch(rawSql) {
  const match = rawSql.match(/^\s*--\s*deploy-window-accepted:\s*(.+)$/m);
  if (!match) return null;
  const reason = match[1].trim();
  return reason.length > 0 ? reason : null;
}

function git(args, cwd) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

function resolveBase(baseRef, cwd) {
  try {
    return git(["rev-parse", "--verify", `${baseRef}^{commit}`], cwd);
  } catch {
    return null;
  }
}

function listMigrationDirsAtRef(ref, cwd) {
  let output;
  try {
    output = git(["ls-tree", "--name-only", ref, "prisma/migrations/"], cwd);
  } catch {
    return new Set();
  }
  return new Set(
    output
      .split("\n")
      .filter(Boolean)
      .map((entry) => path.basename(entry))
      .filter((name) => name !== "migration_lock.toml"),
  );
}

function listMigrationDirsOnDisk(dir) {
  if (!existsSync(dir)) return new Set();
  return new Set(
    readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name),
  );
}

function getMigrationSqlAtRef(ref, dirName, cwd) {
  return git(["show", `${ref}:prisma/migrations/${dirName}/migration.sql`], cwd);
}

function getMigrationSqlOnDisk(dirName) {
  return readFileSync(path.join(MIGRATIONS_DIR, dirName, "migration.sql"), "utf8");
}

function getSchemaAtRef(ref, cwd) {
  return git(["show", `${ref}:prisma/schema.prisma`], cwd);
}

function parseArgs(argv) {
  const args = { base: process.env.MIGRATION_DROP_BASE || "origin/main", head: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--base") args.base = argv[++i];
    else if (argv[i] === "--head") args.head = argv[++i];
  }
  return args;
}

function main() {
  const { base, head } = parseArgs(process.argv.slice(2));
  const cwd = ROOT;

  const resolvedBase = resolveBase(base, cwd);
  if (!resolvedBase) {
    console.error(
      `check:migration-drops: base ref "${base}" does not resolve to a commit ` +
        `(git rev-parse --verify failed). Fetch it or pass --base <ref> / ` +
        `MIGRATION_DROP_BASE.`,
    );
    // Exit 2, not 1: a setup failure must never read as "found a drop".
    process.exit(2);
  }

  const baseDirs = listMigrationDirsAtRef(resolvedBase, cwd);
  const headDirs = head ? listMigrationDirsAtRef(head, cwd) : listMigrationDirsOnDisk(MIGRATIONS_DIR);

  const newDirs = [...headDirs].filter((name) => !baseDirs.has(name)).sort();

  if (newDirs.length === 0) {
    console.log("check:migration-drops: no new migrations vs " + base + ". OK.");
    process.exit(0);
  }

  const baseSchemaText = getSchemaAtRef(resolvedBase, cwd);
  const schemaMap = parseSchemaMap(baseSchemaText);

  let failures = 0;
  let accepted = 0;

  for (const dirName of newDirs) {
    let rawSql;
    try {
      rawSql = head ? getMigrationSqlAtRef(head, dirName, cwd) : getMigrationSqlOnDisk(dirName);
    } catch (err) {
      console.error(`check:migration-drops: could not read prisma/migrations/${dirName}/migration.sql: ${err.message}`);
      process.exit(2);
    }

    const escapeReason = findEscapeHatch(rawSql);
    const cleaned = stripSqlComments(rawSql);
    const hazards = parseMigrationHazards(cleaned);

    for (const hazard of hazards) {
      const failure = evaluateHazard(hazard, schemaMap);
      if (!failure) continue;

      const target = failure.column ? `${failure.table}.${failure.column}` : `table ${failure.table}`;
      const message =
        `prisma/migrations/${dirName}/migration.sql: drops ${failure.column ? `${failure.table}.${failure.column}` : failure.table} ` +
        `(or table ${failure.table}), which the base schema still maps; the serving deployment ` +
        `still selects it until this build goes Ready. Mark it @ignore (@@ignore for a model) ` +
        `and stop using it in one PR, then drop it in a later one.`;

      if (escapeReason) {
        console.log(`check:migration-drops: ACCEPTED (deploy-window-accepted): ${target} in ${dirName}. Reason: ${escapeReason}`);
        accepted++;
      } else {
        console.error(`check:migration-drops: FAIL ${message}`);
        failures++;
      }
    }
  }

  if (failures > 0) {
    console.error(
      `check:migration-drops: ${failures} hazard(s) across ${newDirs.length} new migration(s) vs ${base}.`,
    );
    process.exit(1);
  }

  console.log(
    `check:migration-drops: ${newDirs.length} new migration(s) vs ${base}, no unignored drops` +
      (accepted > 0 ? ` (${accepted} accepted via escape hatch)` : "") +
      ".",
  );
  process.exit(0);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
