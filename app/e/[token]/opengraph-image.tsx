import { ImageResponse } from "next/og";
import { formatEstimateDollars } from "@/lib/estimate-money";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Production Engine estimate share card";

export default async function Image({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  let share: {
    title: string;
    grandTotalCents: number;
    lineItemCount: number;
  } | null = null;

  try {
    if (/^[A-Za-z0-9_-]{20,64}$/.test(token)) {
      share = await prisma.estimatorShare.findUnique({
        where: { token },
        select: {
          title: true,
          grandTotalCents: true,
          lineItemCount: true,
        },
      });
    }
  } catch {
    share = null;
  }

  const title = share?.title ?? "Production Engine Estimator";
  const grandTotalText = share
    ? formatEstimateDollars(share.grandTotalCents / 100)
    : "$0";
  const lineItemsText = share
    ? `${share.lineItemCount} line items · 3-tier scope`
    : "AI-scoped production budgets";

  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          width: "1200px",
          height: "630px",
          backgroundColor: "#0a0a0a",
          padding: "64px",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            fontSize: 22,
            letterSpacing: 4,
            textTransform: "uppercase",
            color: "#999",
          }}
        >
          SCOPED BY PRODUCTION ENGINE
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "24px",
          }}
        >
          <div
            style={{
              display: "flex",
              fontSize: 56,
              fontWeight: 700,
              color: "#ffffff",
              lineClamp: 2,
            }}
          >
            {title}
          </div>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "8px",
            }}
          >
            <div
              style={{
                display: "flex",
                fontSize: 64,
                fontWeight: 800,
                color: "#ffffff",
              }}
            >
              {grandTotalText}
            </div>
            <div
              style={{
                display: "flex",
                fontSize: 24,
                color: "#e0e0e0",
              }}
            >
              {lineItemsText}
            </div>
          </div>
        </div>
        <div style={{ display: "flex", fontSize: 20, color: "#999" }}>
          production-engine.com/estimator
        </div>
      </div>
    ),
    { ...size },
  );
}
