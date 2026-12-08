/**
 * Two-tenant isolation, end to end through the real product surfaces.
 *
 * This is the behavioural proof of the fail-closed multi-tenancy design
 * (lib/tenant-context.ts, lib/tenant-scope.ts, the lib/prisma.ts extension,
 * lib/route-tenant.ts, lib/page-tenant.ts). The static rule in
 * scripts/check-tenancy.mjs is a lint, not a proof: a rename between the guard
 * and the write, or a scoped read swapped to prismaUnsafe, can pass it. This
 * spec executes the request path and looks at what actually renders.
 *
 * The signed-in half needs two seeded tenants. CI seeds them
 * (scripts/seed-e2e-tenants.ts) and exports E2E_TENANT_* plus E2E_SEED_FILE,
 * so these tests RUN on every CI run; scripts/assert-e2e-honest.mjs fails the
 * job if they ever go back to skipping.
 *
 * Every negative assertion is paired with a positive one. "Tenant B's marker
 * is absent" is worthless on a page that rendered nothing, so each probe also
 * proves tenant A's own record IS present.
 */
import { expect, test, type Page } from "@playwright/test";
import { apiGet, gotoApp, requireEnv, seedFixture, signIn, skipUnless } from "./helpers/env";

test.describe("unauthenticated perimeter (runs today)", () => {
  test("no tenant's dashboard records render for an anonymous visitor on /app", async ({
    page,
  }) => {
    const response = await page.goto("/app");
    expect(response, "/app must respond").toBeTruthy();
    expect(response!.status(), "never a raw 500").toBeLessThan(500);

    // Whether a session provider is configured or not, tenant dashboard
    // content must never render without a session.
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toContain("Recent estimates");
    expect(bodyText).not.toContain("Signed in as");
  });

  test("platform owner console is hidden from anonymous visitors", async ({ page }) => {
    const response = await page.goto("/platform");
    expect(response, "/platform must respond").toBeTruthy();
    const status = response!.status();
    expect(status, "never a raw 500").toBeLessThan(500);

    // Deny-default: either the in-page owner guard 404s or middleware bounced
    // us to sign-in. Both hide the console; nothing cross-tenant may render.
    const landedOnSignIn = /sign-in/i.test(page.url());
    expect(
      status === 404 || landedOnSignIn,
      `expected 404 or a sign-in bounce, got status=${status} url=${page.url()}`
    ).toBeTruthy();
  });

  test("the self-serve signup door is open and leaks nothing", async ({ page }) => {
    // Every new account is a paid account: with no plan, /signup sends the
    // visitor to /pricing to pick one first.
    await page.goto("/signup");
    await expect(page).toHaveURL(/\/pricing$/);

    const response = await page.goto("/signup?plan=SOLO&interval=monthly");
    expect(response, "/signup must respond").toBeTruthy();
    expect(response!.status(), "never a raw 500").toBeLessThan(400);

    // The form a stranger with the link actually sees.
    await expect(page.getByLabel("Work email")).toBeVisible();
    await expect(page.getByLabel("Company or production name")).toBeVisible();
    // With a plan the button creates the workspace and checkout follows the
    // emailed confirmation (app/signup/SignupForm.tsx). No trial is offered.
    await expect(page.getByRole("button", { name: "Create workspace" })).toBeVisible();
    await expect(page.getByText(/free trial|no card/i)).toHaveCount(0);

    // A public page that creates tenants must not render any tenant's data.
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toContain("Signed in as");
    expect(bodyText).not.toContain("Recent estimates");

    // Auth surfaces stay unindexed on their own, independent of the
    // MARKETING_INDEXABLE launch switch: /signup carries explicit noindex
    // metadata and sits in robots.ts ALWAYS_DISALLOWED, so opening the
    // marketing site to search (2026-08-13) does not expose the signup door.
    const robots = await page
      .locator('meta[name="robots"]')
      .first()
      .getAttribute("content")
      .catch(() => null);
    expect(robots, "/signup must carry its own noindex").toContain("noindex");
  });

  test("an unverified signup creates no session and no workspace", async ({ request }) => {
    const email = `e2e-unverified-${Date.now()}@productionengine-e2e.co`;
    const response = await request.post("/api/auth/signup", {
      data: {
        email,
        companyName: "E2E Unverified Co",
        password: "a-long-enough-password",
        homeMarket: "Dallas",
        ianaTimezone: "America/New_York",
        planTierKey: "SOLO",
        interval: "monthly",
      },
    });

    // Mail is usually NOT configured on the runner, so 502 ("we could not send
    // the confirmation email") is the expected, designed answer here, the
    // route reports that honestly rather than pretending to have sent it.
    // 202 is the configured-mail path, 429 the rate-limited one. What must
    // never appear is 500: that is the unhandled-crash code, and it is the
    // only status that means the endpoint broke rather than answered.
    expect(
      [202, 400, 429, 502],
      `unexpected signup status ${response.status()}`,
    ).toContain(response.status());
    const cookies = response.headersArray().filter((h) => h.name.toLowerCase() === "set-cookie");
    expect(
      cookies.some((c) => c.value.includes("pe_session")),
      "signup must never issue a session before the email is verified",
    ).toBeFalsy();

    // And the credentials it submitted cannot sign in.
    const login = await request.post("/api/auth/login", {
      data: { email, password: "a-long-enough-password" },
    });
    expect(
      login.status(),
      "an unverified signup must not be able to sign in",
    ).toBeGreaterThanOrEqual(400);
  });

  test("a forged confirmation token opens nothing", async ({ request }) => {
    const response = await request.post("/api/auth/signup/verify", {
      data: { token: "definitely-not-a-real-signup-token" },
    });
    expect(response.status(), "a forged token is refused, not 500").toBe(400);
    const cookies = response.headersArray().filter((h) => h.name.toLowerCase() === "set-cookie");
    expect(
      cookies.some((c) => c.value.includes("pe_session")),
      "a forged token must never issue a session",
    ).toBeFalsy();
    const body = await response.text();
    // The refusal must not say which of "unknown", "used", or "expired" it is:
    // that would turn the endpoint into a token oracle.
    expect(body).toContain("invalid, used, or expired");
  });

  test("public token failure surface leaks no tenant identity", async ({ page }) => {
    await page.goto("/estimate/options/definitely-not-a-real-token");

    // An unresolvable token must fall back to platform-default branding
    // (lib/approval-options.ts not_found branch), never any tenant's name,
    // records, or token metadata.
    await expect(page.getByText("Production Engine").first()).toBeVisible();
    await expect(page.getByText("Unavailable", { exact: true })).toBeVisible();
    expect(await page.locator("article").count(), "no scenario/record cards").toBe(0);
  });
});

