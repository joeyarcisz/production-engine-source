/**
 * The hand-sized RFC 6238 implementation (lib/mfa-totp.ts), pinned to the
 * RFC's own Appendix B vectors, plus the +/-1 step clock-skew window, the
 * sign-in challenge, and the at-rest envelope.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  base32Decode,
  base32Encode,
  generateTotpSecret,
  hotp,
  otpauthUri,
  totpCode,
  totpStep,
  verifyTotp,
} from "../../lib/mfa-totp";
import { signMfaChallenge, verifyMfaChallenge, MFA_CHALLENGE_TTL_SECONDS } from "../../lib/mfa-challenge";
import {
  MfaConfigError,
  decryptMfaSecret,
  encryptMfaSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
} from "../../lib/mfa-crypto";

// RFC 6238 Appendix B: SHA-1 seed "12345678901234567890", 8 digits.
const RFC_KEY = Buffer.from("12345678901234567890", "ascii");
const RFC_VECTORS: Array<[number, string]> = [
  [59, "94287082"],
  [1111111109, "07081804"],
  [1111111111, "14050471"],
  [1234567890, "89005924"],
  [2000000000, "69279037"],
  [20000000000, "65353130"],
];

test("RFC 6238 Appendix B SHA-1 vectors", () => {
  for (const [seconds, expected] of RFC_VECTORS) {
    assert.equal(hotp(RFC_KEY, Math.floor(seconds / 30), 8), expected, `T=${seconds}`);
  }
});

test("base32 round-trips and matches the RFC 4648 example", () => {
  assert.equal(base32Encode(Buffer.from("foobar")), "MZXW6YTBOI");
  assert.equal(base32Decode("MZXW6YTBOI").toString(), "foobar");
  const secret = generateTotpSecret();
  assert.equal(secret.length, 32);
  assert.equal(base32Encode(base32Decode(secret)), secret);
});

test("verifyTotp accepts the current step and +/-1 step of clock skew, nothing wider", () => {
  const secret = generateTotpSecret();
  const now = Date.UTC(2026, 8, 23, 12, 0, 15);
  const step = totpStep(now);
  assert.equal(verifyTotp(secret, totpCode(secret, now), now), step);
  // Phone clock 30 seconds behind, or ahead.
  assert.equal(verifyTotp(secret, totpCode(secret, now - 30_000), now), step - 1);
  assert.equal(verifyTotp(secret, totpCode(secret, now + 30_000), now), step + 1);
  // Two steps out is refused both ways.
  const early = totpCode(secret, now - 60_000);
  const late = totpCode(secret, now + 60_000);
  const nearby = new Set([-1, 0, 1].map((d) => totpCode(secret, now + d * 30_000)));
  if (!nearby.has(early)) assert.equal(verifyTotp(secret, early, now), null);
  if (!nearby.has(late)) assert.equal(verifyTotp(secret, late, now), null);
  // Shape checks.
  assert.equal(verifyTotp(secret, "12345", now), null);
  assert.equal(verifyTotp(secret, "abcdef", now), null);
  const spaced = totpCode(secret, now).replace(/^(\d{3})/, "$1 ");
  assert.equal(verifyTotp(secret, spaced, now), step);
});

test("otpauth URI carries the secret and the issuer", () => {
  const uri = otpauthUri("JBSWY3DPEHPK3PXP", "a@b.test");
  assert.match(uri, /^otpauth:\/\/totp\/Production%20Engine%3Aa%40b\.test\?/);
  assert.match(uri, /secret=JBSWY3DPEHPK3PXP/);
  assert.match(uri, /issuer=Production\+Engine/);
});

test("sign-in challenge: signed, expiring, and never a session token", () => {
  const secret = "challenge-secret-0123456789abcdef0123";
  const now = 1_800_000_000;
  const token = signMfaChallenge("user_1", 3, now, secret);
  assert.deepEqual(
    { ...verifyMfaChallenge(token, now + 10, secret) },
    { purpose: "mfa-login", uid: "user_1", tv: 3, exp: now + MFA_CHALLENGE_TTL_SECONDS },
  );
  assert.equal(verifyMfaChallenge(token, now + MFA_CHALLENGE_TTL_SECONDS, secret), null);
  assert.equal(verifyMfaChallenge(token, now, "another-secret-0123456789abcdef012345"), null);
  const [p, body, sig] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ purpose: "mfa-login", uid: "user_2", tv: 3, exp: now + 300 })).toString("base64url");
  assert.equal(verifyMfaChallenge(`${p}.${forged}.${sig}`, now, secret), null);
  assert.equal(verifyMfaChallenge(`v1.${body}.${sig}`, now, secret), null);
});

test("secrets are encrypted at rest and the key is required", () => {
  const saved = process.env.MFA_ENCRYPTION_KEY;
  try {
    delete process.env.MFA_ENCRYPTION_KEY;
    assert.throws(() => encryptMfaSecret("JBSWY3DPEHPK3PXP"), MfaConfigError);
    process.env.MFA_ENCRYPTION_KEY = "short";
    assert.throws(() => encryptMfaSecret("JBSWY3DPEHPK3PXP"), MfaConfigError);
    process.env.MFA_ENCRYPTION_KEY = "mfa-test-key-0123456789abcdef0123456789";
    const sealed = encryptMfaSecret("JBSWY3DPEHPK3PXP");
    assert.ok(!sealed.includes("JBSWY3DPEHPK3PXP"));
    assert.equal(decryptMfaSecret(sealed), "JBSWY3DPEHPK3PXP");
    process.env.MFA_ENCRYPTION_KEY = "a-different-key-0123456789abcdef012345";
    assert.throws(() => decryptMfaSecret(sealed));
  } finally {
    if (saved === undefined) delete process.env.MFA_ENCRYPTION_KEY;
    else process.env.MFA_ENCRYPTION_KEY = saved;
  }
});

test("recovery codes: ten distinct, hashed without case or dash mattering", () => {
  const codes = generateRecoveryCodes();
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  for (const c of codes) assert.match(c, /^[a-z2-9]{5}-[a-z2-9]{5}$/);
  const [first] = codes;
  assert.equal(hashRecoveryCode(first), hashRecoveryCode(first.toUpperCase().replace("-", " ")));
  assert.notEqual(hashRecoveryCode(first), first);
});
