/**
 * The generalizing half of the section-permissions work.
 *
 * Wiring sixteen sections today does not stop the seventeenth URL from
 * shipping outside the gate tomorrow, and this repository has re-learned that
 * lesson with money inputs (lib/money-input-scan.ts), synthetic totals, and
 * list payloads. So the classification is made mandatory rather than
 * encouraged: every page under app/app and every route under app/api must
 * resolve to a section or to an explicit, reasoned ungated entry in
 * lib/section-permissions.ts. Anything else is a build failure.
 *
 * Why a path classification rather than "the file must call a helper": the two
 * enforcement seams are central (app/app/layout.tsx for pages,
 * lib/route-tenant.ts for routes), so a new file is already gated the moment
 * it exists. What a new file can still do is land on a URL nobody classified,
 * where `decidePathAccess` returns unclassified. That fails closed at runtime
 * (a member simply cannot reach it), which is safe but silent, and a section
 * nobody can open looks like a bug rather than a decision. This scanner turns
 * that silence into a failed check with the file, the URL, and the fix.
 *
 * It also catches the opposite mistake: an entry in either table that no
 * longer matches any file, which is how a stale prefix quietly stops
 * protecting the tree it was written for.
 *
 * And it catches the two halves of one surface disagreeing. A handful of
 * routes enter the tenant scope through withAppTenant rather than the wrapper
 * that derives the section from the URL, so they name their section by hand.
 * That hand-written copy can say something the table does not, which is how
 * /api/app/intake came to require `pipeline` while the only page that posts to
 * it, /app/estimator/intake, needed `estimates`: a member could open the page,
 * paste a brief, and be refused at the button.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import {
  GATED_PATHS,
  UNGATED_PATHS,
  resolveSection,
} from "./section-permissions";

export interface SectionGuardFinding {
  file: string;
  url: string;
  message: string;
}

export interface SectionGuardReport {
  /** Files whose URL no table entry covers. */
  unclassified: SectionGuardFinding[];
  /**
   * API routes sitting in a gated tree with neither enforcement seam. The page
   * tree needs no equivalent: app/app/layout.tsx wraps every page there is.
   */
  unenforced: SectionGuardFinding[];
  /**
   * Routes that call `requireSection("x")` where the table says their URL is
   * some other section.
   *
   * A route that declares its own section is saying the same thing twice, and
   * the two copies can disagree. Nothing reconciles them at runtime: the
   * declaration is what actually runs for these routes (they enter through
   * withAppTenant, so lib/route-tenant.ts never reads the table for them),
   * while the table is what app/app/layout.tsx enforces on the PAGES in the
   * same tree. So a disagreement is not a stricter gate, it is one surface
   * needing two different grants: the page opens and the button does not.
   */
  misdeclared: SectionGuardFinding[];
  /** Table entries that match no file on disk. */
  staleEntries: { prefix: string; table: "gated" | "ungated" }[];
  /**
   * Prefixes listed more than once, across both tables.
   *
   * staleEntries cannot see these: it asks whether a prefix matched any file,
   * and a duplicated prefix matches just as well as a single one. Two branches
   * that each classify the same new route produce exactly this, and git merges
   * them without a conflict because they are additions on different lines.
   * Harmless while both entries agree; when they disagree, resolveSection
   * silently picks one and the losing entry's section is never enforced.
   */
  duplicateEntries: {
    prefix: string;
    tables: ("gated" | "ungated")[];
    sections: (string | null)[];
  }[];
  /** Every URL examined, for tests that want to assert coverage. */
  urls: { file: string; url: string }[];
}

/** Either seam counts: the automatic wrapper, or an explicit declaration. */
const ENFORCEMENT_SEAM = /withTenantRoute|requireSection\s*\(/;

/** The section a route names when it declares one itself. */
const DECLARED_SECTION = /requireSection\s*\(\s*["']([a-z_]+)["']\s*\)/g;

/**
 * Local imports and re-exports, so enforcement one level down still counts.
 *
 * Two real shapes in this repository need it: the share endpoints, which are
 * `createShareHandlers(...)` from lib/share-route-handler.ts (that factory
 * wraps every handler in withTenantRoute), and the cinematography route, which
 * is a bare `export { POST } from "../plans/extract/route"`. Both are enforced;
 * a scanner that only read the route file itself would call them naked and
 * train people to ignore it.
 */
const LOCAL_IMPORT = /(?:from|import)\s*\(?\s*["']((?:\.|@\/)[^"']+)["']/g;

const PAGE_ROOT = path.join("app", "app");
const API_ROOT = path.join("app", "api");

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
    else out.push(full);
  }
  return out;
}

/**
 * File path → the URL it serves.
 *
 * Route groups `(name)` contribute nothing to the URL, and dynamic segments
 * `[id]` / `[...rest]` are replaced with a placeholder. The placeholder never
 * matters: prefix matching only ever reads the segments ABOVE a dynamic one,
 * because a section is decided by the tree a file sits in, not by the id it
 * receives.
 */
export function urlForAppFile(relativePath: string): string | null {
  const normalized = relativePath.split(path.sep).join("/");
  const isPage = /\/page\.tsx$/.test(normalized);
  const isRoute = /\/route\.ts$/.test(normalized);
  if (!isPage && !isRoute) return null;

  const segments = normalized
    .replace(/\/(page\.tsx|route\.ts)$/, "")
    .split("/")
    .slice(1) // drop the leading "app" directory, which is the router root
    .filter((segment) => !/^\(.*\)$/.test(segment))
    .map((segment) => (/^\[.*\]$/.test(segment) ? "_" : segment));

  return `/${segments.join("/")}` || "/";
}

/** Resolve a local import specifier to a file on disk, or null. */
function resolveLocal(root: string, fromFile: string, spec: string): string | null {
  const base = spec.startsWith("@/")
    ? path.join(root, spec.slice(2))
    : path.resolve(path.dirname(fromFile), spec);
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, "index.ts"),
    path.join(base, "route.ts"),
  ]) {
    try {
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      // Not this shape; try the next.
    }
  }
  return null;
}

