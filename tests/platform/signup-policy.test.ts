/**
 * What a stranger is allowed to type into the front door.
 *
 * Everything a self-serve workspace is built from comes through this
 * validator, including the slug that becomes a globally unique key and the
 * document prefix that shows up on the customer's paperwork.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { isBlockedTestEmail } from "../../lib/email-blocklist";
import {
  MIN_PASSWORD_LENGTH,
  documentPrefixFrom,
  isReservedSlug,
  isValidTimezone,
  slugBaseFrom,
  slugCandidates,
  validateSignup,
} from "../../lib/signup/policy";

const OPTIONS = { isBlockedEmail: isBlockedTestEmail };

function base(overrides: Partial<Parameters<typeof validateSignup>[0]> = {}) {
  return {
    email: "producer@northstarfilms.co",
    companyName: "Northstar Films",
    fullName: "Dana Reyes",
    password: "a-long-enough-password",
    homeMarket: "Dallas",
    ianaTimezone: "America/New_York",
    ...overrides,
  };
}

describe("signup validation", () => {
  test("a complete, ordinary submission is accepted and normalised", () => {
    const result = validateSignup(base({ email: "  Producer@Northstarfilms.co " }), OPTIONS);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.value.email, "producer@northstarfilms.co");
    assert.equal(result.value.companyName, "Northstar Films");
    assert.equal(result.value.slugBase, "northstar-films");
    assert.equal(result.value.documentNumberPrefix, "NORT");
  });

  test("a malformed email is refused", () => {
    for (const email of ["", "nope", "a@b", "a b@c.com", "@nowhere.com", "x@.com"]) {
      const result = validateSignup(base({ email }), OPTIONS);
      assert.equal(result.ok, false, `"${email}" must not be accepted`);
      assert.equal(result.ok === false && result.error.field, "email");
    }
  });

  test("addresses that can never be real are refused", () => {
    // Reserved test TLDs and example domains, via the existing blocklist.
    for (const email of ["a@example.com", "a@thing.test", "a@thing.invalid"]) {
      const result = validateSignup(base({ email }), OPTIONS);
      assert.equal(result.ok, false, `"${email}" must not be accepted`);
    }
  });

  test("a disposable-looking address is NOT refused, by decision", () => {
    // Documented choice: blocking disposable domains rejects real customers
    // and buys little, because the expensive resource is capped separately.
    const result = validateSignup(base({ email: "dana@mailinator.com" }), OPTIONS);
    assert.equal(result.ok, true);
  });

  test("a short password is refused", () => {
    const result = validateSignup(base({ password: "x".repeat(MIN_PASSWORD_LENGTH - 1) }), OPTIONS);
    assert.equal(result.ok, false);
    assert.equal(result.ok === false && result.error.field, "password");
  });

  test("company name, home market, and time zone are all required", () => {
    assert.equal(validateSignup(base({ companyName: " " }), OPTIONS).ok, false);
    assert.equal(validateSignup(base({ homeMarket: "" }), OPTIONS).ok, false);
    assert.equal(validateSignup(base({ ianaTimezone: "Mars/Olympus" }), OPTIONS).ok, false);
  });

  test("oversized input is refused rather than truncated into the database", () => {
    assert.equal(validateSignup(base({ companyName: "x".repeat(200) }), OPTIONS).ok, false);
    assert.equal(validateSignup(base({ password: "x".repeat(500) }), OPTIONS).ok, false);
    assert.equal(validateSignup(base({ email: `${"x".repeat(250)}@a.com` }), OPTIONS).ok, false);
  });
});

describe("workspace identifiers derived from what the customer typed", () => {
  test("slugs are URL safe whatever the company is called", () => {
    assert.equal(slugBaseFrom("Northstar Films"), "northstar-films");
    assert.equal(slugBaseFrom("  Bright  &  Co.  "), "bright-co");
    assert.equal(slugBaseFrom("Ünïcode Studio"), "unicode-studio");
    assert.equal(slugBaseFrom("!!!"), "workspace", "an unusable name still yields a slug");
    assert.equal(slugBaseFrom(""), "workspace");
    assert.ok(slugBaseFrom("x".repeat(200)).length <= 40);
    assert.ok(!slugBaseFrom("x".repeat(200)).endsWith("-"));
  });

  test("platform route names cannot be claimed by a customer workspace", () => {
    for (const reserved of ["admin", "api", "app", "platform", "signup", "system"]) {
      assert.equal(isReservedSlug(reserved), true, `"${reserved}" must be reserved`);
      const result = validateSignup(base({ companyName: reserved }), OPTIONS);
      assert.equal(result.ok, true);
      assert.equal(
        result.ok && result.value.slugBase,
        `${reserved}-workspace`,
        "a reserved name is deflected, not accepted as-is",
      );
    }
  });

  test("slug candidates are distinct so a name collision resolves", () => {
    const candidates = slugCandidates("northstar-films");
    assert.equal(candidates[0], "northstar-films");
    assert.equal(candidates[1], "northstar-films-2");
    assert.equal(new Set(candidates).size, candidates.length);
  });

  test("document prefixes come from the customer's own name, never a literal", () => {
    assert.equal(documentPrefixFrom("Northstar Films"), "NORT");
    assert.equal(documentPrefixFrom("A&B"), "AB");
    assert.equal(documentPrefixFrom("...."), "PE", "an unusable name still yields a prefix");
  });

  test("time zone validation accepts IANA names and rejects invention", () => {
    assert.equal(isValidTimezone("America/New_York"), true);
    assert.equal(isValidTimezone("UTC"), true);
    assert.equal(isValidTimezone("Europe/London"), true);
    assert.equal(isValidTimezone(""), false);
    assert.equal(isValidTimezone("Not/AZone"), false);
  });
});

/**
 * Structural guard, not a behaviour test.
 *
 * The signup route originally signed a bare session payload with
 * signSessionToken. Since the session registry landed, a token without a `sid`
 * is refused by lib/app-auth.ts on the very next request, so that route would
 * have handed every brand-new owner a cookie that died immediately, and the
 * symptom would have looked like a mystery sign-out rather than a bug in
 * signup. The integration test proves issueSession works; this proves the
 * ROUTES actually call it, which is the part that regressed.
 */
