/**
 * Single client (phase 3 CRM). Renders CONTENT only inside the tenant shell.
 * The client is looked up with prisma.client.findFirst, which the tenant-scope
 * extension AND-s with the active tenantId, so a client from another tenant (or
 * a bad id) resolves to null and we call notFound(). Contacts and opportunities
 * are read through the crm domain functions inside the same tenant scope.
 *
 * Money: opportunity value ranges are integer cents in the domain and rendered
 * back with lib/money formatCents. Contacts and opportunities forms live in the
 * client component (app/app/clients/ClientForms.tsx) and post to server actions.
 */
import Link from "next/link";
import { notFound } from "next/navigation";
import { getPageTenant } from "@/lib/app-auth";
import { prisma } from "@/lib/prisma";
import { runWithTenant } from "@/lib/tenant-context";
import { listContacts, listOpportunities } from "@/lib/crm";
import { formatCents } from "@/lib/money";
import { STAGE_LABELS } from "@/lib/people/opportunity-stage";
import type { OpportunityStage } from "@prisma/client";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { AddContactForm, AddOpportunityForm } from "../ClientForms";

export const dynamic = "force-dynamic";
export const metadata = { title: "Client · Production Engine" };

const wrap: React.CSSProperties = {
  minHeight: "100vh",
  padding: "80px 24px",
  maxWidth: 720,
  margin: "0 auto",
  fontFamily: "var(--font-inter)",
};

const heading: React.CSSProperties = {
  fontFamily: "var(--font-heading)",
  textTransform: "uppercase",
  letterSpacing: "0.04em",
};

const sectionHeading: React.CSSProperties = {
  ...heading,
  fontSize: 14,
  margin: 0,
  color: "var(--color-muted)",
  letterSpacing: "0.06em",
};

/** Dollar range label for an opportunity (integer cents in, no em dashes). */
function valueLabel(low: number | null, high: number | null): string {
  if (low != null && high != null) return `${formatCents(low)} to ${formatCents(high)}`;
  if (low != null) return `From ${formatCents(low)}`;
  if (high != null) return `Up to ${formatCents(high)}`;
  return "Value not set";
}

function titleCaseStage(stage: string): string {
  return STAGE_LABELS[stage as OpportunityStage] ?? stage;
}

export default async function ClientDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const page = await getPageTenant();

  // Middleware normally redirects, but stay defensive.
  if (!page) {
    return (
      <main style={wrap}>
        <Link href="/sign-in">Sign in</Link>
      </main>
    );
  }

  const data = await runWithTenant(
    { ...page.ctx },
    async () => {
      // findFirst is tenant-scoped by the Prisma extension: a foreign or unknown
      // id resolves to null here, which becomes a 404 below.
      const client = await prisma.client.findFirst({ where: { id } });
      if (!client) return null;
      const contacts = await listContacts({ clientId: id });
      const opportunities = (await listOpportunities()).filter((o) => o.clientId === id);
      return { client, contacts, opportunities };
    }
  );

  if (!data) notFound();
  const { client, contacts, opportunities } = data;

  return (
    <AdminPaperPage width="standard">
    <div className="app-content">
      <Link
        href="/app/clients"
        style={{ fontSize: 13, color: "var(--color-steel)", fontWeight: 600 }}
      >
        Back to clients
      </Link>

      <h1 style={{ ...heading, fontSize: 24, margin: "12px 0 0", display: "flex", alignItems: "baseline", gap: 12 }}>
        {client.name}
        {client.isDefault ? (
          <span
            style={{
              fontSize: 11,
              fontWeight: 600,
              color: "var(--color-chrome)",
              letterSpacing: "0.06em",
            }}
          >
            Reserved
          </span>
        ) : null}
      </h1>

      <section style={{ marginTop: 40 }}>
        <h2 style={sectionHeading}>Contacts</h2>
        {contacts.length === 0 ? (
          <p style={{ marginTop: 12, color: "var(--color-muted)" }}>
            No contacts yet. Add the first person you work with here.
          </p>
        ) : (
          <ul style={{ listStyle: "none", padding: 0, margin: "12px 0 0" }}>
            {contacts.map((contact) => (
              <li
                key={contact.id}
                style={{ borderTop: "1px solid var(--color-card-border)", padding: "12px 0" }}
              >
                <div style={{ fontWeight: 600 }}>{contact.name}</div>
                <div style={{ fontSize: 13, color: "var(--color-muted)", marginTop: 2 }}>
                  {[contact.role, contact.email, contact.phone].filter(Boolean).join(" · ") ||
                    "No details yet"}
                </div>
              </li>
            ))}
          </ul>
        )}
        <AddContactForm clientId={client.id} />
      </section>

      <section style={{ marginTop: 48 }}>
        <h2 style={sectionHeading}>Opportunities</h2>
        {opportunities.length === 0 ? (
          <p style={{ marginTop: 12, color: "var(--color-muted)" }}>
            No opportunities yet. Track a potential job below.
          </p>
        ) : (
          <ul style={{ listStyle: "none", padding: 0, margin: "12px 0 0" }}>
            {opportunities.map((opp) => (
              <li
                key={opp.id}
                style={{
                  borderTop: "1px solid var(--color-card-border)",
                  padding: "12px 0",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "baseline",
                  gap: 12,
                }}
              >
                <span>
                  <span style={{ fontWeight: 600 }}>{opp.title}</span>
                  <span style={{ color: "var(--color-chrome)", fontSize: 12, marginLeft: 8 }}>
                    {titleCaseStage(opp.stage)}
                  </span>
                </span>
                <span style={{ fontVariantNumeric: "tabular-nums", color: "var(--color-muted)", fontSize: 13 }}>
                  {valueLabel(opp.valueLowCents, opp.valueHighCents)}
                </span>
              </li>
            ))}
          </ul>
        )}
        <AddOpportunityForm clientId={client.id} />
      </section>
    </div>
    </AdminPaperPage>
  );
}
