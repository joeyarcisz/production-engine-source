/**
 * Clients index (phase 3 CRM). Renders CONTENT only: it mounts inside the
 * tenant shell (app/app/layout.tsx), so no header, sidebar, or logout here,
 * matching app/app/page.tsx. Reads run inside runWithTenant so listClients is
 * tenant-scoped; the full-page fallback below only renders when the shell is
 * NOT drawn (no valid session).
 *
 * No-Dashboard-Theater: the empty state is a single calm line, never a
 * zero-value dashboard. Every route in lives behind the one "Add clients"
 * button (ClientsAddPanel).
 */
import Link from "next/link";
import { getPageTenant } from "@/lib/app-auth";
import { runWithTenant } from "@/lib/tenant-context";
import { listClients } from "@/lib/crm";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import ClientsAddPanel from "./ClientsAddPanel";
import { holdsWorkspaceAdmin } from "@/lib/section-permissions";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";

export const dynamic = "force-dynamic";
export const metadata = { title: "Clients · Production Engine" };

const wrap: React.CSSProperties = {
  minHeight: "100vh",
  padding: "80px 24px",
  maxWidth: 720,
  margin: "0 auto",
  fontFamily: "var(--font-inter)",
};

export default async function ClientsPage() {
  const page = await getPageTenant();

  // Middleware normally redirects, but stay defensive.
  if (!page) {
    return (
      <main style={wrap}>
        <Link href="/sign-in">Sign in</Link>
      </main>
    );
  }

  const clients = await runWithTenant(
    { ...page.ctx },
    () => listClients()
  );

  return (
    <AdminPaperPage width="standard">
    <div className="app-content">
      <ClientsAddPanel canImport={holdsWorkspaceAdmin(page.ctx.role)} />

      {clients.length === 0 ? (
        <p style={{ marginTop: 16, color: "var(--color-muted)" }}>
          No clients yet. Use Add clients above to import your list or type one in:
          contacts, opportunities, and estimates all hang off a client.
        </p>
      ) : (
        <ul style={{ listStyle: "none", padding: 0, margin: "24px 0 0" }}>
          {clients.map((client) => (
            <li
              key={client.id}
              style={{
                borderTop: "1px solid var(--color-card-border)",
                padding: "12px 0",
              }}
            >
              <Link
                href={`/app/clients/${client.id}`}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "baseline",
                  gap: 12,
                  color: "var(--color-steel)",
                  fontWeight: 600,
                }}
              >
                <span>{client.name}</span>
                <ExampleRecordTag recordId={client.id} />
                {client.isDefault ? (
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 600,
                      color: "var(--color-chrome)",
                      textTransform: "uppercase",
                      letterSpacing: "0.06em",
                    }}
                  >
                    Reserved
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
    </AdminPaperPage>
  );
}