function readSource(file: string): string | null {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

/**
 * The sections a route file declares in its OWN source. Deliberately not
 * followed through imports the way `enforcesSection` is: a section named in a
 * shared helper belongs to whatever URL calls it, so it says nothing about
 * this one.
 */
function declaredSections(file: string): string[] {
  const source = readSource(file);
  if (source === null) return [];
  const found: string[] = [];
  DECLARED_SECTION.lastIndex = 0;
  for (let m = DECLARED_SECTION.exec(source); m; m = DECLARED_SECTION.exec(source)) {
    found.push(m[1]);
  }
  return found;
}

/** True when the file, or something it imports one level down, enforces. */
function enforcesSection(root: string, file: string): boolean {
  const source = readSource(file);
  if (source === null) return false;
  if (ENFORCEMENT_SEAM.test(source)) return true;

  LOCAL_IMPORT.lastIndex = 0;
  for (let m = LOCAL_IMPORT.exec(source); m; m = LOCAL_IMPORT.exec(source)) {
    const target = resolveLocal(root, file, m[1]);
    if (!target) continue;
    try {
      if (ENFORCEMENT_SEAM.test(readFileSync(target, "utf8"))) return true;
    } catch {
      // Unreadable import; it cannot be the thing enforcing.
    }
  }
  return false;
}

export function scanSectionGuard(root: string): SectionGuardReport {
  const files = [
    ...walk(path.join(root, PAGE_ROOT)),
    ...walk(path.join(root, API_ROOT)),
  ];

  const unclassified: SectionGuardFinding[] = [];
  const unenforced: SectionGuardFinding[] = [];
  const misdeclared: SectionGuardFinding[] = [];
  const urls: { file: string; url: string }[] = [];
  const matchedPrefixes = new Set<string>();

  for (const file of files) {
    const rel = path.relative(root, file);
    const url = urlForAppFile(rel);
    if (!url) continue;
    urls.push({ file: rel, url });

    const resolution = resolveSection(url);
    if (resolution.kind === "unclassified") {
      unclassified.push({
        file: rel,
        url,
        message:
          `${url} is not classified in lib/section-permissions.ts. Add it to ` +
          `GATED_PATHS with the section it belongs to, or to UNGATED_PATHS ` +
          `with the reason it needs no section.`,
      });
      continue;
    }
    matchedPrefixes.add(resolution.prefix);

    if (resolution.kind === "gated" && rel.startsWith(`${API_ROOT}${path.sep}`)) {
      for (const declared of declaredSections(file)) {
        if (declared === resolution.section) continue;
        misdeclared.push({
          file: rel,
          url,
          message:
            `${url} is gated as "${resolution.section}" in ` +
            `lib/section-permissions.ts, but this route calls ` +
            `requireSection("${declared}"). One of the two is wrong: a member ` +
            `holding "${resolution.section}" reaches the pages in that tree ` +
            `and is then refused here. Decide which section owns the surface ` +
            `and make both say it.`,
        });
      }
    }

    if (
      resolution.kind === "gated" &&
      rel.startsWith(`${API_ROOT}${path.sep}`) &&
      !enforcesSection(root, file)
    ) {
      unenforced.push({
        file: rel,
        url,
        message:
          `${url} is gated as "${resolution.section}" but neither seam guards ` +
          `it. Wrap the handlers in withTenantRoute (lib/route-tenant.ts), or ` +
          `call requireSection("${resolution.section}") at the top. If the ` +
          `route is genuinely public, move it to UNGATED_PATHS with the reason.`,
      });
    }
  }

  const staleEntries: SectionGuardReport["staleEntries"] = [];
  for (const entry of GATED_PATHS) {
    if (!matchedPrefixes.has(entry.prefix)) {
      staleEntries.push({ prefix: entry.prefix, table: "gated" });
    }
  }
  for (const entry of UNGATED_PATHS) {
    if (!matchedPrefixes.has(entry.prefix)) {
      staleEntries.push({ prefix: entry.prefix, table: "ungated" });
    }
  }

  // Both tables in one pass: a prefix appearing in each is the worst version
  // of this, since gated and ungated cannot both be right about it.
  const byPrefix = new Map<
    string,
    { tables: ("gated" | "ungated")[]; sections: (string | null)[] }
  >();
  for (const [table, entries] of [
    ["gated", GATED_PATHS],
    ["ungated", UNGATED_PATHS],
  ] as const) {
    for (const entry of entries) {
      const seen = byPrefix.get(entry.prefix) ?? { tables: [], sections: [] };
      seen.tables.push(table);
      seen.sections.push("section" in entry ? entry.section : null);
      byPrefix.set(entry.prefix, seen);
    }
  }
  const duplicateEntries: SectionGuardReport["duplicateEntries"] = [];
  for (const [prefix, seen] of byPrefix) {
    if (seen.tables.length > 1) {
      duplicateEntries.push({ prefix, ...seen });
    }
  }

  return {
    unclassified,
    unenforced,
    misdeclared,
    staleEntries,
    duplicateEntries,
    urls,
  };
}
