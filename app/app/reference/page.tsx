/**
 * Reference-data index (phase 4). Renders CONTENT only: it mounts inside the
 * tenant shell (app/app/layout.tsx), so no header, sidebar, or logout here,
 * matching app/app/page.tsx and app/app/clients/page.tsx. The three lists run
 * inside runWithTenant so the hybrid resolvers are tenant-scoped; each row is
 * either the shared baseline (origin BASELINE_SEED, badge "Shared") or the
 * tenant's own override/addition (origin TENANT, badge "Yours").
 *
 * Only vendors are writable in this pass (Add vendor below). Locations and
 * network are read-only until a later phase.
 *
 * No-Dashboard-Theater: an empty section is a single calm line, never a zero
 * tile. Money renders through formatCents (integer cents in, display out).
 */
import Link from "next/link";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { getPageTenant } from "@/lib/app-auth";
import { runWithTenant } from "@/lib/tenant-context";
import {
  listVendors,
  listLocations,
  listNetworkResources,
} from "@/lib/reference-data";
import { formatCents } from "@/lib/money";
import { AddVendorForm } from "./ReferenceForms";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";
import { EmptyState } from "@/components/app/EmptyState";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reference · Production Engine" };

const heading: React.CSSProperties = {
  fontFamily: "var(--font-heading)",
  textTransform: "uppercase",
  letterSpacing: "0.04em",
};

const sectionHeading: React.CSSProperties = {
  ...heading,
  fontSize: 18,
  margin: 0,
  letterSpacing: "0.06em",
};

const listStyle: React.CSSProperties = { listStyle: "none", padding: 0, margin: "16px 0 0" };
const rowStyle: React.CSSProperties = { padding: "12px 0", borderTop: "1px solid var(--color-card-border)" };
const metaStyle: React.CSSProperties = { margin: "4px 0 0", fontSize: 13, color: "var(--color-muted)" };
const emptyStyle: React.CSSProperties = { marginTop: 16, color: "var(--color-muted)" };

/** Shared baseline vs the tenant's own row, as a small muted badge. */
function OriginBadge({ origin }: { origin: string }) {
  const shared = origin === "BASELINE_SEED";
  return (
    <span
      style={{
        fontSize: 11,
        fontWeight: 600,
        textTransform: "uppercase",
        letterSpacing: "0.06em",
        color: shared ? "var(--color-muted)" : "var(--color-chrome)",
      }}
    >
      {shared ? "Shared" : "Yours"}
    </span>
  );
}

/** One reference row: name + optional money + origin badge, muted meta below. */
function RefRow({
  recordId,
  name,
  meta,
  money,
  origin,
}: {
  recordId: string;
  name: string;
  meta?: string | null;
  money?: string | null;
  origin: string;
}) {
  return (
    <li style={rowStyle}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
        <span style={{ fontWeight: 600 }}>
          {name}
          <ExampleRecordTag recordId={recordId} />
        </span>
        <span style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
          {money ? (
            <span style={{ fontVariantNumeric: "tabular-nums", fontSize: 13 }}>{money}</span>
          ) : null}
          <OriginBadge origin={origin} />
        </span>
      </div>
      {meta ? <p style={metaStyle}>{meta}</p> : null}
    </li>
  );
}

/** Joins present parts with a middot, or null when nothing is present. */
function meta(parts: Array<string | null | undefined>): string | null {
  const kept = parts.filter((p): p is string => Boolean(p));
  return kept.length ? kept.join("  ·  ") : null;
}

function money(cents: number | null | undefined): string | null {
  return cents != null ? formatCents(cents) : null;
}

export default async function ReferencePage() {
  const page = await getPageTenant();

  // Middleware normally redirects, but stay defensive.
  if (!page) {
    return (
      <AdminPaperPage width="narrow">
        <Link href="/sign-in">Sign in</Link>
      </AdminPaperPage>
    );
  }

  const { vendors, locations, network } = await runWithTenant(
    { ...page.ctx },
    async () => ({
      vendors: await listVendors(),
      locations: await listLocations(),
      network: await listNetworkResources(),
    })
  );

  return (
    <AdminPaperPage width="narrow">
      <h1 style={{ ...heading, fontSize: 24, margin: 0 }}>Reference</h1>
      <p style={{ ...emptyStyle, marginTop: 8 }}>
        Vendors, locations, and network. Rows marked Shared come from the platform baseline;
        rows marked Yours are your own.
      </p>

      <section style={{ marginTop: 40 }}>
        <h2 style={sectionHeading}>Vendors</h2>
        {vendors.length === 0 ? (
          <p style={emptyStyle}>No vendors yet. Add one below.</p>
        ) : (
          <ul style={listStyle}>
            {vendors.map((v) => (
              <RefRow
                key={v.id}
                recordId={v.id}
                name={v.name}
                meta={meta([v.category, v.contactName, v.email, v.phone])}
                origin={v.origin}
              />
            ))}
          </ul>
        )}
        <AddVendorForm />
      </section>

      <section style={{ marginTop: 40 }}>
        <h2 style={sectionHeading}>Locations</h2>
        {locations.length === 0 ? (
          <div style={{ marginTop: 12 }}>
            <EmptyState
              title="No locations yet."
              detail="A location is any address a production books, holds, or call sheets against. This section is read-only. Add one on the Locations screen or on a project's Locations tab and it appears here badged Yours."
              action={{ label: "Locations", href: "/app/locations" }}
            />
          </div>
        ) : (
          <ul style={listStyle}>
            {locations.map((l) => (
              <RefRow
                key={l.id}
                recordId={l.id}
                name={l.name}
                meta={meta([l.city, l.region, l.address])}
                money={money(l.dayRateCents)}
                origin={l.origin}
              />
            ))}
          </ul>
        )}
      </section>

      <section style={{ marginTop: 40 }}>
        <h2 style={sectionHeading}>Network</h2>
        {network.length === 0 ? (
          <div style={{ marginTop: 12 }}>
            <EmptyState
              title="No network resources yet."
              detail="Network resources are the people and companies outside your own crew list: partner producers, fixers, studios, post houses. This section is read-only. Add one on the Network screen and it appears here badged Yours."
              action={{ label: "Network", href: "/app/network" }}
            />
          </div>
        ) : (
          <ul style={listStyle}>
            {network.map((n) => (
              <RefRow
                key={n.id}
                recordId={n.id}
                name={n.name}
                /*
                  NetworkResource carries two overlapping sets of columns. The
                  baseline seed writes role/dayRateCents; the Network screen
                  writes category, metroArea, contactEmail and contactPhone.
                  This row read only the first set, so every resource a
                  workspace added through the screen this section points them
                  at rendered with a completely blank line under its name,
                  beside shared rows showing a role, a market and a phone
                  number. Falling back covers both origins without asking
                  anyone to fill in the same fact twice.
                */
                meta={meta([
                  n.role ?? n.category,
                  n.market ?? n.metroArea,
                  n.email ?? n.contactEmail,
                  n.phone ?? n.contactPhone,
                ])}
                money={money(n.dayRateCents)}
                origin={n.origin}
              />
            ))}
          </ul>
        )}
      </section>
    </AdminPaperPage>
  );
}
