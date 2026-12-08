import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import type { PlanIntent } from "../../lib/billing/plan-intent";
import { loadWithCssModules } from "./helpers/load-with-css-modules";

/**
 * A plan picked on /pricing by someone who already has an account.
 *
 * WHAT WAS WRONG. PR #815 carried a signed-out plan choice from /pricing
 * through signup and the emailed confirmation link to checkout. Every way
 * from that road into sign-in dropped it: the "Already have an account? Sign
 * in" link on /signup, the confirm page's "Go to sign in" link, and the "You
 * already have an account" email that signup sends in place of a confirmation.
 * The sign-in page read no plan and went straight to the workspace, so an
 * existing customer who picked a plan lost it. Separately, the confirmation
 * email for a plan still promised a free trial behind a "Confirm and open
 * workspace" button, while the page it opens says "Confirm and go to checkout".
 *
 * WHAT IS PINNED HERE. Every door into sign-in carries the choice. The sign-in
 * page reads it only through parsePlanIntent, so its URL can hold a plan but
 * never a destination. After sign-in the form goes to Checkout or the
 * workspace and nowhere else. The confirmation email names the plan.
 */

type Query = Record<string, string | string[] | undefined>;
type SignInPageModule = { default: (props: { searchParams: Promise<Query> }) => Promise<ReactElement> };

const read = (file: string) => readFileSync(file, "utf8");
const runtimeRequire = createRequire(import.meta.url);

/**
 * Runs one source file with `stubs` answering the imports named in it, and the
 * real module answering every other import: the seam
 * tests/platform/email-brand-header-treatment-send.test.ts uses, so the real
 * route and email code run with only the database and mail boundaries replaced.
 */
function loadWith<T>(relativePath: string, stubs: Record<string, unknown>): T {
  const file = path.resolve(relativePath);
  const { outputText } = ts.transpileModule(read(file), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const exports: Record<string, unknown> = {};
  new Function("require", "exports", outputText)((id: string): unknown => {
    if (id in stubs) return stubs[id];
    if (id.startsWith("@/")) return runtimeRequire(path.resolve(id.slice(2)));
    if (id.startsWith(".")) return runtimeRequire(path.resolve(path.dirname(file), id));
    return runtimeRequire(id);
  }, exports);
  return exports as T;
}

const { default: SignInPage } = loadWithCssModules<SignInPageModule>("app/sign-in/[[...sign-in]]/page.tsx");

async function renderSignIn(query: Query): Promise<string> {
  return renderToStaticMarkup(await SignInPage({ searchParams: Promise.resolve(query) }));
}

test("sign-in with a plan says checkout comes next, and its signup link keeps the plan", async () => {
  const html = await renderSignIn({ plan: "SOLO", interval: "yearly" });

  assert.match(html, /You picked the Production Engine plan, billed yearly\. Once you sign in, checkout opens for it\./);
  assert.match(html, /<a[^>]*href="\/signup\?plan=SOLO&amp;interval=yearly"[^>]*>Create one<\/a>/);
  assert.match(html, /<button[^>]*type="submit"[^>]*>Sign in and go to checkout<\/button>/);
});

test("sign-in without a plan is the page it always was", async () => {
  const html = await renderSignIn({});

  assert.doesNotMatch(html, /You picked|checkout/i);
  assert.match(html, /<a[^>]*href="\/pricing"[^>]*>See plans<\/a>/);
  assert.match(html, /<button[^>]*type="submit"[^>]*>Sign in<\/button>/);
});

test("the sign-in URL can carry a plan but never a destination", async () => {
  const away = "https://evil.example/collect";
  const html = await renderSignIn({
    plan: "SOLO",
    interval: "monthly",
    next: away,
    redirect: away,
    redirect_url: away,
    returnTo: away,
    callbackUrl: away,
    href: away,
  });
  assert.match(html, /You picked the Production Engine plan, billed monthly\./);
  assert.doesNotMatch(html, /evil\.example/);

  // A destination dressed up as the plan or the interval is no plan at all.
  const disguised: Query[] = [
    { plan: away, interval: "monthly" },
    { plan: "SOLO", interval: away },
    // A retired plan is no plan either, so an old link falls back to the plain page.
    { plan: "STUDIO", interval: "monthly" },
    { plan: "PRODUCTION", interval: "yearly" },
    { plan: "//evil.example", interval: "yearly" },
    { plan: ["SOLO", "SOLO"], interval: "monthly" },
  ];
  for (const query of disguised) {
    const page = await renderSignIn(query);
    assert.doesNotMatch(page, /evil\.example|You picked/, JSON.stringify(query));
    assert.match(page, /<a[^>]*href="\/pricing"[^>]*>See plans<\/a>/, JSON.stringify(query));
  }
});

test("after sign-in the form goes to Checkout or the workspace, and never reads its own URL", () => {
  const form = read("app/sign-in/[[...sign-in]]/SignInForm.tsx");

  // The page parses the plan and hands it in. A form that read the query
  // itself could be handed a destination.
  assert.doesNotMatch(form, /useSearchParams|location\.search|location\.href|document\.referrer/);
  const destinations = new Set([...form.matchAll(/window\.location\.assign\(([^)]*)\)/g)].map((match) => match[1]));
  assert.deepEqual([...destinations].sort(), ["checkout.url", "continueTo ?? data.href", "workspaceHref"]);
  // continueTo is a fixed path the server page chooses, typed to that one value.
  assert.match(form, /continueTo\?: "\/oauth\/continue" \| null/);
  assert.match(form, /await requestCheckout\(intent\)/);
});

