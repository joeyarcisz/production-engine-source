import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

const nodeRequire = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "../..");

/** Any property access returns "div", good enough for a component reference
 * or a JSX tag that this test never actually renders. */
function componentStub(): unknown {
  return new Proxy({}, { get: () => "div" });
}

type Query = Record<string, string | string[] | undefined>;

/** Execute the actual /app/settings page with every import stubbed except
 * the checkout-return seam this test exists to cover. */
function runPage(options: {
  query: Query;
  signedIn?: boolean;
  syncThrows?: boolean;
}) {
  const { query, signedIn = true, syncThrows = false } = options;
  const syncCalls: unknown[][] = [];
  const logCalls: unknown[] = [];
  const marker = { stripeClientMarker: true };
  const modules = new Map<string, { exports: Record<string, unknown> }>();

  function load(file: string): Record<string, unknown> {
    if (modules.has(file)) return modules.get(file)!.exports;
    const loadedModule = { exports: {} as Record<string, unknown> };
    modules.set(file, loadedModule);
    const output = ts.transpileModule(readFileSync(path.join(root, file), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    }).outputText;
    const scopedRequire = (name: string): unknown => {
      if (name === "react" || name === "react/jsx-runtime" || name === "react/jsx-dev-runtime") {
        return nodeRequire(name);
      }
      if (name === "next/navigation") {
        return { redirect: (href: string) => { throw new Error(`redirect:${href}`); } };
      }
      if (name === "next/link") return { default: "a" };
      if (name === "@/lib/page-tenant") {
        return {
          resolvePageTenantContext: async () =>
            signedIn ? { tenantId: "tenant-one", userId: "user-one", role: "OWNER" } : null,
        };
      }
      if (name === "@/lib/billing/subscription-sync") {
        return {
          syncTenantBilling: async (...args: unknown[]) => {
            syncCalls.push(args);
            if (syncThrows) throw new Error("stripe unreachable");
          },
        };
      }
      if (name === "@/lib/billing/stripe") return { getStripeClient: () => marker };
      if (name === "@/lib/logger") {
        return { logError: (...args: unknown[]) => { logCalls.push(args[0]); } };
      }
      if (name === "@/lib/tenant-context") {
        return { withTenant: () => { throw new Error("stop:tenant-read"); } };
      }
      if (name.startsWith("@/")) return componentStub();
      throw new Error(`unexpected specifier: ${name}`);
    };
    new Function("require", "module", "exports", output)(scopedRequire, loadedModule, loadedModule.exports);
    return loadedModule.exports;
  }

  const page = load("app/app/settings/page.tsx").default as (props: {
    searchParams: Promise<Query>;
  }) => Promise<unknown>;
  const result = page({ searchParams: Promise.resolve(query) });
  return { result, syncCalls, logCalls, marker };
}

test("checkout return with billing=success syncs then redirects without reaching the tenant read", async () => {
  const { result, syncCalls, logCalls, marker } = runPage({ query: { billing: "success" } });
  await assert.rejects(result, new Error("redirect:/app/settings"));
  assert.equal(syncCalls.length, 1);
  assert.deepEqual(syncCalls[0], ["tenant-one", marker]);
  assert.equal(logCalls.length, 0);
});

test("checkout return with billing=success still redirects when the live pull fails", async () => {
  const { result, logCalls } = runPage({ query: { billing: "success" }, syncThrows: true });
  await assert.rejects(result, new Error("redirect:/app/settings"));
  assert.equal(logCalls.length, 1);
});

test("a signed-out checkout return goes to sign-in and never pulls", async () => {
  const { result, syncCalls } = runPage({ query: { billing: "success" }, signedIn: false });
  await assert.rejects(result, new Error("redirect:/sign-in"));
  assert.equal(syncCalls.length, 0);
});

test("no billing query param skips the pull and goes on to the tenant read", async () => {
  const { result, syncCalls } = runPage({ query: {} });
  await assert.rejects(result, new Error("stop:tenant-read"));
  assert.equal(syncCalls.length, 0);
});

test("billing=canceled skips the pull and goes on to the tenant read", async () => {
  const { result, syncCalls } = runPage({ query: { billing: "canceled" } });
  await assert.rejects(result, new Error("stop:tenant-read"));
  assert.equal(syncCalls.length, 0);
});