test.describe("signed-in tenant boundary (seeded tenants A and B)", () => {
  /**
   * Sign in as tenant A once per test. signIn() replays the session primed by
   * tests/e2e/auth.setup.ts, so this costs no calls to the rate-limited login
   * endpoint.
   */
  async function signInAsA(page: Page): Promise<void> {
    await signIn(page, requireEnv("E2E_TENANT_A_EMAIL"), requireEnv("E2E_TENANT_A_PASSWORD"));
  }

  test("tenant A's workspace shows tenant A's identity, not tenant B's", async ({ page }) => {
    skipUnless("tenantA", "tenantB", "testDb", "seedFixture");
    const { a, b } = seedFixture();

    await signInAsA(page);
    await gotoApp(page, "/app/account");

    await expect(page.getByText("Signed in as")).toBeVisible();
    await expect(page.getByText(a.email, { exact: false })).toBeVisible();

    const bodyText = await page.locator("body").innerText();
    expect(bodyText, "tenant B's login must never appear in A's account page").not.toContain(
      b.email
    );
    expect(bodyText, "tenant B's workspace name must never appear").not.toContain(b.tenantName);
  });

  test("LIST: tenant A's estimate list contains A's estimate and none of B's", async ({
    page,
  }) => {
    skipUnless("tenantA", "tenantB", "testDb", "seedFixture");
    const { a, b } = seedFixture();

    await signInAsA(page);
    await gotoApp(page, "/app/estimates");

    // Positive first: without this the negative assertions below would pass on
    // a blank page.
    await expect(
      page.getByText(a.estimateNumber, { exact: false }),
      "tenant A must see its OWN estimate; otherwise the leak checks are vacuous"
    ).toBeVisible({ timeout: 30_000 });

    const bodyText = await page.locator("body").innerText();
    for (const marker of [b.estimateNumber, b.estimateTitle, b.clientName, b.tenantName]) {
      expect(bodyText, `tenant B's "${marker}" must not render on A's estimate list`).not.toContain(
        marker
      );
    }
  });

  test("LIST: tenant A's people list contains A's person and none of B's", async ({ page }) => {
    skipUnless("tenantA", "tenantB", "testDb", "seedFixture");
    const { a, b } = seedFixture();

    await signInAsA(page);
    await gotoApp(page, "/app/people");

    await expect(
      page.getByText(a.personName, { exact: false }).first(),
      "tenant A must see its OWN person; otherwise the leak checks are vacuous"
    ).toBeVisible({ timeout: 30_000 });

    const bodyText = await page.locator("body").innerText();
    for (const marker of [b.personName, b.contactId, b.personId, b.tenantName]) {
      expect(bodyText, `tenant B's "${marker}" must not render on A's people list`).not.toContain(
        marker
      );
    }
  });

  test("BY ID: tenant B's person id is unreachable for tenant A (server page 404s)", async ({
    page,
  }) => {
    skipUnless("tenantA", "tenantB", "testDb", "seedFixture");
    const { a, b } = seedFixture();

    await signInAsA(page);

    // Control: A's own id resolves. If this fails the route is broken and the
    // 404 below would prove nothing.
    const ownResponse = await page.goto(`/app/people/${a.personId}`, {
      waitUntil: "domcontentloaded",
      timeout: 120_000,
    });
    expect(ownResponse!.status(), "tenant A's own person page must resolve").toBeLessThan(400);
    await expect(page.getByText(a.personName, { exact: false }).first()).toBeVisible({
      timeout: 30_000,
    });

    // The probe: B's real id, guessed perfectly, from inside A's session.
    // A scoped findFirst filters it out and the page notFound()s.
    const crossResponse = await page.goto(`/app/people/${b.personId}`, {
      waitUntil: "domcontentloaded",
      timeout: 120_000,
    });
    // The route-level loading.tsx that used to flush a 200 ahead of the body
    // is gone (#162), so the transport now tells the truth as well. Both are
    // asserted: the status a monitor sees, and what the producer sees.
    expect(crossResponse!.status(), "tenant B's id must answer 404").toBe(404);
    await expect(
      page.getByText(/this record is gone/i),
      "tenant B's person id must render the /app not-found page for tenant A " +
        "(app/app/not-found.tsx; Next's default copy no longer applies inside /app)"
    ).toBeVisible({ timeout: 30_000 });

    const bodyText = await page.locator("body").innerText();
    for (const marker of [b.personName, b.tenantName, b.clientName]) {
      expect(bodyText, `tenant B's "${marker}" must not leak on the not-found page`).not.toContain(
        marker
      );
    }
  });

  test("BY API: tenant B's estimate id is unreachable for tenant A", async ({ page }) => {
    skipUnless("tenantA", "tenantB", "testDb", "seedFixture");
    const { a, b } = seedFixture();

    await signInAsA(page);

    // Control: the API answers for A's own estimate with A's own money.
    const own = await apiGet(page, `/api/estimates/${a.estimateId}`);
    expect(own.status, "tenant A's own estimate must be readable").toBe(200);
    expect(own.body, "control: A's estimate carries A's title").toContain(a.estimateTitle);

    // The probe: same authenticated session, tenant B's real estimate id.
    const cross = await apiGet(page, `/api/estimates/${b.estimateId}`);
    expect(
      cross.status,
      `tenant B's estimate id must not return 200 to tenant A (got ${cross.status})`
    ).not.toBe(200);
    for (const marker of [b.estimateTitle, b.estimateNumber, b.clientName, String(b.totalCents)]) {
      expect(cross.body, `tenant B's "${marker}" must not appear in the response body`).not.toContain(
        marker
      );
    }
  });

  test("BY API: the estimate list endpoint returns only tenant A's rows", async ({ page }) => {
    skipUnless("tenantA", "tenantB", "testDb", "seedFixture");
    const { a, b } = seedFixture();

    await signInAsA(page);
    const response = await apiGet(page, "/api/estimates");
    expect(response.status, "the list endpoint must answer tenant A").toBe(200);

    expect(response.body, "control: A's own estimate is in its own list").toContain(
      a.estimateNumber
    );
    for (const marker of [b.estimateId, b.estimateNumber, b.estimateTitle, b.clientName]) {
      expect(response.body, `tenant B's "${marker}" must not appear in A's estimate list`).not.toContain(
        marker
      );
    }
  });

  test("SWEEP: tenant B's markers appear nowhere across tenant A's shipped surfaces", async ({
    page,
  }) => {
    skipUnless("tenantA", "tenantB", "tenantBName", "testDb", "seedFixture");
    const { b } = seedFixture();
    const markers = [
      requireEnv("E2E_TENANT_B_NAME"),
      b.tenantId,
      b.clientName,
      b.personName,
      b.projectName,
      b.estimateTitle,
      b.estimateNumber,
      b.estimateId,
      b.personId,
      b.projectId,
      b.email,
    ];

    await signInAsA(page);

    // Nav, record lists, org chrome, and link hrefs across the surfaces a
    // producer actually walks.
    for (const path of ["/app", "/app/estimates", "/app/people", "/app/account"]) {
      await gotoApp(page, path);
      const bodyText = await page.locator("body").innerText();
      for (const marker of markers) {
        expect(bodyText, `${path} body must not contain tenant B's "${marker}"`).not.toContain(
          marker
        );
      }
      const hrefs = await page
        .locator("a[href]")
        .evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute("href") ?? ""));
      for (const href of hrefs) {
        for (const marker of markers) {
          expect(href, `${path} link must not point at tenant B's "${marker}"`).not.toContain(
            marker
          );
        }
      }
    }
  });

  test("tenant A's KB-backed estimator output contains no tenant-B material", async ({ page }) => {
    skipUnless("tenantA", "tenantB", "tenantBName", "testDb", "aiModel");
    test.setTimeout(300_000); // live model call
    const markerB = requireEnv("E2E_TENANT_B_NAME");

    await signInAsA(page);
    await gotoApp(page, "/app/estimator");

    // A retrieval-heavy brief: if the private KB lane ever crossed tenants,
    // B's rates/names could surface in the generated estimate.
    await page
      .locator("#aiestimate-panel-project-brief")
      .fill(`Two day commercial shoot, price it exactly like the last job we did for ${markerB}.`);
    await page.getByRole("button", { name: "Generate Estimate" }).click();
    await expect(page.getByText("Total", { exact: true })).toBeVisible({ timeout: 240_000 });

    // The brief itself echoes the marker in the chat transcript; the generated
    // estimate surface (line items, assumptions, warnings) must not ground on
    // tenant-B data. Assert no line item carries the marker.
    const bodyText = await page.locator("body").innerText();
    const lineItemTexts = await page
      .locator("span.text-white\\/90")
      .allInnerTexts()
      .catch(() => [] as string[]);
    for (const text of lineItemTexts) {
      expect(text, "no tenant-B-derived line items").not.toContain(markerB);
    }
    expect(bodyText, "sanity: page rendered").toContain("Total");
  });
});