test("a two-step sign-in whose checkout fails lands on the retry state, not back on the code form", () => {
  // The code step renders whenever `challenge` is set, and a successful second
  // step leaves it set. The retry state has to be decided first.
  const form = read("app/sign-in/[[...sign-in]]/SignInForm.tsx");
  const retry = form.indexOf("if (plan && workspaceHref)");
  const codeStep = form.indexOf("if (challenge)");
  assert.ok(retry > 0 && codeStep > 0 && retry < codeStep, "the retry state must be checked before the code step");
  assert.match(form, /Try checkout again/);
  assert.match(form, /Go to your workspace/);
});

test("every link from the plan road into sign-in carries the plan", () => {
  for (const file of ["app/signup/page.tsx", "app/signup/verify/[token]/VerifyWorkspaceForm.tsx"]) {
    const source = read(file);
    assert.match(source, /href=\{withPlanIntent\("\/sign-in", plan\)\}/, file);
    assert.doesNotMatch(source, /href=\{?["']\/sign-in/, file);
  }
});

test("signup for an address that already has a login emails a sign-in link that keeps the plan", async () => {
  const sent: Array<{ kind: "existing" | "confirm"; args: Record<string, unknown> }> = [];
  let outcome: Record<string, unknown> = { status: "existing_account", email: "owner@example.com" };
  const accepted = { id: "email-1", error: null, deliveryState: "accepted" };
  const { POST } = loadWith<{ POST: (request: Request) => Promise<Response> }>("app/api/auth/signup/route.ts", {
    "@/lib/rate-limit": {
      RATE_LIMITS: { signup: {}, signupEmail: { action: "signup_email" } },
      rateLimitGuard: async () => ({ blocked: false, ip: "203.0.113.7" }),
      rateLimitCheckForKey: async () => ({ blocked: false }),
      recordRateLimit: async () => {},
    },
    "@/lib/signup/service": {
      createSignupRequest: async () => outcome,
      hashIp: (value: string) => value,
      sendExistingAccountEmail: async (args: Record<string, unknown>) => {
        sent.push({ kind: "existing", args });
        return accepted;
      },
      sendSignupVerificationEmail: async (args: Record<string, unknown>) => {
        sent.push({ kind: "confirm", args });
        return accepted;
      },
      trialDays: () => 14,
    },
    "@/lib/resend-client": { isEmailAccepted: () => true },
    "@/lib/billing/founding": { foundingSpotsLeft: async () => 0 },
    "@/lib/server-analytics": { trackServerEvent: () => {} },
    "@/lib/logger": { logError: () => {} },
  });
  const signup = (plan: unknown, interval: unknown) =>
    POST(
      new Request("https://production-engine.com/api/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "owner@example.com",
          companyName: "Night Crew",
          password: "correct horse battery",
          homeMarket: "Dallas",
          ianaTimezone: "America/Chicago",
          planTierKey: plan,
          interval,
        }),
      }),
    );

  const withPlan = await signup("SOLO", "monthly");
  const withoutPlan = await signup(undefined, undefined);
  const mangled = await signup("https://evil.example", "monthly");

  // Every new account is a paid account, so a submission with no real plan is
  // refused before anything is looked up or sent, and sent to /pricing.
  assert.equal(withPlan.status, 200);
  const refusals = await Promise.all([withoutPlan, mangled].map((response) => response.json()));
  for (const [index, response] of [withoutPlan, mangled].entries()) {
    assert.equal(response.status, 400);
    assert.deepEqual(refusals[index], {
      error: "Choose a plan to create your workspace.",
      redirect: "/pricing",
    });
  }
  assert.deepEqual(
    sent.map(({ kind, args }) => [kind, args.plan]),
    [["existing", { planTierKey: "SOLO", interval: "monthly" }]],
  );

  // The refusal is the same for an address with no account, so it still
  // cannot be used to learn which addresses have one.
  outcome = { status: "pending", email: "new@example.com", companyName: "Night Crew", rawToken: "raw-token" };
  const newWithoutPlan = await signup(undefined, undefined);
  assert.equal(newWithoutPlan.status, 400);
  assert.deepEqual(await newWithoutPlan.json(), refusals[0]);
  // And the plan-carrying answer is the same whether or not the address exists.
  const newWithPlanAnswer = await (await signup("SOLO", "monthly")).json();
  assert.deepEqual(newWithPlanAnswer, await withPlan.json());

  // A new address gets the confirmation, with the same parsed plan.
  sent.length = 0;
  await signup("SOLO", "yearly");
  assert.deepEqual(sent.map(({ kind, args }) => [kind, args.plan]), [
    ["confirm", { planTierKey: "SOLO", interval: "yearly" }],
  ]);
});

