/**
 * H4, the AsyncLocalStorage nested-scope guard in scripts/check-tenancy.mjs.
 *
 * A nested async Server Component renders in a LATER React pass, after the
 * parent page's runPageInTenantScope has already unwound, so a scoped Prisma
 * read in its body throws TenantContextError and 500s the page. The sibling
 * tests in this family (authenticated-{api,page,server-component}-scope)
 * assert the convention by grepping for the wrapper; this file drives the
 * static guard itself, including the two shapes a grep cannot see:
 *
 *  - the component reads through a lib/ loader, so the file never names
 *    `prisma` at all (components/admin/traffic/RightsStatusGrid.tsx shape);
 *  - the file DOES call runPageInTenantScope, but a later scoped read sits
 *    outside that callback (app/app/settings/page.tsx shape).
 *
 * Violations are planted in a temp fixture repo so this repo never holds one.
 */
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { checkTenancy } from "../../scripts/check-tenancy.mjs";

/** Substring unique to an H4 diagnostic. */
const H4 = "runs OUTSIDE any tenant scope";

const roots: string[] = [];

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

interface Fixture {
  /** repo-relative path -> file contents */
  [file: string]: string;
}

/** Build a temp repo with the REAL schema plus the given files, and scan it. */
function nestedScopeViolations(files: Fixture): Array<{ file: string; line: number }> {
  const root = mkdtempSync(path.join(tmpdir(), "pe-nested-scope-"));
  roots.push(root);
  mkdirSync(path.join(root, "prisma"), { recursive: true });
  cpSync(
    path.join(process.cwd(), "prisma", "schema.prisma"),
    path.join(root, "prisma", "schema.prisma"),
  );
  for (const [rel, contents] of Object.entries(files)) {
    const full = path.join(root, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, contents);
  }
  return checkTenancy(root)
    .violations.filter((v: { message: string }) => v.message.includes(H4))
    .map((v: { file: string; line: number }) => ({ file: v.file, line: v.line }));
}

const LOADER_UNSCOPED = `import { prisma } from "@/lib/prisma";
export async function loadEngagements(personId: string) {
  return prisma.booking.findMany({ where: { resourceId: personId } });
}
`;

const LOADER_SELF_SCOPING = `import { prisma } from "@/lib/prisma";
import { runPageInTenantScope } from "@/lib/page-tenant";
export async function loadEngagements(personId: string) {
  return runPageInTenantScope(() =>
    prisma.booking.findMany({ where: { resourceId: personId } }),
  );
}
`;

describe("H4: nested async Server Components must re-enter tenant scope", () => {
  test("the repo itself is clean, so the gate is usable", () => {
    const violations = checkTenancy(process.cwd()).violations.filter(
      (v: { message: string }) => v.message.includes(H4),
    );
    assert.deepEqual(
      violations.map((v: { file: string; line: number }) => `${v.file}:${v.line}`),
      [],
      "H4 must have zero false positives on the real tree or it will be disabled",
    );
  });

  test("a nested async component reading Prisma without its own scope fails", () => {
    const violations = nestedScopeViolations({
      "components/admin/EngagementList.tsx": `import { prisma } from "@/lib/prisma";

export default async function EngagementList({ personId }: { personId: string }) {
  const rows = await prisma.booking.findMany({ where: { resourceId: personId } });
  return <ul>{rows.map((r) => <li key={r.id}>{r.id}</li>)}</ul>;
}
`,
    });
    assert.equal(violations.length, 1);
    assert.equal(violations[0].file, "components/admin/EngagementList.tsx");
  });

  test("the self-scoping Body/wrapper pattern passes", () => {
    // The in-repo reference implementation:
    // components/admin/traffic/TrafficCockpitSummary.tsx.
    const violations = nestedScopeViolations({
      "components/admin/EngagementList.tsx": `import { prisma } from "@/lib/prisma";

async function EngagementListBody({ personId }: { personId: string }) {
  const rows = await prisma.booking.findMany({ where: { resourceId: personId } });
  return <ul>{rows.map((r) => <li key={r.id}>{r.id}</li>)}</ul>;
}

export default async function EngagementList(props: { personId: string }) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  return runPageInTenantScope(() => EngagementListBody(props));
}
`,
    });
    assert.deepEqual(violations, []);
  });

  test("an unscoped read reached through a lib loader fails, even with no `prisma` in the component", () => {
    const violations = nestedScopeViolations({
      "lib/engagements.ts": LOADER_UNSCOPED,
      "components/admin/EngagementList.tsx": `import { loadEngagements } from "@/lib/engagements";

export default async function EngagementList({ personId }: { personId: string }) {
  const rows = await loadEngagements(personId);
  return <ul>{rows.map((r) => <li key={r.id}>{r.id}</li>)}</ul>;
}
`,
    });
    assert.equal(violations.length, 1);
    assert.equal(violations[0].file, "components/admin/EngagementList.tsx");
  });

  test("a loader that enters scope itself does not taint its callers", () => {
    const violations = nestedScopeViolations({
      "lib/engagements.ts": LOADER_SELF_SCOPING,
      "components/admin/EngagementList.tsx": `import { loadEngagements } from "@/lib/engagements";

export default async function EngagementList({ personId }: { personId: string }) {
  const rows = await loadEngagements(personId);
  return <ul>{rows?.map((r) => <li key={r.id}>{r.id}</li>)}</ul>;
}
`,
    });
    assert.deepEqual(violations, []);
  });

  test("a scoped read placed AFTER the page's scope callback fails", () => {
    // The app/app/settings/page.tsx shape: the file does call
    // runPageInTenantScope, so a grep-based check passes it, but the second
    // read runs once the callback has already returned.
    const violations = nestedScopeViolations({
      "app/app/settings/page.tsx": `import { prisma } from "@/lib/prisma";
import { runPageInTenantScope } from "@/lib/page-tenant";

export default async function SettingsPage() {
  const tenant = await runPageInTenantScope(() => prisma.tenantConfig.findFirst());
  const connection = await prisma.quickBooksConnection.findFirst();
  return <main>{tenant?.id}{connection?.realmId}</main>;
}
`,
    });
    assert.deepEqual(
      violations.map((v) => v.line),
      [6],
    );
  });

  test("client components, type positions, and prose do not fire", () => {
    const violations = nestedScopeViolations({
      "components/admin/RateBadge.tsx": `"use client";
import { prisma } from "@/lib/prisma";
export default async function RateBadge() {
  const rows = await prisma.booking.findMany();
  return <span>{rows.length}</span>;
}
`,
      "components/admin/RateTable.tsx": `import { prisma } from "@/lib/prisma";

/**
 * Rows come from prisma.booking.findMany() upstream, inside the page scope.
 */
type Row = Awaited<ReturnType<typeof prisma.booking.findMany>>[number];

export default function RateTable({ rows }: { rows: Row[] }) {
  return <span>{rows.length}: "prisma.booking.findFirst()"</span>;
}
`,
    });
    assert.deepEqual(violations, []);
  });
});