describe("every route that issues a session goes through the registry", () => {
  const AUTH_ROUTES = "app/api";

  function walk(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else if (entry.name.endsWith(".ts")) out.push(full);
    }
    return out;
  }

  const minters = walk(AUTH_ROUTES).filter((file) => {
    const source = readFileSync(file, "utf8");
    // Setting the cookie to a NON-EMPTY value is minting. logout writes
    // `value: ""` with maxAge 0 to clear it, which needs no registry row.
    for (const block of source.matchAll(
      /cookies\.set\(\s*\{(?:[^{}]|\{[^{}]*\})*\}/g,
    )) {
      const body = block[0];
      if (!/name:\s*SESSION_COOKIE/.test(body)) continue;
      if (/value:\s*""/.test(body)) continue;
      return true;
    }
    return false;
  });

  test("the scan found the routes it is supposed to police", () => {
    assert.ok(
      minters.length >= 5,
      `expected several session-minting routes, found ${minters.length}`,
    );
    assert.ok(
      minters.some((file) => file.includes("signup/verify")),
      "the signup verification route must be covered by this scan",
    );
  });

  for (const file of minters) {
    test(`${file} mints through issueSession`, () => {
      const source = readFileSync(file, "utf8");
      assert.match(
        source,
        /import \{[^}]*issueSession[^}]*\} from "@\/lib\/session-registry"/,
        `${file} sets the session cookie but does not import issueSession`,
      );
      // signSessionToken produces a token with no UserSession row behind it.
      const code = source
        .split("\n")
        .filter((line) => !line.trim().startsWith("//") && !line.trim().startsWith("*"))
        .join("\n");
      assert.doesNotMatch(
        code,
        /\bsignSessionToken\s*\(/,
        `${file} calls signSessionToken directly; that token would carry no sid`,
      );
    });
  }
});
