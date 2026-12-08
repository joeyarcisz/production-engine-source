/**
 * Command center overview: the whole platform at a glance. Totals across all
 * tenants, who needs attention (billing / stalled onboarding), and a live
 * cross-tenant activity feed.
 */
import Link from "next/link";
import {
  getPlatformOverview,
  getHealthSignals,
  getRecentActivity,
} from "@/lib/platform/metrics";
import { requirePlatformOwner } from "@/lib/platform/guard";
import { Card, Stat, StatusBadge, fmtDateTime } from "./ui";

export const dynamic = "force-dynamic";

const ACTIVITY_ICON: Record<string, string> = {
  tenant_created: "🏢",
  estimate_created: "📝",
  estimate_approved: "✅",
};

export default async function PlatformOverviewPage() {
  // Depth: the layout also guards, but App Router can render layout and page
  // in parallel; gate the cross-tenant reads here too.
  await requirePlatformOwner();
  const [overview, health, activity] = await Promise.all([
    getPlatformOverview(),
    getHealthSignals(),
    getRecentActivity(15),
  ]);

  const attentionCount = health.billingIssues.length + health.emptyActive.length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <h1 style={{ margin: 0, fontFamily: "var(--font-rajdhani)", fontSize: 26, letterSpacing: "0.02em" }}>
        Overview
      </h1>

      {/* Totals */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 }}>
        <Stat label="Companies" value={overview.tenants.total} />
        <Stat label="Active" value={overview.tenants.active} />
        <Stat label="Past due" value={overview.tenants.pastDue} />
        <Stat label="Suspended" value={overview.tenants.suspended} />
        <Stat label="On Free" value={overview.tenants.free} />
        <Stat label="Users" value={overview.users} />
        <Stat label="Estimates" value={overview.estimates} />
        <Stat label="Projects" value={overview.projects} />
        <Stat label="Pending approvals" value={overview.pendingApprovals} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, alignItems: "start" }}>
        {/* Needs attention */}
        <Card title={`Needs attention (${attentionCount})`}>
          {attentionCount === 0 ? (
            <p style={{ margin: 0, color: "#3b654d", fontSize: 14 }}>All clear. Nothing needs you right now.</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {health.billingIssues.length > 0 && (
                <div>
                  <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: "0.06em", color: "#7e2f2f", marginBottom: 6 }}>
                    Billing
                  </div>
                  {health.billingIssues.map((t) => (
                    <div key={t.id} style={{ display: "flex", justifyContent: "space-between", padding: "5px 0", fontSize: 14 }}>
                      <Link href={`/platform/tenants/${t.id}`} style={{ color: "#2f2922", textDecoration: "none" }}>
                        {t.name}
                      </Link>
                      <StatusBadge status={t.status} />
                    </div>
                  ))}
                </div>
              )}
              {health.emptyActive.length > 0 && (
                <div>
                  <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: "0.06em", color: "#8a6228", marginBottom: 6 }}>
                    Onboarding not started (no estimates)
                  </div>
                  {health.emptyActive.map((t) => (
                    <div key={t.id} style={{ padding: "5px 0", fontSize: 14 }}>
                      <Link href={`/platform/tenants/${t.id}`} style={{ color: "#2f2922", textDecoration: "none" }}>
                        {t.name}
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </Card>

        {/* Activity feed */}
        <Card title="Recent activity" action={<Link href="/platform/tenants" style={{ fontSize: 13, color: "#5d5348" }}>All companies →</Link>}>
          {activity.length === 0 ? (
            <p style={{ margin: 0, color: "#746b5f", fontSize: 14 }}>
              No activity yet. This feed fills as tenants act: a company is
              created, an estimate is written, an estimate is approved. Nothing
              is logged here by hand, so an empty feed means the workspaces have
              been quiet, not that the feed is broken.
            </p>
          ) : (
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 }}>
              {activity.map((item, i) => (
                <li key={i} style={{ display: "flex", gap: 10, fontSize: 14, alignItems: "baseline" }}>
                  <span aria-hidden>{ACTIVITY_ICON[item.kind] ?? "•"}</span>
                  <span style={{ flex: 1 }}>
                    {item.label}
                    <span style={{ color: "#746b5f" }}> · {item.tenantName}</span>
                  </span>
                  <time style={{ color: "#bfb29a", fontSize: 12, whiteSpace: "nowrap" }}>{fmtDateTime(item.at)}</time>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <p style={{ margin: 0, fontSize: 12, color: "#746b5f" }}>
        Live presence (&ldquo;who&rsquo;s online now&rdquo;) and error telemetry arrive with the PostHog/Sentry pass;
        this view reflects platform data in real time on each load.
      </p>
    </div>
  );
}
