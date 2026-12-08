/**
 * The generalizing half of the list-payload fix.
 *
 * Paginating /app/locations and /app/production/cast does not stop the next
 * list page from shipping the whole table, and this repository has already
 * re-learned that class of lesson more than once. /app/locations read
 * `findMany({ take: 2000 })` with NO select, so every column of up to 2,000
 * LocationListing rows, including the raw scrape payload and the images
 * JSON, crossed the wire to render 51 cards.
 *
 * This scanner reports two shapes of `findMany` under a workspace route:
 *
 *  1. Neither a row cap (`take:`) nor a column projection (`select:`). Such a
 *     read is unbounded in both dimensions: the table decides the payload.
 *  2. A cap of BULK_TAKE rows or more with no projection. A number that large
 *     is not a page, it is "the whole table, probably". That is exactly the
 *     shape /app/locations shipped, and a rule that only looked for a missing
 *     `take:` would have waved it through.
 *
 * Reads inside a dynamic route segment (`[id]`, `[briefId]`, ...) are skipped.
 * Those are scoped to one parent record: one project's holds, one call
 * sheet's rows, so their row count is bounded by that record, not by the
 * business.
 *
 * Only the bounds on the read ITSELF count. A relation's own `take:` or
 * `select:` inside an `include:` bounds that relation, not the parent, and
 * reading them as the parent's is how this scanner walked past /app/pipeline
 * loading every opportunity a workspace had ever recorded: the `activities`
 * relation carried `take: 6` and the `estimates` relation carried a `select:`,
 * and a flat text search for either key found one.
 *
 * Deliberately coarse, in the same spirit as lib/synthetic-money-scan.ts. The
 * scanner cannot tell a 12-row lookup table from a table that grows forever,
 * and pretending otherwise would make it a source of false confidence. What it
 * CAN do is guarantee the author of the next top-level list read had to think
 * about the payload: bound the query, or say which of the two maps below it
 * belongs in and why. That is the whole job.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/** Route trees whose pages a signed-in producer loads. */
export const LIST_SURFACE_ROOTS = ["app/app"];

/**
 * Reads that are unbounded on purpose, each with the reason. An entry here is
 * a claim that the row count is small and STAYS small. It is NOT a way to skip
 * the question, and it is not where a table that grows with the business goes.
 * That is KNOWN_UNBOUNDED_DEBT below.
 */
export const UNBOUNDED_READ_ALLOWLIST: Record<string, string> = {
  // A workspace's own posts. Authored by hand, tens of rows, and the manager
  // needs all of them to reorder and schedule.
  "app/app/blog/page.tsx":
    "hand-authored posts; the manager reorders across the whole set",
  // Unresolved reconciliation alerts. A backlog that grows here is the signal
  // the page exists to show; capping it would hide the problem.
  "app/app/financials/qb-reconcile/page.tsx":
    "open alerts are the point of the page; a cap would hide the backlog",
  // The kanban's ACTIVE half only. A board that pages is not a board, and the
  // row count is bounded by how many jobs a producer can carry at once rather
  // than by how long the workspace has existed. The half that DOES grow
  // forever, won, lost and deferred, is capped at CLOSED_WINDOW in the
  // same file, with its counts and dollars read from a groupBy so the cap
  // costs no accuracy.
  "app/app/pipeline/page.tsx":
    "active kanban columns; the closed half is windowed with groupBy totals",
  // Facet list for the vendor filter. The vendor list itself is paginated
  // above it.
  "app/app/vendors/page.tsx":
    "vendorCategory facet list; the vendor rows themselves are paginated",
  "app/app/vendors/categories/page.tsx":
    "hand-named vendor categories; the vendor rows themselves are paginated",
  // Rights windows expiring inside ninety days. The date range IS the bound,
  // and it is a tighter one than any row cap: what falls outside it is not
  // withheld, it is not the question the page asks.
  "app/app/traffic/rights/page.tsx":
    "bounded by a ninety-day endsAt window, not by row count",
};

/**
 * Reads that are unbounded and known to be, each with what grows it.
 *
 * Distinct from the allowlist above on purpose. That map means "small, and
 * stays small". This one means "this table grows with the business and the
 * page will eventually hurt", a register, not an exemption. Every entry
 * here is a page a workspace two years in pays for on every load.
 *
 * The register self-cleans: a test asserts every entry still produces a
 * finding, so bounding a page forces its line out of this map rather than
 * leaving a claim behind that stopped being true.
 *
 * It is empty, and that is the point. Every page that was on it is bounded now,
 * most of them by projection rather than by a row cap: a list whose client
 * searches and counts across the whole set cannot be paged without breaking the
 * search, but it can stop reading forty columns to draw eight. An empty
 * register means the next unbounded read has to be argued, either by bounding
 * it or by an allowlist entry that claims the row count stays small. Adding a
 * line here is not the cheap way out; it is a promise that someone comes back.
 */
