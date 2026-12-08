import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
import { isWritable } from "../../lib/billing/enforcement";
import { buildOnboardingSnapshot, emptyStoredOnboardingProgress, type OnboardingSignals } from "../../lib/onboarding-contract";
import * as tenantContext from "../../lib/tenant-context";

const nodeRequire = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "../..");
const empty: OnboardingSignals = {
  workspaceConfigured: false, briefCount: 0, estimateCount: 0, acceptedEstimateCount: 0,
  personCount: 0, projectCount: 0, callSheetCount: 0, shootDayCount: 0,
  wrapPacketCount: 0, invoiceCount: 0, projectBudgetCount: 0, activeMemberCount: 1,
  rateEntryCount: 0, estimatorRateCardCount: 0, enabledIntegrationCount: 0, exampleProjectId: null,
};

/** Execute the actual page and shared page seam; replace only auth and I/O. */
async function initialPage(status: "ACTIVE" | "SUSPENDED", signedIn = true) {
  const resolved = { tenantId: "tenant-one", userId: "user-one", role: "MEMBER" as const, sections: ["production"] as const, accessibleProjectIds: ["project-one"], status };
  let observed: tenantContext.TenantContext | undefined;
  const modules = new Map<string, { exports: Record<string, unknown> }>();
  function load(file: string): Record<string, unknown> {
    if (modules.has(file)) return modules.get(file)!.exports;
    const loadedModule = { exports: {} as Record<string, unknown> };
    modules.set(file, loadedModule);
    const output = ts.transpileModule(readFileSync(path.join(root, file), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    }).outputText;
    const scopedRequire = (name: string): unknown => {
      if (name.endsWith("/app-auth")) return { getPageTenant: async () => signedIn ? { ctx: resolved } : null };
      if (name.endsWith("/tenant-context")) return tenantContext;
      if (name.endsWith("/billing/enforcement")) return { isWritable };
      if (name.endsWith("/page-tenant")) return load("lib/page-tenant.ts");
      if (name.endsWith("/observability/request-scope")) return { withRequestScope: (fn: () => unknown) => fn() };
      if (name.endsWith("/prisma")) return { prisma: { tenantConfig: { findFirst: async () => ({ ianaTimezone: "Pacific/Honolulu" }) } } };
      if (name.endsWith("/onboarding")) return { getOnboardingSnapshot: async () => {
        observed = tenantContext.requireTenant();
        return buildOnboardingSnapshot({ ...empty, workspaceWritable: observed.writable }, emptyStoredOnboardingProgress(), "MEMBER", ["production"]);
      } };
      if (name === "next/navigation") return { redirect: (href: string) => { throw new Error(`redirect:${href}`); } };
      if (name.endsWith("/AdminPaper")) return { AdminPaperPage: "div" };
      if (name.endsWith("/OnboardingHub")) return { OnboardingHub: "onboarding-hub" };
      return nodeRequire(name);
    };
    new Function("require", "module", "exports", output)(scopedRequire, loadedModule, loadedModule.exports);
    return loadedModule.exports;
  }
  const page = load("app/app/getting-started/page.tsx").default as () => Promise<{ props: { children: { props: { initialSnapshot: ReturnType<typeof buildOnboardingSnapshot> } } } }>;
  const rendered = await page();
  return { snapshot: rendered.props.children.props.initialSnapshot, observed };
}

test("initial onboarding page carries current writable status through its actual page boundary", async () => {
  const { snapshot, observed } = await initialPage("ACTIVE");
  assert.equal(snapshot.directProjectAction?.href, "/app/production/projects/new");
  assert.equal(observed?.writable, true);
  assert.equal(observed?.timezone, "Pacific/Honolulu");
  assert.deepEqual(observed?.sections, ["production"]);
  assert.deepEqual(observed?.accessibleProjectIds, ["project-one"]);
  assert.equal(observed?.tenantId, "tenant-one");
  assert.equal(observed?.userId, "user-one");
});

test("initial read-only onboarding omits project creation and signed-out entry redirects", async () => {
  const { snapshot, observed } = await initialPage("SUSPENDED");
  assert.equal(snapshot.directProjectAction, null);
  assert.equal(observed?.writable, false);
  await assert.rejects(initialPage("ACTIVE", false), /redirect:\/sign-in/);
});
