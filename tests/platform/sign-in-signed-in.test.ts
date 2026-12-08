import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test, { beforeEach } from "node:test";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

/**
 * Back from Stripe Checkout reloads the no-store sign-in page, which asked a
 * signed-in customer to sign in again.
 *
 * WHAT WAS WRONG. A customer who picked a plan, signed in, and then pressed
 * Back from Stripe Checkout landed back on the sign-in form as if they had
 * never signed in at all.
 *
 * WHAT IS PINNED HERE. The sign-in page reads the session, through
 * getPageTenant, only when its URL carries a valid plan. Signed in with a
 * plan, it shows a panel offering checkout or the workspace instead of the
 * email/password form. Signed out (or a session read that throws), or with
 * no plan at all, the page is exactly what it always was, and getPageTenant
 * is never even called when there is no plan to read it for.
 */

const root = process.cwd();
const runtimeRequire = createRequire(import.meta.url);
const loaded = new Map<string, Record<string, unknown>>();
const cssModule = { __esModule: true, default: new Proxy({}, { get: (_target, key) => String(key) }) };

let calls = 0;
let mode: "signedIn" | "signedOut" | "throws" = "signedOut";

const appAuthStub = {
  getPageTenant: async () => {
    calls += 1;
    if (mode === "throws") throw new Error("database unreachable");
    if (mode === "signedOut") return null;
    return { ctx: {}, email: "owner@example.com", userName: "Owner" };
  },
};

function load(file: string): Record<string, unknown> {
  const cached = loaded.get(file);
  if (cached) return cached;
  const exports: Record<string, unknown> = {};
  loaded.set(file, exports);
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const scopedRequire = (id: string): unknown => {
    if (id.endsWith(".module.css")) return cssModule;
    if (id === "@/lib/app-auth") return appAuthStub;
    const local = id.startsWith(".") ? path.resolve(path.dirname(file), id)
      : id.startsWith("@/") ? path.resolve(root, id.slice(2))
      : null;
    if (local && existsSync(`${local}.tsx`)) return load(`${local}.tsx`);
    return runtimeRequire(local ?? id);
  };
  new Function("require", "exports", outputText)(scopedRequire, exports);
  return exports;
}

type Query = Record<string, string | string[] | undefined>;
type SignInPageModule = { default: (props: { searchParams: Promise<Query> }) => Promise<ReactElement> };

const { default: SignInPage } = load(path.resolve(root, "app/sign-in/[[...sign-in]]/page.tsx")) as SignInPageModule;

async function renderSignIn(query: Query): Promise<string> {
  const html = await renderToStaticMarkup(await SignInPage({ searchParams: Promise.resolve(query) }));
  return html.replaceAll("<!-- -->", "");
}

beforeEach(() => {
  calls = 0;
});

test("signed in with a plan offers checkout or the workspace, not the sign-in form", async () => {
  mode = "signedIn";
  const html = await renderSignIn({ plan: "SOLO", interval: "monthly" });

  assert.equal(calls, 1);
  assert.match(html, /You picked the Production Engine plan, billed monthly\./);
  assert.doesNotMatch(html, /Once you sign in/);
  assert.doesNotMatch(html, /No workspace yet/);
  assert.match(html, /You are signed in/);
  assert.match(html, /Signed in as owner@example\.com/);
  assert.match(
    html,
    /Go on to checkout for the Production Engine plan, billed monthly, or go to your workspace and choose a plan later from Plan &amp; Billing\./,
  );
  assert.match(html, /<button[^>]*>Go to checkout<\/button>/);
  assert.match(html, /<button[^>]*>Go to your workspace<\/button>/);
  assert.match(html, /<button[^>]*>Sign in with a different account<\/button>/);
  assert.doesNotMatch(html, /Sign in and go to checkout/);
});

test("signed out with a plan is the unchanged sign-in form", async () => {
  mode = "signedOut";
  const html = await renderSignIn({ plan: "SOLO", interval: "yearly" });

  assert.equal(calls, 1);
  assert.match(html, /You picked the Production Engine plan, billed yearly\. Once you sign in, checkout opens for it\./);
  assert.match(html, /<a[^>]*href="\/signup\?plan=SOLO&amp;interval=yearly"[^>]*>Create one<\/a>/);
  assert.match(html, /<button[^>]*type="submit"[^>]*>Sign in and go to checkout<\/button>/);
  assert.doesNotMatch(html, /You are signed in/);
});

test("a session read that throws reads as signed out, not a crash", async () => {
  mode = "throws";
  const html = await renderSignIn({ plan: "SOLO", interval: "yearly" });

  assert.equal(calls, 1);
  assert.match(html, /You picked the Production Engine plan, billed yearly\. Once you sign in, checkout opens for it\./);
  assert.match(html, /<a[^>]*href="\/signup\?plan=SOLO&amp;interval=yearly"[^>]*>Create one<\/a>/);
  assert.match(html, /<button[^>]*type="submit"[^>]*>Sign in and go to checkout<\/button>/);
  assert.doesNotMatch(html, /You are signed in/);
});

test("with no plan, getPageTenant is never called and the page is unchanged", async () => {
  mode = "signedIn";
  const html = await renderSignIn({});

  assert.equal(calls, 0);
  assert.match(html, /<button[^>]*type="submit"[^>]*>Sign in<\/button>/);
  assert.match(html, /<a[^>]*href="\/pricing"[^>]*>See plans<\/a>/);
  assert.doesNotMatch(html, /You are signed in/);
});
