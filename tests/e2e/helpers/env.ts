/**
 * Env-capability gate for the phase-0 e2e contracts
 * (docs/build-package-v2/05-VERIFICATION-MATRIX.md section 4.7).
 *
 * Tests that need an authenticated tenant, seeded data, a live DB, or a live
 * model call declare the capability they consume; the spec calls
 * skipUnless(...) at the top of the test body, which test.skip()s with a
 * one-line reason naming the exact missing env vars. Everything not gated
 * here runs unauthenticated against the built app and must pass today.
 *
 * CI now seeds two real tenants (scripts/seed-e2e-tenants.ts) and exports the
 * E2E_TENANT_* variables, so the tenant-gated capabilities are SATISFIED on
 * every run rather than permanently skipped.
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test, type BrowserContext, type Page } from "@playwright/test";

export const CAPABILITIES = {
  /** Seeded tenant-A login (native email + password against a seeded Tenant). */
  tenantA: ["E2E_TENANT_A_EMAIL", "E2E_TENANT_A_PASSWORD"],
  /** Seeded tenant-B login, for cross-tenant probes. */
  tenantB: ["E2E_TENANT_B_EMAIL", "E2E_TENANT_B_PASSWORD"],
  /** Tenant B's display/org name, used as the leak marker in isolation checks. */
  tenantBName: ["E2E_TENANT_B_NAME"],
  /** Real Postgres so token lookups / persistence paths execute instead of throwing. */
  testDb: ["TEST_DATABASE_URL"],
  /** The seed manifest written by scripts/seed-e2e-tenants.ts (real record ids). */
  seedFixture: ["E2E_SEED_FILE"],
  /** Vercel AI Gateway credential for live estimate generation (README setup). */
  aiModel: ["AI_GATEWAY_API_KEY"],
  /** Seeded 64-hex approval tokens (tenant A) in the states the specs exercise. */
  approvalPending: ["E2E_APPROVAL_TOKEN_PENDING"],
  approvalExpired: ["E2E_APPROVAL_TOKEN_EXPIRED"],
  approvalRevoked: ["E2E_APPROVAL_TOKEN_REVOKED"],
} as const;

export type Capability = keyof typeof CAPABILITIES;

/** Names of the env vars missing for the given capabilities. */
export function missingEnv(...caps: Capability[]): string[] {
  return caps
    .flatMap((cap) => [...CAPABILITIES[cap]])
    .filter((name) => !process.env[name]?.trim());
}

export function hasCaps(...caps: Capability[]): boolean {
  return missingEnv(...caps).length === 0;
}

/**
 * Call at the top of a test body. Skips (never fails) when the environment
 * lacks the named capabilities, with a reason listing the exact env vars.
 */
export function skipUnless(...caps: Capability[]): void {
  const missing = missingEnv(...caps);
  test.skip(missing.length > 0, `needs env: ${missing.join(", ")}`);
}

/** Read a capability env var after skipUnless has guaranteed it exists. */
export function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`env var ${name} is required here; guard with skipUnless() first`);
  }
  return value;
}

// ── seeded records ─────────────────────────────────────────────────────────

/** One seeded tenant, as written by scripts/seed-e2e-tenants.ts. */
export interface SeededTenant {
  tenantId: string;
  userId: string;
  tenantSlug: string;
  tenantName: string;
  email: string;
  password: string;
  clientId: string;
  clientName: string;
  personId: string;
  personName: string;
  contactId: string;
  projectId: string;
  projectName: string;
  estimateId: string;
  estimateTitle: string;
  estimateNumber: string;
  /** A terminal-status estimate, for the status-reachability spec. */
  declinedEstimateId: string;
  declinedEstimateNumber: string;
  totalCents: number;
  /** Detail-route subjects (see scripts/seed-e2e-tenants.ts). */
  vendorId: string;
  vendorName: string;
  documentId: string;
  castMemberId: string;
  dprId: string;
  shootSubjects: SeededShootSubject[];
  approvalTokens: {
    pending: string;
    expired: string;
    revoked: string;
    consumable: string[];
    revisable: string[];
    commentable: string[];
  };
  t018Journeys?: SeededT018Journey[];
}

