import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/resend-client";
import { NO_EXPIRY } from "@/lib/link-expiry";

const PLATFORM_MAIL_FROM =
  process.env.PE_MAIL_FROM ??
  "Production Engine <no-reply@production-engine.com>";

export type ResetTokenReason = "not_found" | "expired" | "used";

export function hashResetToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

/** The link stays open until it is used or a newer one replaces it. */
export async function issuePasswordResetToken(userId: string) {
  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = hashResetToken(rawToken);
  const expiresAt = NO_EXPIRY;

  await prisma.$transaction([
    prisma.passwordResetToken.updateMany({
      where: { userId, usedAt: null },
      data: { usedAt: new Date() },
    }),
    prisma.passwordResetToken.create({
      data: { userId, tokenHash, expiresAt },
    }),
  ]);

  return { rawToken, expiresAt };
}

export async function verifyPasswordResetToken(
  rawToken: string,
): Promise<
  { ok: true; userId: string } | { ok: false; reason: ResetTokenReason }
> {
  if (!rawToken) return { ok: false, reason: "not_found" };
  const row = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashResetToken(rawToken) },
    select: { userId: true, expiresAt: true, usedAt: true },
  });
  if (!row) return { ok: false, reason: "not_found" };
  if (row.usedAt) return { ok: false, reason: "used" };
  if (row.expiresAt <= new Date()) return { ok: false, reason: "expired" };
  return { ok: true, userId: row.userId };
}

export async function consumePasswordResetToken(rawToken: string) {
  if (!rawToken) return null;
  const tokenHash = hashResetToken(rawToken);
  return prisma.$transaction(async (tx) => {
    const changed = await tx.passwordResetToken.updateMany({
      where: { tokenHash, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (changed.count !== 1) return null;
    return tx.passwordResetToken.findUnique({
      where: { tokenHash },
      select: { userId: true },
    });
  });
}

export async function sendPasswordResetEmail({
  email,
  name,
  rawToken,
  baseUrl,
}: {
  email: string;
  name: string | null;
  rawToken: string;
  baseUrl: string;
}) {
  const resetUrl = `${baseUrl}/set-password/${encodeURIComponent(rawToken)}`;
  const greeting = name ? `Hi ${escapeHtml(name)},` : "Hi there,";
  const html = `<!doctype html><html><body style="font-family:Helvetica,Arial,sans-serif;background:#0a0a0a;color:#e0e0e0;margin:0;padding:32px"><div style="max-width:560px;margin:0 auto;background:#0f0f0f;border:1px solid #303030;padding:32px"><div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#999;margin-bottom:16px">Production Engine</div><h1 style="font-size:24px;text-transform:uppercase;color:#fff;margin:0 0 24px">Password reset</h1><p style="line-height:1.6">${greeting}</p><p style="line-height:1.6">We received a request to reset your Production Engine password.</p><div style="margin:32px 0"><a href="${resetUrl}" style="display:inline-block;background:#e0e0e0;color:#000;padding:14px 28px;text-decoration:none;font-weight:bold;text-transform:uppercase;letter-spacing:2px;font-size:13px">Reset password</a></div><p style="font-size:13px;color:#999;line-height:1.6">This link can only be used once. If you did not request this, ignore this email and your password will remain unchanged.</p></div></body></html>`;
  return sendEmail(
    {
      from: PLATFORM_MAIL_FROM,
      to: email,
      subject: "Reset your Production Engine password",
      html,
    },
    {
      route: "lib/password-recovery.sendPasswordResetEmail",
      platform: true,
      throwOnError: true,
    },
  );
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