type SignupService = {
  sendSignupVerificationEmail: (args: {
    email: string;
    companyName: string;
    rawToken: string;
    baseUrl: string;
    plan?: PlanIntent | null;
  }) => Promise<unknown>;
  sendExistingAccountEmail: (args: { email: string; baseUrl: string; plan?: PlanIntent | null }) => Promise<unknown>;
};

/** The real signup emails, with the mail send and the founding count replaced. */
function loadSignupEmails(foundingSpotsLeft: number) {
  const mail: Array<{ subject: string; html: string; replyTo?: string }> = [];
  const service = loadWith<SignupService>("lib/signup/service.ts", {
    "@/lib/prisma": { prisma: {} },
    "@/lib/resend-client": {
      sendEmail: async (message: { subject: string; html: string; replyTo?: string }) => {
        mail.push(message);
        return { id: "email-1", error: null, deliveryState: "accepted" };
      },
    },
    "@/lib/billing/founding": {
      ...runtimeRequire(path.resolve("lib/billing/founding-terms")),
      foundingSpotsLeft: async () => foundingSpotsLeft,
    },
  });
  return { service, mail };
}

const FOUNDING_NOTE = /<p style="line-height:1\.6;border-left:[^"]*">[\s\S]*?<\/p>/;
const CONFIRMATION = {
  email: "owner@example.com",
  companyName: "Night <Crew>",
  rawToken: "raw/token",
  baseUrl: "https://production-engine.com",
};

