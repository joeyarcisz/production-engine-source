/**
 * Medium-severity findings from the source review, one block each. Each test
 * here fails on the code before its fix.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

describe("QuickBooks connection is bound to the browser that started it", () => {
  const source = read("app/api/admin/quickbooks/callback/route.ts");

  it("reads the signed-in session and requires the same user and workspace as the state", () => {
    assert.match(source, /tenantContextFromSession\(await getSession\(\)\)/);
    assert.match(source, /signedIn\.tenantId !== tenantId/);
    assert.match(source, /signedIn\.userId !== verified\.userId/);
    assert.match(source, /reason=session_mismatch/);
  });

  it("checks the session after verifying the state and before claiming it or exchanging the code", () => {
    const stateCheck = source.indexOf("verifyQuickBooksOAuthState(");
    const sessionCheck = source.indexOf("signedIn.userId !== verified.userId");
    const claim = source.indexOf("oauthStateHash: null, oauthStateExpiresAt: null");
    const exchange = source.indexOf("exchangeCodeForTokens(code)");
    assert.ok(stateCheck >= 0 && sessionCheck > stateCheck, "session check follows state verification");
    assert.ok(claim > sessionCheck, "the state is claimed only after the session check");
    assert.ok(exchange > sessionCheck, "the code is exchanged only after the session check");
  });

  it("only an active member's role counts", () => {
    assert.match(source, /clerkUserId: verified\.userId, status: "ACTIVE"/);
  });

  it("the integrations page explains a session mismatch", () => {
    assert.match(read("app/app/system/integrations/page.tsx"), /reason === "session_mismatch"/);
  });
});
