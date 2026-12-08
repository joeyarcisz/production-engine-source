/**
 * The no-account client link into a review room. Thin on purpose: this server
 * component sets metadata, resolves the workspace's brand for the token's
 * tenant (a dead or expired token still gets the neutral fallback, since
 * ClientReview reports that itself), and passes both through. Everything a
 * reviewer sees, unlock, error states, the room itself, lives in
 * ClientReview (client component), matching the /avail/[token] split.
 */
import type { Metadata } from "next";
import ClientReview from "./ClientReview";
import { resolveReviewLinkByToken } from "@/lib/public-tokens";
import { withTenant } from "@/lib/tenant-context";
import { getWorkspaceBrand, type WorkspaceBrand } from "@/lib/tenant-branding";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Review",
  robots: { index: false, follow: false },
};

async function resolveReviewBrand(token: string): Promise<WorkspaceBrand | null> {
  const link = await resolveReviewLinkByToken(token);
  if (!link) return null;
  return withTenant({ tenantId: link.tenantId }, () => getWorkspaceBrand());
}

export default async function ReviewPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const brand = await resolveReviewBrand(token);
  return <ClientReview token={token} brand={brand} />;
}
