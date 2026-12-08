/**
 * The third half of the build gate: what a page ASKS FOR against what its
 * section is allowed to have.
 *
 * lib/section-guard-scan.ts asks whether every URL is classified.
 * lib/admin-guard-scan.ts asks whether ADMIN_PATHS matches the guards that run.
 * Neither can see the failure this one is for, because it does not live in a
 * single file: a page is classified `documents`, it is allowed to open, and the
 * project picker on it calls /api/production/projects, which is `production`.
 * Both classifications are defensible. The screen is still broken, and the 403
 * arrives with nothing in it that explains why.
 *
 * 38 of those existed when this was written, across 13 pairs of sections. They
 * are fixed in SHARED_PATHS rather than by reclassifying either end, because
 * both ends are real: /api/pre-pro/holds belongs to `pre_pro` AND is driven
 * from a `production` page.
 *
 * WHAT IT READS, AND WHAT IT DELIBERATELY CANNOT. A page's own server component
 * queries Prisma inside the tenant scope and is not affected by any of this;
 * only the fetches matter. So this walks each page and the components it
 * imports (never lib/, which is shared by everything and would attribute half
 * the app to every page) and collects `fetch("/api/...")` calls, taking the
 * method off the init object when it is a literal.
 *
 * It is deliberately CONSERVATIVE. A fetch built from a variable, or given a
 * computed method, is skipped rather than guessed at. That makes the check
 * under-report rather than fail a build over a string it misread, which is the
 * right direction for something that gates every merge.
 */
import ts from "typescript";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import {
  SHARED_PATHS,
  decidePathAccess,
  resolveAdminPath,
  resolveSection,
  resolveSharedPath,
} from "./section-permissions";
import { urlForAppFile } from "./section-guard-scan";

export interface PageFetchFinding {
  file: string;
  page: string;
  call: string;
  message: string;
}

export interface PageFetchReport {
  /** Calls a page makes that its own section cannot make. */
  refused: PageFetchFinding[];
  /** SHARED_PATHS rows no page needs any more. */
  stale: { prefix: string; sections: readonly string[] }[];
  /** Every (page, method, path) that was resolved, for tests. */
  calls: { page: string; method: string; url: string }[];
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
    else out.push(full);
  }
  return out;
}

function resolveImport(root: string, from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = path.join(root, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
  else return null;
  for (const ext of [".tsx", ".ts", "/index.tsx", "/index.ts"]) {
    if (existsSync(base + ext)) return base + ext;
  }
  return existsSync(base) && statSync(base).isFile() ? base : null;
}

/**
 * The static text of a string or template literal, with `${...}` standing in as
 * one segment. A template is how every by-id fetch in this codebase is written,
 * and `*` in the tables matches exactly one segment, so the two line up.
 */
function literalPath(node: ts.Node): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  if (ts.isTemplateExpression(node)) {
    return [
      node.head.text,
      ...node.templateSpans.map((span) => `x${span.literal.text}`),
    ].join("");
  }
  return null;
}

/** Every `fetch("/api/...")` in one file, as "METHOD /path". */
function fetchesIn(file: string): string[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const out: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "fetch" &&
      node.arguments[0]
    ) {
      const url = literalPath(node.arguments[0]);
      if (url?.startsWith("/api/")) {
        let method = "GET";
        const init = node.arguments[1];
        if (init && ts.isObjectLiteralExpression(init)) {
          for (const property of init.properties) {
            if (
              ts.isPropertyAssignment(property) &&
              property.name.getText() === "method"
            ) {
              const named = literalPath(property.initializer);
              if (named) method = named.toUpperCase();
            }
          }
        }
        out.push(`${method} ${url.split("?")[0].replace(/\/+$/, "")}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

/** The page plus the components it renders. Never lib/. */
function reachableFetches(
  root: string,
  entry: string,
  seen = new Set<string>(),
): string[] {
  if (seen.has(entry)) return [];
  seen.add(entry);
  const out = [...fetchesIn(entry)];
  const source = ts.createSourceFile(
    entry,
    readFileSync(entry, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  for (const statement of source.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier)
    ) {
      continue;
    }
    const target = resolveImport(root, entry, statement.moduleSpecifier.text);
    if (!target) continue;
    const rel = path.relative(root, target);
    if (!rel.startsWith("components") && !rel.startsWith("app")) continue;
    out.push(...reachableFetches(root, target, seen));
  }
  return out;
}

export function scanPageFetches(root: string): PageFetchReport {
  const refused: PageFetchFinding[] = [];
  const calls: { page: string; method: string; url: string }[] = [];
  const needed = new Set<string>();

  for (const file of walk(path.join(root, "app", "app"))) {
    if (!file.endsWith("page.tsx")) continue;
    const rel = path.relative(root, file);
    const page = urlForAppFile(rel);
    if (!page) continue;
    const resolution = resolveSection(page);
    if (resolution.kind !== "gated") continue;
    // A page that already needs an administrator is not offered to a member at
    // all, so nothing it calls can surprise one.
    if (resolveAdminPath(page).required) continue;

    const holder = { role: "MEMBER", sections: [resolution.section] };
    for (const call of new Set(reachableFetches(root, file))) {
      const [method, url] = call.split(" ");
      calls.push({ page, method, url });

      // A route that needs the ROLE refuses this member whatever their
      // sections say, and an administrator holds every section, so a section
      // mismatch on it changes nobody's answer. 100 of the 138 apparent
      // mismatches were this, which is why it is tested before the section.
      if (resolveAdminPath(url, method).required) continue;

      // Which row, if any, is what let this call through. Recorded so a row
      // that stops having a caller is reported instead of quietly persisting.
      const shared = resolveSharedPath(url, method);
      if (shared?.sections.includes(resolution.section)) needed.add(shared.prefix);

      const decision = decidePathAccess(url, holder, method);
      if (decision.allow || decision.refusedBy !== "section") continue;
      refused.push({
        file: rel,
        page,
        call,
        message:
          `${page} is section \`${resolution.section}\` and calls ${call}, ` +
          `which is section \`${decision.section}\`. A member granted ` +
          `\`${resolution.section}\` can open the page and gets a 403 from ` +
          `the screen. Add the prefix to SHARED_PATHS with the method and the ` +
          `reason, or move the call.`,
      });
    }
  }

  const stale = SHARED_PATHS.filter((entry) => !needed.has(entry.prefix)).map(
    (entry) => ({ prefix: entry.prefix, sections: entry.sections }),
  );

  return { refused, stale, calls };
}
