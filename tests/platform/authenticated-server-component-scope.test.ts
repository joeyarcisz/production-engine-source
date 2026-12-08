import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { extname, resolve } from "node:path";

const TENANT_DATA_ACCESS =
  /@\/lib\/prisma|@\/lib\/project-financials|\bgetActiveProject\s*\(/;

test("every tenant-data server component enters its own durable scope", () => {
  const components = collectComponentFiles(resolve("components"));
  const dataComponents = components.filter((component) =>
    TENANT_DATA_ACCESS.test(readFileSync(component, "utf8")),
  );
  assert.ok(dataComponents.length >= 7);

  for (const component of dataComponents) {
    const source = readFileSync(component, "utf8");
    const usesPageWrapper = /\brunPageInTenantScope\b/.test(source);
    const usesExplicitScope =
      /\bgetPageTenant\b/.test(source) &&
      /\b(?:withTenant|runWithTenant)\s*\(/.test(source);
    assert.ok(
      usesPageWrapper || usesExplicitScope,
      `${component} reads tenant data without a durable component scope`,
    );
  }
});

test("nested donor server components re-enter tenant scope after lazy rendering", () => {
  const nestedComponents = [
    resolve("components/admin/PreferredRatesList.tsx"),
    resolve(
      "app/app/people/[id]/sections/EngagementDetailSection.tsx",
    ),
  ];

  for (const component of nestedComponents) {
    const source = readFileSync(component, "utf8");
    assert.match(source, /\brunPageInTenantScope\b/);
  }
});

function collectComponentFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = resolve(directory, entry.name);
    if (entry.isDirectory()) return collectComponentFiles(fullPath);
    return extname(entry.name) === ".tsx" ? [fullPath] : [];
  });
}