export type SeededT018JourneySlot =
  | "desktop-chromium"
  | "mobile-chromium"
  | "manual";

export interface SeededT018Journey {
  slot: SeededT018JourneySlot;
  briefId: string;
  entryToken: string;
  optionTokens: Record<"A" | "B" | "C", string>;
  estimateIds: Record<"A" | "B" | "C", string>;
  expected: {
    totals: Record<"A" | "B" | "C", number>;
    acceptedLabel: "B";
  };
}

/** One worker's private pair of consumable shoot-day subjects. */
export interface SeededShootSubject {
  hotCostId: string;
  hotCostLabel: string;
  setIssueId: string;
  setIssueTitle: string;
  approvalHoldId: string;
}

export interface SeedFixture {
  seededAt: string;
  a: SeededTenant;
  b: SeededTenant;
}

let seedCache: SeedFixture | null = null;

/**
 * The seeded record ids. Guard with skipUnless("seedFixture") first: the
 * by-id and by-API isolation probes need real ids belonging to the OTHER
 * tenant, which only the seed knows.
 */
export function seedFixture(): SeedFixture {
  if (seedCache) return seedCache;
  const path = resolve(requireEnv("E2E_SEED_FILE"));
  if (!existsSync(path)) {
    throw new Error(
      `E2E_SEED_FILE points at ${path}, which does not exist. ` +
        "Run 'tsx scripts/seed-e2e-tenants.ts --out <path>' first."
    );
  }
  seedCache = JSON.parse(readFileSync(path, "utf8")) as SeedFixture;
  return seedCache;
}

/**
 * A one-shot approval token belonging to THIS worker.
 *
 * The approve flow mutates the token (PENDING -> APPROVED), and Playwright runs
 * the browser projects in parallel workers against one database. A single
 * shared token would be consumed by whichever worker arrived first, and the
 * other would fail against an already-approved estimate, a real-looking
 * failure with an infrastructural cause. The seed mints one per worker slot.
 */
/**
 * This worker's private shoot-day subjects on tenant A.
 *
 * The same reasoning as consumableApprovalToken: the shoot-day spec APPROVES
 * the hot cost and RESOLVES the issue, so the rows are consumed. Two browser
 * projects sharing one row would let the first take it and leave the second
 * asserting on an already-approved cost, a real-looking failure with an
 * infrastructural cause. The seed mints one pair per worker slot.
 */
export function shootSubject(
  tenant: SeededTenant,
  workerIndex: number
): SeededShootSubject {
  const pool = tenant.shootSubjects ?? [];
  const subject = pool[workerIndex % pool.length];
  if (!subject) {
    throw new Error(
      `No shoot-day subject for worker ${workerIndex} (pool size ${pool.length}). ` +
        "Raise SHOOT_SUBJECT_COUNT in scripts/seed-e2e-tenants.ts, or re-run the seed."
    );
  }
  return subject;
}

export function consumableApprovalToken(workerIndex: number): string {
  const pool = seedFixture().a.approvalTokens.consumable;
  const token = pool[workerIndex % pool.length];
  if (!token) {
    throw new Error(
      `No consumable approval token for worker ${workerIndex} (pool size ${pool.length}). ` +
        "Raise CONSUMABLE_TOKEN_COUNT in scripts/seed-e2e-tenants.ts."
    );
  }
  return token;
}

/** Exact named paid-beta fixture; project-name routing prevents shared mutation. */
export function t018JourneyForProject(
  projectName: string,
): SeededT018Journey {
  if (
    projectName !== "desktop-chromium" &&
    projectName !== "mobile-chromium"
  ) {
    throw new Error(
      `T018 only runs in desktop-chromium or mobile-chromium; received ${projectName}.`,
    );
  }
  const matches = (seedFixture().a.t018Journeys ?? []).filter(
    (journey) => journey.slot === projectName,
  );
  if (matches.length !== 1) {
    throw new Error(
      `Expected exactly one T018 journey for ${projectName}; found ${matches.length}.`,
    );
  }
  return matches[0]!;
}

