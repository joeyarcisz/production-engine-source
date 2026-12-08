import type { Metadata } from "next";
import {
  CallSheetAffiliateAdminError,
  CALLSHEET_PARTNER_EXPLAINER_URL,
  createCallSheetAffiliateAdminClient,
  type CallSheetAffiliateProgram,
} from "@/lib/callsheet-affiliate-admin";
import { requirePlatformOwner } from "@/lib/platform/guard";
import AffiliateControlClient from "./AffiliateControlClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "CallSheet Affiliates · Production Engine",
  robots: { index: false, follow: false },
};

export default async function CallSheetAffiliatesPage() {
  await requirePlatformOwner();

  let program: CallSheetAffiliateProgram | null = null;
  let loadError: string | null = null;
  try {
    program = await createCallSheetAffiliateAdminClient().getProgram();
  } catch (error) {
    loadError = error instanceof CallSheetAffiliateAdminError
      && error.code === "CONFIGURATION_INCOMPLETE"
      ? "CallSheet affiliate administration is not fully configured."
      : "CallSheet affiliate status could not be loaded.";
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
      <header>
        <p style={{ margin: "0 0 5px", color: "#746b5f", fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" }}>
          Owner control · CallSheet
        </p>
        <h1 style={{ margin: 0, fontFamily: "var(--font-rajdhani)", fontSize: 27, letterSpacing: "0.015em" }}>
          Creator affiliates
        </h1>
        <p style={{ maxWidth: 760, margin: "8px 0 0", color: "#5d5348", fontSize: 14, lineHeight: 1.55 }}>
          Invite creators, verify paid annual conversions from Apple, and approve exact Stripe transfers from one owner-only control.
        </p>
        <p style={{ margin: "10px 0 0", fontSize: 13 }}>
          <a
            href={CALLSHEET_PARTNER_EXPLAINER_URL}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: "#5d5348", textDecoration: "underline", textUnderlineOffset: 4 }}
          >
            Open the sendable creator explainer
          </a>
        </p>
      </header>

      <AffiliateControlClient initialProgram={program} loadError={loadError} />
    </div>
  );
}
