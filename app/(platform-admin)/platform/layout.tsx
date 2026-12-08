/**
 * Platform command center shell (owner-only). The guard runs here in the
 * layout, so EVERY /platform/* page is gated: non-owners get a 404, and the
 * console is invisible until PLATFORM_OWNER_USER_IDS names someone.
 */
import Link from "next/link";
import { requirePlatformOwner } from "@/lib/platform/guard";
import { page } from "./ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Command Center · Production Engine" };

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  await requirePlatformOwner();

  return <PlatformShell>{children}</PlatformShell>;
}

export function PlatformShell({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ ...page, minHeight: "100vh", background: "#f1eee6" }}>
      <header
        style={{
          borderBottom: "1px solid #d8cdbb",
          background: "#fffaf2",
          padding: "0 clamp(16px, 4vw, 24px)",
        }}
      >
        <div
          style={{
            maxWidth: 1120,
            margin: "0 auto",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "8px 20px",
            minHeight: 56,
            padding: "8px 0",
          }}
        >
          <Link
            href="/platform"
            style={{
              fontFamily: "var(--font-rajdhani)",
              fontWeight: 700,
              fontSize: 16,
              letterSpacing: "0.06em",
              textTransform: "uppercase",
              color: "#2f2922",
              textDecoration: "none",
              whiteSpace: "nowrap",
            }}
          >
            ⬡ Command Center
          </Link>
          <nav style={{ display: "flex", flex: "1 1 290px", flexWrap: "wrap", gap: "7px 16px", fontSize: 14 }}>
            <Link href="/platform" style={{ color: "#5d5348", textDecoration: "none" }}>
              Overview
            </Link>
            <Link href="/platform/tenants" style={{ color: "#5d5348", textDecoration: "none" }}>
              Companies
            </Link>
            <Link href="/platform/founders" style={{ color: "#5d5348", textDecoration: "none" }}>
              Founders
            </Link>
            <Link href="/platform/callsheet-affiliates" style={{ color: "#5d5348", textDecoration: "none" }}>
              CallSheet Affiliates
            </Link>
          </nav>
          <span style={{ marginLeft: "auto", fontSize: 11, color: "#746b5f", letterSpacing: "0.08em", whiteSpace: "nowrap" }}>
            OWNER
          </span>
        </div>
      </header>
      <main style={{ maxWidth: 1120, margin: "0 auto", padding: "28px clamp(16px, 4vw, 24px) 64px" }}>{children}</main>
    </div>
  );
}