// ── authentication ─────────────────────────────────────────────────────────

type StoredState = { cookies: Parameters<BrowserContext["addCookies"]>[0] };

/**
 * Where a signed-in browser state is cached, keyed by email.
 *
 * Sessions are established ONCE and replayed as cookies. This is not an
 * optimization. POST /api/auth/login throttles to a 429 after ~20 attempts per
 * (ip, email) in a 10-minute window (app/api/auth/login/route.ts); past that
 * point an authenticated navigation is served the sign-in page instead, so
 * specs fail as "the tenant has no data" rather than "you were rate-limited".
 * Two browser projects times a dozen signed-in tests crosses that limit inside
 * one CI run.
 */
export function storageStatePath(email: string): string {
  const safe = email.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return resolve(`playwright/.auth/${safe}.json`);
}

/**
 * Drive the REAL native sign-in form (app/sign-in/[[...sign-in]]/SignInForm.tsx).
 *
 * Clerk was removed on 2026-07-09: there is no identifier-first step, no
 * "Continue" button, and no hosted Clerk page. The form posts to
 * /api/auth/login, which sets the HMAC-signed pe_session cookie.
 *
 * Prefer signIn(), which reuses a cached session. Use this only when a test
 * genuinely needs a fresh credential exchange.
 */
export async function signInThroughForm(
  page: Page,
  email: string,
  password: string
): Promise<void> {
  await page.goto("/sign-in", { waitUntil: "domcontentloaded", timeout: 120_000 });
  const emailField = page.locator('input[name="email"]');
  const passwordField = page.locator('input[name="password"]');
  const submit = page.getByRole("button", { name: /sign in/i }).first();

  // The submit button is disabled until React state holds both values. The
  // markup ships before hydration, so a fill that lands too early writes the
  // DOM value, React then mounts with its own empty state, and the button
  // stays disabled forever, 15s of "locator resolved to <button disabled>"
  // and no clue why. Re-fill until React has actually taken the values.
  await emailField.waitFor({ state: "visible", timeout: 60_000 });
  await submit.waitFor({ state: "visible", timeout: 30_000 });
  let enabled = false;
  for (let attempt = 0; attempt < 40 && !enabled; attempt += 1) {
    await emailField.fill(email);
    await passwordField.fill(password);
    enabled = await submit.isEnabled();
    if (!enabled) await page.waitForTimeout(250);
  }
  if (!enabled) {
    throw new Error(
      "The sign-in submit button never enabled. React state did not take the " +
        "filled credentials: the form almost certainly never hydrated."
    );
  }
  await submit.click();

  // Success does a hard window.location.assign("/app"); failure renders inline
  // copy. Race them so a rejected or throttled login reports its real cause
  // instead of timing out on a navigation that will never happen.
  await Promise.race([
    page.waitForURL(/\/app(\/|$|\?)/, { timeout: 60_000 }),
    page
      .getByText(/too many attempts/i)
      .waitFor({ state: "visible", timeout: 60_000 })
      .then(() => {
        throw new Error(
          "Sign-in was RATE LIMITED (429 from /api/auth/login). Sessions must be " +
            "established once and replayed from storage state; see storageStatePath()."
        );
      }),
    page
      .getByText(/is incorrect|Sign-in failed/i)
      .waitFor({ state: "visible", timeout: 60_000 })
      .then(() => {
        throw new Error(`Sign-in rejected the credentials for ${email}.`);
      }),
  ]);
}

/**
 * Establish a session for `email` once and cache it to disk. Safe to call from
 * several workers: the write is idempotent and the last one wins.
 */
