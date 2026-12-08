/**
 * Every customer space in one table, with activity + health at a glance.
 * Rows drill into a single tenant.
 */
import Link from "next/link";
import { listTenantsWithActivity } from "@/lib/platform/metrics";
import { requirePlatformOwner } from "@/lib/platform/guard";
import { StatusBadge, fmtDateTime, th, td } from "../ui";

export const dynamic = "force-dynamic";

export default async function PlatformTenantsPage() {
  // Page-level owner gate: the layout also guards, but App Router can render
  // layout and page in parallel, so gate the cross-tenant reads here too.
  await requirePlatformOwner();
  const rows = await listTenantsWithActivity();

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <h1 style={{ margin: 0, fontFamily: "var(--font-rajdhani)", fontSize: 26, letterSpacing: "0.02em" }}>
        Companies <span style={{ color: "#bfb29a", fontWeight: 400 }}>({rows.length})</span>
      </h1>

      <div style={{ border: "1px solid #d8cdbb", borderRadius: 10, background: "#fffaf2", overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 720 }}>
          <thead>
            <tr>
              <th style={th}>Company</th>
              <th style={th}>Status</th>
              <th style={th}>Plan</th>
              <th style={{ ...th, textAlign: "right" }}>Users</th>
              <th style={{ ...th, textAlign: "right" }}>Estimates</th>
              <th style={{ ...th, textAlign: "right" }}>Projects</th>
              <th style={th}>Last activity</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td style={{ ...td, color: "#746b5f" }} colSpan={7}>
                  No companies yet. They appear here the moment someone signs up and creates one.
                </td>
              </tr>
            ) : (
              rows.map((t) => (
                <tr key={t.id}>
                  <td style={td}>
                    <Link href={`/platform/tenants/${t.id}`} style={{ color: "#2f2922", fontWeight: 600, textDecoration: "none" }}>
                      {t.name}
                    </Link>
                    <div style={{ color: "#746b5f", fontSize: 12 }}>{t.slug}</div>
                  </td>
                  <td style={td}><StatusBadge status={t.status} /></td>
                  <td style={td}>{t.planTier}</td>
                  <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{t.userCount}</td>
                  <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{t.estimateCount}</td>
                  <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{t.projectCount}</td>
                  <td style={{ ...td, color: "#746b5f", fontSize: 13 }}>{fmtDateTime(t.lastActivityAt)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