test("the confirmation email for a plan names it and says checkout opens after confirming", async () => {
  const { service, mail } = loadSignupEmails(37);
  await service.sendSignupVerificationEmail({ ...CONFIRMATION, plan: { planTierKey: "SOLO", interval: "yearly" } });
  const [{ subject, html }] = mail;

  assert.equal(subject, "Confirm your Production Engine workspace");
  assert.match(
    html,
    /Confirm this address to open the Night &lt;Crew&gt; workspace, then checkout opens for the Production Engine plan, billed yearly\./,
  );
  // The button says what the page's button says, and the link still carries the plan.
  assert.match(
    html,
    /<a href="https:\/\/production-engine\.com\/signup\/verify\/raw%2Ftoken\?plan=SOLO&amp;interval=yearly"[^>]*>Confirm and go to checkout<\/a>/,
  );
  assert.doesNotMatch(html, /start the free trial|Confirm and open workspace/);
  assert.doesNotMatch(subject + html, /\u2014/);
});

test("the confirmation email without a plan asks for one and promises no trial", async () => {
  // Only the reminder sends a link with no plan now (it never carried one).
  // The workspace it opens waits for its first payment, so the email says a
  // plan comes next rather than a free trial.
  const { service, mail } = loadSignupEmails(0);
  await service.sendSignupVerificationEmail(CONFIRMATION);
  const [{ html }] = mail;

  assert.match(html, /Confirm this address to open the Night &lt;Crew&gt; workspace and choose its plan\./);
  assert.doesNotMatch(html, /free trial|Founding 100/);
  assert.match(html, /<a href="https:\/\/production-engine\.com\/signup\/verify\/raw%2Ftoken"[^>]*>Confirm and open workspace<\/a>/);
  assert.doesNotMatch(html, /checkout|plan=/i);
});

test("a plan picker's confirmation email leaves out the Founding 100 offer and the reply-to it invites", async () => {
  const plan = { planTierKey: "SOLO" as const, interval: "monthly" as const };

  const withSpots = loadSignupEmails(37);
  await withSpots.service.sendSignupVerificationEmail(CONFIRMATION);
  await withSpots.service.sendSignupVerificationEmail({ ...CONFIRMATION, plan });
  const [withoutPlan, withPlan] = withSpots.mail;

  const foundingParagraph = withoutPlan.html.match(FOUNDING_NOTE)?.[0];
  assert.ok(foundingParagraph, "the founding paragraph shows while spots remain and there is no plan");
  assert.match(foundingParagraph, /You are claiming a Founding 100 spot/);
  assert.ok(typeof withoutPlan.replyTo === "string" && withoutPlan.replyTo.length > 0, "no-plan email invites a reply");

  assert.doesNotMatch(withPlan.html, /Founding 100/);
  assert.equal(withPlan.replyTo, undefined);
  assert.match(withPlan.html, /Confirm and go to checkout/);

  const noSpots = loadSignupEmails(0);
  await noSpots.service.sendSignupVerificationEmail(CONFIRMATION);
  await noSpots.service.sendSignupVerificationEmail({ ...CONFIRMATION, plan });
  for (const message of noSpots.mail) {
    assert.doesNotMatch(message.html, /Founding 100/);
    assert.equal(message.replyTo, undefined);
  }
});

test("the already-have-an-account email signs in with the plan when there is one", async () => {
  const { service, mail } = loadSignupEmails(0);
  await service.sendExistingAccountEmail({
    email: "owner@example.com",
    baseUrl: "https://production-engine.com",
    plan: { planTierKey: "SOLO", interval: "yearly" },
  });
  await service.sendExistingAccountEmail({ email: "owner@example.com", baseUrl: "https://production-engine.com" });

  assert.match(mail[0].html, /<a href="https:\/\/production-engine\.com\/sign-in\?plan=SOLO&amp;interval=yearly"[^>]*>Sign in<\/a>/);
  assert.match(mail[1].html, /<a href="https:\/\/production-engine\.com\/sign-in"[^>]*>Sign in<\/a>/);
});