export async function primeSession(
  context: BrowserContext,
  email: string,
  password: string
): Promise<string> {
  const statePath = storageStatePath(email);
  mkdirSync(dirname(statePath), { recursive: true });
  const page = await context.newPage();
  try {
    await signInThroughForm(page, email, password);
    await context.storageState({ path: statePath });
  } finally {
    await page.close();
  }
  return statePath;
}

/**
 * Navigate inside /app.
 *
 * Next's App Router hydrates and can take over an in-flight navigation, which
 * surfaces as net::ERR_ABORTED even though the page loads fine. Swallow that
 * one case and confirm we landed on the requested path; every caller then
 * asserts on real content, so a genuinely failed navigation still fails.
 */
export async function gotoApp(page: Page, path: string): Promise<void> {
  try {
    await page.goto(path, { waitUntil: "domcontentloaded", timeout: 120_000 });
  } catch (error) {
    if (!String(error).includes("ERR_ABORTED")) throw error;
    await page.waitForURL((url) => url.pathname.startsWith(path), {
      waitUntil: "domcontentloaded",
      timeout: 120_000,
    });
  }
  // /app is a shell that client-redirects to its default surface after
  // hydration. Let that settle, or the caller's next navigation (or
  // page.evaluate) dies mid-flight as ERR_ABORTED / "execution context was
  // destroyed".
  await page.waitForLoadState("domcontentloaded");
  if (path === "/app") {
    await page.waitForURL(/\/app\/.+/, { timeout: 30_000 }).catch(() => {});
  }
}

/**
 * GET an API route as the signed-in page, from INSIDE the browser.
 *
 * Not page.request: the pe_session cookie is issued with Secure=true in a
 * production build (app/api/auth/login/route.ts), and Playwright's Node-side
 * APIRequestContext will not attach a Secure cookie to an http:// origin, so
 * every call comes back 401. Chromium treats 127.0.0.1 as a secure context and
 * sends it happily, and an in-page fetch is what the product's own client code
 * does anyway.
 */
export async function apiGet(
  page: Page,
  path: string
): Promise<{ status: number; body: string }> {
  return page.evaluate(async (target) => {
    const response = await fetch(target, {
      headers: { accept: "application/json" },
      credentials: "same-origin",
    });
    return { status: response.status, body: await response.text() };
  }, path);
}

/**
 * Make `page` authenticated as the given user.
 *
 * Reuses the cached storage state primed by tests/e2e/auth.setup.ts (the
 * normal path: exactly one credential exchange per user per run) and falls
 * back to a real form sign-in when no cache exists, so running a single spec
 * on its own still works.
 */
export async function signIn(page: Page, email: string, password: string): Promise<void> {
  const statePath = storageStatePath(email);
  if (existsSync(statePath)) {
    const state = JSON.parse(readFileSync(statePath, "utf8")) as StoredState;
    await page.context().addCookies(state.cookies);
  } else {
    mkdirSync(dirname(statePath), { recursive: true });
    await signInThroughForm(page, email, password);
    await page.context().storageState({ path: statePath });
  }

  // Prove the session actually took. A rejected cookie bounces to /sign-in,
  // and every downstream assertion would then read as "this tenant has no
  // data" instead of "you are not signed in", the exact false-negative this
  // helper exists to prevent.
  await gotoApp(page, "/app");
  // The app shell client-redirects to its default surface after hydration.
  // Wait for THAT to settle: navigating during the redirect is what produces
  // net::ERR_ABORTED in the caller's very next goto.
  await page.waitForURL(/\/app\/.+/, { timeout: 30_000 }).catch(() => {});
  if (/^\/sign-in/.test(new URL(page.url()).pathname)) {
    throw new Error(
      `Signed-in navigation to /app bounced to /sign-in for ${email}. The session ` +
        "cookie was rejected (wrong SESSION_SECRET, a rotated tokenVersion, or a " +
        "rate-limited login that silently served the sign-in page)."
    );
  }
}
