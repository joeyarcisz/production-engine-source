export const runtime = "nodejs";

import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { formatEstimateDollars } from "@/lib/estimate-money";
import { prisma } from "@/lib/prisma";
import { RATE_LIMITS, rateLimitGuard, rateLimitGuardForKey } from "@/lib/rate-limit";
import {
  emailDeliveryFailureStatus,
  isEmailAccepted,
  sendEmail,
} from "@/lib/resend-client";
import { trackServerEvent } from "@/lib/server-analytics";

const requestSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
    token: z.string().min(1).max(200),
  })
  .strict();

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{20,64}$/;
const PLATFORM_MAIL_FROM =
  process.env.PE_MAIL_FROM ??
  "Production Engine <no-reply@production-engine.com>";

export async function POST(request: Request) {
  const guard = await rateLimitGuard(RATE_LIMITS.estimatorEmailShare);
  if (guard.blocked) return guard.response;

  const json = await request.json().catch(() => null);
  const parsed = requestSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const { email, token } = parsed.data;
  if (!TOKEN_SHAPE.test(token)) {
    return NextResponse.json(
      { error: "Estimate not found" },
      { status: 404 },
    );
  }

  const share = await prisma.estimatorShare.findUnique({ where: { token } });
  if (!share || (share.expiresAt && share.expiresAt < new Date())) {
    return NextResponse.json(
      { error: "Estimate not found" },
      { status: 404 },
    );
  }

  const recipientKey = `estimator_email:${createHash("sha256").update(email.toLowerCase().trim()).digest("hex")}`;
  const recipientGuard = await rateLimitGuardForKey(recipientKey, RATE_LIMITS.estimatorEmailRecipient);
  if (recipientGuard.blocked) return recipientGuard.response;

  await prisma.marketingLead.create({
    data: {
      email,
      source: "estimator_email",
      briefSummary: share.title,
      estimatorShareId: share.id,
    },
  });

  const payload = share.payload as {
    lineItems: Array<{ lineTotal: number }>;
  };
  const dollarTotal = payload.lineItems.reduce(
    (sum, li) => sum + (li.lineTotal || 0),
    0,
  );
  const shareUrl = `https://production-engine.com/e/${share.token}`;
  const sent = await sendEmail(
    {
      from: PLATFORM_MAIL_FROM,
      to: email,
      subject: "Your Production Engine estimate",
      html: `<p>Your estimate is ready.</p>
<p>Grand total: ${formatEstimateDollars(dollarTotal)} across ${share.lineItemCount} line items.</p>
<p><a href="${shareUrl}">${shareUrl}</a></p>
<p>Run the whole job on the same system: <a href="https://production-engine.com/request-access?from=estimate">https://production-engine.com/request-access?from=estimate</a></p>`,
    },
    { route: "POST /api/estimator/email" },
  );

  if (!isEmailAccepted(sent)) {
    return NextResponse.json(
      {
        error: sent.error ?? "Email provider did not accept the message",
        estimateUrl: shareUrl,
      },
      { status: emailDeliveryFailureStatus(sent) },
    );
  }

  trackServerEvent("estimate_emailed", { distinctId: token });

  return NextResponse.json({ ok: true, emailId: sent.id });
}
