import { ImageResponse } from "next/og";
import { formatPlanPrice, THE_PLAN } from "@/lib/billing/catalog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 300;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Production Engine pricing";

export default async function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          width: "1200px",
          height: "630px",
          backgroundColor: "#ebe6dc",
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
            color: "#5c5446",
          }}
        >
          PRODUCTION ENGINE · PRICING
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
              fontSize: 60,
              fontWeight: 800,
              color: "#0a0a0a",
              lineClamp: 2,
            }}
          >
            Run every job from one workspace.
          </div>
          <div
            style={{
              display: "flex",
              fontSize: 28,
              color: "#5c5446",
            }}
          >
            {`One plan: ${formatPlanPrice(THE_PLAN.monthlyCents)} a month or ${formatPlanPrice(THE_PLAN.yearlyCents)} a year, for the whole team.`}
          </div>
        </div>
        <div style={{ display: "flex" }} />
      </div>
    ),
    { ...size },
  );
}
