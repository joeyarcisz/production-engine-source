/**
 * Stack separation (Phase 5, drift D3 / C-note). The MARKETING estimator
 * (app/estimator + app/api/estimates/ai, unauthed, no persist) must be
 * STRUCTURALLY unable to reach tenant scope. Proven over the TRANSITIVE import
 * closure of the marketing stack (not just the entry files): no file the stack
 * imports may be the scoped Prisma client, the tenant context, the session
 * seam, tenant persistence, or the intake pipeline, and the tenant route
 * (/api/app/) must not appear anywhere in the closure, so the shared
 * AIEstimatePanel's default endpoint cannot silently repoint. The TENANT
 * estimator (app/app/estimator + app/api/app/estimates/ai) is the only stack
 * that persists TENANT data. (Gate-0 growth: the marketing stack's share and
 * lead capture persist PLATFORM rows via separate routes, app/api/estimator/*,
 * which are fetch targets, not imports, and stay outside this closure; the
 * generation route's rate limits ride lib/marketing-rate-limit.ts on the raw
 * pool, the same sanctioned path as lib/estimator-kb.)
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

const root = process.cwd();

// Entry files of the marketing (public, no-persist) estimator stack.
const MARKETING_ENTRY_FILES = [
  "app/estimator/page.tsx",
  "app/estimator/EstimatorClient.tsx",
  "app/api/estimates/ai/route.ts",
];

// Repo files that ARE tenant-scope machinery: reaching any of these from the
// marketing closure is a leak. (lib/estimator-kb is the sanctioned exception:
// the platform-shared KB on the raw pg pool, baseline-only by design.)
const FORBIDDEN_FILES = [
  "lib/prisma.ts",
  "lib/tenant-context.ts",
  "lib/tenant-scope.ts",
  "lib/app-auth.ts",
  "lib/tenant-gate.ts",
  "lib/estimator-persistence.ts",
  "lib/estimates.ts",
];
const FORBIDDEN_DIRS = ["lib/intake/", "lib/ai/"];

// Source tokens banned anywhere in the closure.
const BANNED_TOKENS = ["withAppTenant", "getPageTenant", "runWithTenant", "requireTenant", "prismaUnsafe", "/api/app/"];

/** Resolve an import specifier to a repo-relative file, or null for bare/npm. */
function resolveImport(fromRel: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = spec.slice(2);
  else if (spec.startsWith(".")) base = path.join(path.dirname(fromRel), spec);
  else return null; // bare specifier (npm package)
  base = path.normalize(base).split(path.sep).join("/");
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) {
    if (existsSync(path.join(root, candidate)) && /\.(ts|tsx)$/.test(candidate)) return candidate;
  }
  return null;
}

/** BFS the local-import closure starting from the entry files. */
function importClosure(entries: string[]): Map<string, string> {
  const visited = new Map<string, string>(); // rel path → source
  const queue = [...entries];
  const importRe = /(?:import|export)\s[^;]*?from\s+["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)/g;
  while (queue.length > 0) {
    const rel = queue.shift()!;
    if (visited.has(rel)) continue;
    const abs = path.join(root, rel);
    if (!existsSync(abs)) continue;
    const src = readFileSync(abs, "utf8");
    visited.set(rel, src);
    for (let m = importRe.exec(src); m; m = importRe.exec(src)) {
      const resolved = resolveImport(rel, m[1] ?? m[2]);
      if (resolved && !visited.has(resolved)) queue.push(resolved);
    }
  }
  return visited;
}

describe("marketing estimator cannot reach tenant scope", () => {
  const closure = importClosure(MARKETING_ENTRY_FILES);

  test("the closure is non-trivial (walk actually resolved imports)", () => {
    for (const entry of MARKETING_ENTRY_FILES) {
      assert.ok(closure.has(entry), `entry missing from closure: ${entry}`);
    }
    // Sanity: the route's known imports must have been followed.
    assert.ok([...closure.keys()].some((f) => f.startsWith("lib/")), "closure should include lib/ files");
  });

  test("no tenant-scope module is reachable from the marketing stack", () => {
    for (const rel of closure.keys()) {
      assert.ok(!FORBIDDEN_FILES.includes(rel), `marketing closure reaches tenant-scope module: ${rel}`);
      for (const dir of FORBIDDEN_DIRS) {
        assert.ok(!rel.startsWith(dir), `marketing closure reaches ${dir}: ${rel}`);
      }
    }
  });

  test("no banned token appears anywhere in the closure", () => {
    for (const [rel, src] of closure) {
      for (const token of BANNED_TOKENS) {
        assert.ok(!src.includes(token), `${rel} contains "${token}" (marketing → tenant-scope leak)`);
      }
    }
  });

  test("the shared AIEstimatePanel defaults to the PUBLIC route", () => {
    const src = readFileSync(path.join(root, "components/AIEstimatePanel.tsx"), "utf8");
    assert.match(src, /api\s*=\s*["']\/api\/estimates\/ai["']/, "AIEstimatePanel default api must stay public");
  });

  test("the tenant route DOES gate on the session seam (boundary is real)", () => {
    const src = readFileSync(path.join(root, "app/api/app/estimates/ai/route.ts"), "utf8");
    assert.ok(src.includes("withAppTenant"), "tenant route must enter tenant scope via withAppTenant");
  });
});
