import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const TENANT_DATA_ACCESS = /@\/lib\/prisma|\bgetActiveProject\s*\(/;

test("every authenticated server page enters the durable tenant scope", () => {
  const pages = collectPageFiles(resolve("app/app"));
  const dataPages = pages.filter((page) =>
    TENANT_DATA_ACCESS.test(readFileSync(page, "utf8")),
  );
  assert.ok(dataPages.length > 100);

  for (const page of dataPages) {
    const source = readFileSync(page, "utf8");
    const usesPageWrapper = /\brunPageInTenantScope\b/.test(source);
    const usesExplicitScope =
      /\bgetPageTenant\b/.test(source) &&
      /\b(?:withTenant|runWithTenant)\s*\(/.test(source);
    // Third durable form, used by pages that stream part of their body behind
    // an in-page <Suspense>: resolvePageTenantContext (lib/page-tenant.ts)
    // resolves the session and the workspace timezone ONCE, above the
    // boundary, and the page re-enters that context with withTenant for each
    // pass. Equivalent to runPageInTenantScope, minus the repeated auth and
    // TenantConfig reads that would undo the streaming.
    const usesResolvedScope =
      /\bresolvePageTenantContext\b/.test(source) &&
      /\b(?:withTenant|runWithTenant)\s*\(/.test(source);
    assert.ok(
      usesPageWrapper || usesExplicitScope || usesResolvedScope,
      `${page} reads tenant data without a durable page tenant scope`,
    );
  }
});

function collectPageFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = resolve(directory, entry.name);
    if (entry.isDirectory()) return collectPageFiles(fullPath);
    return entry.name === "page.tsx" ? [fullPath] : [];
  });
}
