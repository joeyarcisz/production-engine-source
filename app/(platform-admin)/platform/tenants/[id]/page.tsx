/**
 * One customer space, up close: status, plan, its people, and recent work.
 */
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTenantDetail } from "@/lib/platform/metrics";
import { requirePlatformOwner } from "@/lib/platform/guard";
import { Card, Stat, StatusBadge, fmtDateTime, th, td } from "../../ui";

export const dynamic = "force-dynamic";

export default async function TenantDetailPage({ params }: { params: Promise<{ id: string }> }) {
  // Page-level owner gate (layout+page render in parallel; guard the reads here).
  await requirePlatformOwner();
  const { id } = await params;
  const detail = await getTenantDetail(id);
  if (!detail) notFound();

  const { tenant, members, recentEstimates, counts } = detail;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
      <div>
        <Link href="/platform/tenants" style={{ fontSize: 13, color: "#746b5f", textDecoration: "none" }}>
          ← All companies
        </Link>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 8 }}>
          <h1 style={{ margin: 0, fontFamily: "var(--font-rajdhani)", fontSize: 26, letterSpacing: "0.02em" }}>
            {tenant.name}
          </h1>
          <StatusBadge status={tenant.status} />
        </div>
        <div style={{ color: "#746b5f", fontSize: 13, marginTop: 4 }}>
          {tenant.slug} · {tenant.planTier} · joined {fmtDateTime(tenant.createdAt)}
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 }}>
        <Stat label="Users" value={counts.users} />
        <Stat label="Estimates" value={counts.estimates} />
        <Stat label="Projects" value={counts.projects} />
      </div>

      <Card title={`People (${members.length})`}>
        {members.length === 0 ? (
          <p style={{ margin: 0, color: "#746b5f", fontSize: 14 }}>
            No members synced yet. A row appears once someone is provisioned
            into this workspace and signs in. Members are not added from this
            console.
          </p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={th}>Email</th>
                <th style={th}>Role</th>
                <th style={th}>Added</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.clerkUserId}>
                  <td style={td}>{m.email || m.clerkUserId}</td>
                  <td style={td}>{m.role}</td>
                  <td style={{ ...td, color: "#746b5f", fontSize: 13 }}>{fmtDateTime(m.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card title="Recent estimates">
        {recentEstimates.length === 0 ? (
          <p style={{ margin: 0, color: "#746b5f", fontSize: 14 }}>
            No estimates yet. Estimates are written by this company inside their
            own workspace and read back here. An empty list is the clearest
            signal that onboarding has not started.
          </p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={th}>Title</th>
                <th style={th}>Status</th>
                <th style={th}>Updated</th>
              </tr>
            </thead>
            <tbody>
              {recentEstimates.map((e) => (
                <tr key={e.id}>
                  <td style={td}>{e.title}</td>
                  <td style={td}><StatusBadge status={e.status} /></td>
                  <td style={{ ...td, color: "#746b5f", fontSize: 13 }}>{fmtDateTime(e.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