export const KNOWN_UNBOUNDED_DEBT: Record<string, string> = {};

/**
 * A `take:` at or above this is a bulk read, not a page. Page sizes in this
 * repository are 50 (app/app/people, app/app/vendors); the locations library
 * read 2,000 rows at once.
 */
export const BULK_TAKE = 200;

export interface UnboundedListFinding {
  file: string;
  line: number;
  reason: "no take and no select" | "bulk take with no select";
  snippet: string;
}

function walk(dir: string, out: string[] = []): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx?$/.test(full)) out.push(full);
  }
  return out;
}

/** Repo-relative source files under the workspace route trees. */
export function listSurfaceFiles(root: string): string[] {
  const files: string[] = [];
  for (const dir of LIST_SURFACE_ROOTS) {
    for (const file of walk(path.join(root, dir))) {
      files.push(path.relative(root, file));
    }
  }
  return files.sort();
}

/** A read scoped to one parent record is bounded by that record. */
function isDynamicRoute(rel: string): boolean {
  return rel.split("/").some((segment) => segment.startsWith("["));
}

/**
 * Returns the `{ ... }` argument that begins at `open`, by brace matching.
 * Strings and comments are not parsed; a brace inside either would be rare in
 * a Prisma options object and would only ever make the scanner MORE eager,
 * never less.
 */
function optionsBlock(source: string, open: number): string {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}") {
      depth--;
      if (depth === 0) return source.slice(open, i + 1);
    }
  }
  return source.slice(open);
}

/**
 * The `take:` and `select:` that bound THIS read, ignoring the ones nested
 * inside an `include:`.
 *
 * A flat text search for either key reads a relation's own bounds as the
 * parent's. `/app/pipeline` was the proof: it read every opportunity a
 * workspace had ever recorded with no cap and no projection, and the scanner
 * walked past it because the `activities` relation inside its `include:`
 * carried `take: 6` and the `estimates` relation carried a `select:`. The
 * nested bounds were real; they bounded the wrong thing.
 */
export function topLevelBounds(body: string): {
  hasSelect: boolean;
  takeLiteral: number | null;
  hasTake: boolean;
} {
  let depth = 0;
  let hasSelect = false;
  let hasTake = false;
  let takeLiteral: number | null = null;
  const key = /\b(select|take)\s*:\s*(\d+)?/g;
  let match: RegExpExecArray | null;
  let cursor = 0;
  while ((match = key.exec(body)) !== null) {
    // Depth at this key, counted from the last position walked.
    for (let i = cursor; i < match.index; i++) {
      const char = body[i];
      if (char === "{" || char === "[") depth++;
      else if (char === "}" || char === "]") depth--;
    }
    cursor = match.index;
    // depth 1 is the options object's own body: `findMany({ <here> })`.
    if (depth === 1) {
      if (match[1] === "select") hasSelect = true;
      else {
        hasTake = true;
        if (match[2] !== undefined) takeLiteral = Number(match[2]);
      }
    }
  }
  return { hasSelect, takeLiteral, hasTake };
}

/**
 * `findMany` calls on workspace surfaces with neither a row cap nor a column
 * projection. `root` is the repository root.
 */
export function scanUnboundedListReads(root: string): UnboundedListFinding[] {
  const findings: UnboundedListFinding[] = [];
  for (const rel of listSurfaceFiles(root)) {
    if (isDynamicRoute(rel)) continue;
    if (rel in UNBOUNDED_READ_ALLOWLIST) continue;

    let source: string;
    try {
      source = readFileSync(path.join(root, rel), "utf8");
    } catch {
      continue;
    }

    const call = /\.findMany\(\s*\{/g;
    let match: RegExpExecArray | null;
    while ((match = call.exec(source)) !== null) {
      const open = match.index + match[0].length - 1;
      const body = optionsBlock(source, open);
      const bounds = topLevelBounds(body);
      if (bounds.hasSelect) continue;

      let reason: UnboundedListFinding["reason"] | null = null;
      if (!bounds.hasTake) reason = "no take and no select";
      else if (bounds.takeLiteral !== null && bounds.takeLiteral >= BULK_TAKE) {
        reason = "bulk take with no select";
      }
      if (!reason) continue;

      findings.push({
        file: rel,
        line: source.slice(0, match.index).split("\n").length,
        reason,
        snippet: body.replace(/\s+/g, " ").trim().slice(0, 160),
      });
    }
  }
  return findings;
}
