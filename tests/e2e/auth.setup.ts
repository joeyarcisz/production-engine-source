/**
 * One credential exchange per seeded tenant, per run.
 *
 * Runs as the "auth-setup" Playwright project that every browser project
 * depends on, so the signed-in specs replay a cookie instead of hitting
 * /api/auth/login. The login route throttles to a 429 after ~20 attempts per
 * (ip, email) inside 10 minutes and then serves the sign-in page to
 * authenticated navigations, which surfaces as "the tenant has no data"
 * rather than as a rate limit. Priming here keeps the whole suite at two
 * logins total.
 */
import { test as setup } from "@playwright/test";
import { hasCaps, primeSession, requireEnv } from "./helpers/env";

setup("prime tenant A session", async ({ context }) => {
  setup.skip(!hasCaps("tenantA"), "needs env: E2E_TENANT_A_EMAIL, E2E_TENANT_A_PASSWORD");
  await primeSession(
    context,
    requireEnv("E2E_TENANT_A_EMAIL"),
    requireEnv("E2E_TENANT_A_PASSWORD")
  );
});

setup("prime tenant B session", async ({ context }) => {
  setup.skip(!hasCaps("tenantB"), "needs env: E2E_TENANT_B_EMAIL, E2E_TENANT_B_PASSWORD");
  await primeSession(
    context,
    requireEnv("E2E_TENANT_B_EMAIL"),
    requireEnv("E2E_TENANT_B_PASSWORD")
  );
});
