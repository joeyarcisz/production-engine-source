/**
 * Every fetch() the UI makes must reach a route handler that exports that verb.
 *
 * The bug this exists to prevent: components/vendors/PaymentAdvance.tsx POSTs
 * to /api/vendor-invoices/[id]/payment-status, and that route exported PATCH.
 * Next answers 405, the button showed "Could not move the payment", and the
 * whole handler behind it (concurrency guard, commitment ledger, paid-rate
 * history) had never run once from the product. Nothing failed at build time,
 * nothing failed in review, and the two files that disagreed both looked right
 * on their own. A ported UI plus a renamed handler is a shape this clone can
 * produce anywhere, so it is worth a build gate rather than a bug report.
 *
 * Scope, stated plainly: this is a LEXICAL check over literal fetch targets.
 *
 *   - It reads fetch("/api/...") and fetch(`/api/...`) in app/ and components/,
 *     taking `method:` from the options object when one is written inline and
 *     defaulting to GET when it is not, which is what fetch does.
 *   - It resolves the path against app/api/**, following [param] and [...rest]
 *     directories, and requires the resolved route.ts to export the verb.
 *   - An interpolated segment (`${x}`) can stand for a literal directory as
 *     well as a [param] one, /api/change-orders/${id}/${action} is a real
 *     call, so such a segment matches ANY child directory and the call passes
 *     when at least one candidate exports the verb. That is deliberately
 *     permissive: the point is to catch a call with no working target at all,
 *     not to prove every branch of a computed URL.
 *
 * It does NOT follow a URL built in a variable, a helper, or another module,
 * and it does not check request or response shapes. Those need dataflow this
 * does not attempt, and guessing produced false positives.
 */
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = process.cwd();
const API_ROOT = join(ROOT, "app", "api");

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next" || entry === ".git") continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx)$/.test(entry)) out.push(path);
  }
  return out;
}

/** fetch(<string literal>, <up to 200 chars of options>) */
const CALL = /fetch\(\s*(`[^`]*`|"[^"]*"|'[^']*')([\s\S]{0,200}?)\)/g;
const METHOD = /method:\s*["']([A-Za-z]+)["']/;

const calls = [];
for (const file of [...walk(join(ROOT, "app")), ...walk(join(ROOT, "components"))]) {
  const source = readFileSync(file, "utf8");
  for (const match of source.matchAll(CALL)) {
    const target = match[1].slice(1, -1);
    if (!target.startsWith("/api/")) continue;
    calls.push({
      file: relative(ROOT, file),
      method: (match[2].match(METHOD)?.[1] ?? "GET").toUpperCase(),
      // Drop the query string; an interpolation becomes a wildcard segment.
      path: target.split("?")[0].replace(/\$\{[^}]*\}/g, "*").replace(/\/+$/, ""),
    });
  }
}

const childDirs = (dir) =>
  readdirSync(dir).filter((entry) => statSync(join(dir, entry)).isDirectory());

/** Every route.ts a called path could land on. */
function resolveRoutes(pathname) {
  const segments = pathname.split("/").filter(Boolean).slice(1); // drop "api"
  // A catch-all swallows the segment that reached it and every segment after,
  // so it is a finished answer the moment it is seen. Collect those separately
  // from the directories still being walked, or a path that runs deeper than
  // the tree loses the catch-all it already matched.
  const matched = [];
  let dirs = [API_ROOT];
  for (const segment of segments) {
    const next = [];
    for (const dir of dirs) {
      const children = childDirs(dir);
      const catchAll = children.find((entry) => entry.startsWith("[..."));
      if (catchAll) matched.push(join(dir, catchAll, "route.ts"));
      if (segment === "*") {
        // Unknown at build time: any child directory is a candidate.
        next.push(...children.map((child) => join(dir, child)));
        continue;
      }
      if (children.includes(segment)) next.push(join(dir, segment));
      for (const child of children) {
        if (/^\[[^.].*\]$/.test(child)) next.push(join(dir, child));
      }
    }
    dirs = next;
    if (dirs.length === 0) break;
  }
  return [...dirs.map((dir) => join(dir, "route.ts")), ...matched].filter(existsSync);
}

const exportsVerb = (source, method) =>
  new RegExp(`export\\s+(?:const|async\\s+function|function)\\s+${method}\\b`).test(
    source,
  );

const failures = [];
for (const call of calls) {
  const routes = resolveRoutes(call.path);
  if (routes.length === 0) {
    failures.push(
      `${call.file}: fetch ${call.method} ${call.path} has no route handler under app/api. The call answers 404.`,
    );
    continue;
  }
  const served = routes.some((route) =>
    exportsVerb(readFileSync(route, "utf8"), call.method),
  );
  if (!served) {
    const where = routes.map((route) => relative(ROOT, route)).join(", ");
    failures.push(
      `${call.file}: fetch ${call.method} ${call.path} reaches ${where}, which does not export ${call.method}. The call answers 405.`,
    );
  }
}

if (failures.length) {
  console.error("check:fetch-methods FAILED\n");
  for (const failure of failures) console.error(`  - ${failure}`);
  console.error(
    "\nMake the handler and the caller agree on one verb. Match the donor route when there is one.",
  );
  process.exit(1);
}

console.log(
  `check:fetch-methods ✓ ${calls.length} literal fetch target(s) reach a handler that exports their verb`,
);
