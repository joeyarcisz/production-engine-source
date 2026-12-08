export const runtime = "nodejs";

import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  estimateGrandTotal,
  recomputeEstimateLineTotals,
} from "@/lib/estimate-money";
import { prisma } from "@/lib/prisma";
import { RATE_LIMITS, rateLimitGuard } from "@/lib/rate-limit";
import { trackServerEvent } from "@/lib/server-analytics";

const lineItemSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    category: z.string().trim().min(1).max(60),
    department: z.string().trim().max(60).optional(),
    rateType: z.string().trim().min(1).max(40),
    unitRate: z.number().finite().min(0).max(10_000_000),
    quantity: z.number().finite().min(0).max(100_000).default(1),
    days: z.number().finite().min(0).max(3650).optional(),
    lineTotal: z.number().finite().min(0).max(50_000_000),
    notes: z.string().trim().max(2000).nullable().optional(),
    rateBasis: z.string().trim().max(300).nullable().optional(),
    baseRate: z.number().finite().min(0).max(10_000_000).optional(),
    isOwnerLabor: z.boolean().optional(),
  })
  .strict();

const pathSchema = z
  .object({
    summary: z.string().trim().max(500).default(""),
    shootDays: z.number().finite().min(0).max(3650),
    crewShape: z.string().trim().max(300).default(""),
    confidence: z.enum(["high", "medium", "low"]),
    notIncluded: z.array(z.string().trim().max(500)).max(40).default([]),
    whyTheseNumbers: z.string().trim().max(1500).default(""),
    lineItems: z.array(lineItemSchema).min(1).max(80),
  })
  .strict();

const shareRequestSchema = z
  .object({
    version: z.literal(2),
    title: z.string().trim().min(1).max(200),
    projectType: z.string().trim().max(200).optional(),
    market: z.string().trim().max(200).optional(),
    recommendedPath: z.enum(["minimum", "right", "premium"]),
    recommendationReason: z.string().trim().max(1000).default(""),
    priceMovers: z.array(z.string().trim().max(500)).max(20).default([]),
    paths: z
      .object({
        minimum: pathSchema,
        right: pathSchema,
        premium: pathSchema,
      })
      .strict(),
    assumptions: z.array(z.string().trim().max(500)).max(40).optional(),
    warnings: z.array(z.string().trim().max(500)).max(40).optional(),
    terms: z.array(z.string().trim().max(500)).max(20).optional(),
  })
  .strict();

const PATH_KEYS = ["minimum", "right", "premium"] as const;

export async function POST(request: Request) {
  const guard = await rateLimitGuard(RATE_LIMITS.estimatorShareCreate);
  if (guard.blocked) return guard.response;

  const json = await request.json().catch(() => null);
  const parsed = shareRequestSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  // Recompute every path's line totals server-side; the client's math is a
  // preview, never financial truth. Reject on meaningful divergence.
  const recomputedPaths = {} as Record<
    (typeof PATH_KEYS)[number],
    ReturnType<typeof recomputeEstimateLineTotals<z.infer<typeof lineItemSchema>>>
  >;
  for (const key of PATH_KEYS) {
    const submittedItems = parsed.data.paths[key].lineItems;
    const recomputedItems = recomputeEstimateLineTotals(submittedItems);
    const recomputedTotal = estimateGrandTotal(recomputedItems);
    const submittedTotal = submittedItems.reduce(
      (sum, li) => sum + (li.lineTotal || 0),
      0,
    );

    const diff = Math.abs(recomputedTotal - submittedTotal);
    const tolerance = Math.max(recomputedTotal, submittedTotal, 1) * 0.01;
    if (diff > tolerance) {
      return NextResponse.json({ error: "totals mismatch" }, { status: 422 });
    }

    const totalCents = Math.round(recomputedTotal * 100);
    if (totalCents < 0 || totalCents > 2_000_000_000) {
      return NextResponse.json(
        { error: "estimate total out of range" },
        { status: 422 },
      );
    }
    recomputedPaths[key] = recomputedItems;
  }

  // The Right path is the headline number on the share row; the payload
  // carries all three paths.
  const rightTotalCents = Math.round(
    estimateGrandTotal(recomputedPaths.right) * 100,
  );

  const payload = {
    version: 2 as const,
    title: parsed.data.title,
    projectType: parsed.data.projectType,
    market: parsed.data.market,
    recommendedPath: parsed.data.recommendedPath,
    recommendationReason: parsed.data.recommendationReason,
    priceMovers: parsed.data.priceMovers,
    paths: {
      minimum: { ...parsed.data.paths.minimum, lineItems: recomputedPaths.minimum },
      right: { ...parsed.data.paths.right, lineItems: recomputedPaths.right },
      premium: { ...parsed.data.paths.premium, lineItems: recomputedPaths.premium },
    },
    assumptions: parsed.data.assumptions ?? [],
    warnings: parsed.data.warnings ?? [],
    terms: parsed.data.terms ?? [],
  };

  const token = randomBytes(24).toString("base64url");
  const expiresAt = null;
  await prisma.estimatorShare.create({
    data: {
      token,
      title: parsed.data.title,
      payload,
      grandTotalCents: rightTotalCents,
      lineItemCount: recomputedPaths.right.length,
      expiresAt,
    },
  });

  trackServerEvent("estimate_shared", { distinctId: token });

  return NextResponse.json({
    ok: true,
    token,
    url: `https://production-engine.com/e/${token}`,
  });
}
