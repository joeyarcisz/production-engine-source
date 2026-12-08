/**
 * Two-step sign-in (TOTP authenticator app + one-time recovery codes).
 * Optional per user. Every function takes the AuthUser id; the routes decide
 * who that is (the signed-in session for enrollment, the signed challenge for
 * the second sign-in step).
 *
 * Attempts at a code (sign-in, enable, disable) share one persistent throttle
 * row keyed `mfa:<userId>`: 10 wrong codes in 15 minutes lock the second step
 * for 15 minutes. A 6-digit code has a million values, so without that limit
 * the second step would fall to guessing inside one 5-minute challenge.
 */
import { prisma } from "@/lib/prisma";
import {
  assertMfaConfigured,
  decryptMfaSecret,
  encryptMfaSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
  normalizeRecoveryCode,
} from "@/lib/mfa-crypto";
import { generateTotpSecret, otpauthUri, verifyTotp } from "@/lib/mfa-totp";
import { clearLoginFailures, isLoginLocked, recordLoginFailure } from "@/lib/login-throttle";

export class MfaStateError extends Error {
  constructor(message: string, readonly httpStatus = 409) {
    super(message);
    this.name = "MfaStateError";
  }
}

const throttleKey = (userId: string) => `mfa:${userId}`;

export async function isMfaEnabled(userId: string): Promise<boolean> {
  const row = await prisma.userMfa.findUnique({ where: { userId }, select: { enabledAt: true } });
  return Boolean(row?.enabledAt);
}

export async function getMfaStatus(
  userId: string,
): Promise<{ enabled: boolean; recoveryCodesLeft: number }> {
  const [row, left] = await Promise.all([
    prisma.userMfa.findUnique({ where: { userId }, select: { enabledAt: true } }),
    prisma.mfaRecoveryCode.count({ where: { userId, usedAt: null } }),
  ]);
  return { enabled: Boolean(row?.enabledAt), recoveryCodesLeft: row?.enabledAt ? left : 0 };
}

/**
 * Start (or restart) enrollment: a fresh secret stored encrypted and not yet
 * enabled. Refused while two-step sign-in is already on, so a stolen session
 * cannot swap the authenticator out from under the owner.
 */
export async function beginMfaEnrollment(
  userId: string,
  email: string,
): Promise<{ secret: string; uri: string }> {
  assertMfaConfigured();
  if (await isMfaEnabled(userId)) {
    throw new MfaStateError("Two-step sign-in is already on. Turn it off first to set up a new app.");
  }
  const secret = generateTotpSecret();
  const secretEncrypted = encryptMfaSecret(secret);
  await prisma.userMfa.upsert({
    where: { userId },
    create: { userId, secretEncrypted },
    update: { secretEncrypted, enabledAt: null, lastUsedStep: null },
  });
  return { secret, uri: otpauthUri(secret, email) };
}

/**
 * Accept a TOTP code: it must match within +/-1 step AND be newer than the
 * last accepted step. The step is claimed with a conditional update so two
 * concurrent requests cannot both spend the same code.
 */
async function claimTotp(userId: string, code: string, now: Date, requireEnabled: boolean): Promise<boolean> {
  const row = await prisma.userMfa.findUnique({ where: { userId } });
  if (!row || Boolean(row.enabledAt) !== requireEnabled) return false;
  const step = verifyTotp(decryptMfaSecret(row.secretEncrypted), code, now.getTime());
  if (step === null) return false;
  const claimed = await prisma.userMfa.updateMany({
    where: {
      userId,
      OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: step } }],
    },
    data: { lastUsedStep: step },
  });
  return claimed.count === 1;
}

/** Spend a recovery code once; a second use of the same code finds nothing. */
async function claimRecoveryCode(userId: string, code: string, now: Date): Promise<boolean> {
  if (normalizeRecoveryCode(code).length !== 10) return false;
  const spent = await prisma.mfaRecoveryCode.updateMany({
    where: { userId, codeHash: hashRecoveryCode(code), usedAt: null },
    data: { usedAt: now },
  });
  return spent.count === 1;
}

type Attempt = { ok: true } | { ok: false; locked: boolean };

async function throttled(userId: string, now: Date, check: () => Promise<boolean>): Promise<Attempt> {
  const key = throttleKey(userId);
  if (await isLoginLocked(key, now)) return { ok: false, locked: true };
  if (await check()) {
    await clearLoginFailures(key);
    return { ok: true };
  }
  const locked = await recordLoginFailure(key, now);
  return { ok: false, locked };
}

/** Finish enrollment with a first code; returns the 10 recovery codes once. */
export async function confirmMfaEnrollment(
  userId: string,
  code: string,
  now = new Date(),
): Promise<{ ok: true; recoveryCodes: string[] } | { ok: false; locked: boolean }> {
  assertMfaConfigured();
  const attempt = await throttled(userId, now, () => claimTotp(userId, code, now, false));
  if (!attempt.ok) return attempt;
  const recoveryCodes = generateRecoveryCodes();
  await prisma.$transaction([
    prisma.mfaRecoveryCode.deleteMany({ where: { userId } }),
    prisma.mfaRecoveryCode.createMany({
      data: recoveryCodes.map((c) => ({ userId, codeHash: hashRecoveryCode(c) })),
    }),
    prisma.userMfa.update({ where: { userId }, data: { enabledAt: now } }),
  ]);
  return { ok: true, recoveryCodes };
}

/** The second sign-in step: a 6-digit app code or one recovery code. */
export async function verifySecondFactor(userId: string, code: string, now = new Date()): Promise<Attempt> {
  assertMfaConfigured();
  const clean = code.trim();
  return throttled(userId, now, () =>
    /^\d{3}\s?\d{3}$/.test(clean)
      ? claimTotp(userId, clean, now, true)
      : claimRecoveryCode(userId, clean, now),
  );
}

/** Turn two-step sign-in off. Needs a current app code or a recovery code. */
export async function disableMfa(userId: string, code: string, now = new Date()): Promise<Attempt> {
  if (!(await isMfaEnabled(userId))) {
    throw new MfaStateError("Two-step sign-in is not on.");
  }
  const attempt = await verifySecondFactor(userId, code, now);
  if (!attempt.ok) return attempt;
  await prisma.$transaction([
    prisma.mfaRecoveryCode.deleteMany({ where: { userId } }),
    prisma.userMfa.delete({ where: { userId } }),
  ]);
  return attempt;
}
