import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { resolveMembershipInviteToken } from "@/lib/public-tokens";
import {
  MEMBERSHIP_ROLE_LABELS,
  type MembershipRoleKey,
} from "@/lib/section-permissions";
import { brandPageMetadata, getWorkspaceBrand } from "@/lib/tenant-branding";
import { withTenant } from "@/lib/tenant-context";
import { BrandMark } from "@/components/shared/BrandMark";
import { AuthPage } from "@/components/marketing/SiteChrome";
import { JoinWorkspaceForm } from "./JoinWorkspaceForm";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const invite = await resolveMembershipInviteToken(token);
  if (!invite) return { title: "Join workspace" };
  const brand = await withTenant({ tenantId: invite.tenantId }, () =>
    getWorkspaceBrand(),
  );
  return brandPageMetadata(brand, "Join workspace");
}

export default async function JoinWorkspacePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const invite = await resolveMembershipInviteToken(token);
  if (!invite) notFound();
  const existing = await prisma.authUser.findUnique({
    where: { email: invite.email },
    select: { id: true },
  });

  /* The workspace this invitation is INTO. The resolver already returns its
     tenantId and the page did not read it, so the heading said "Join
     workspace" and the line beneath it named only the invitee's own email.
     Nothing else supplies the answer: no invitation email is sent, the
     producer pastes this link into a message themselves, so a coordinator who
     works with several production companies opened a bare link and was asked
     to create a password for a workspace nobody had named.

     The workspace's own company name, read the way every other public page
     reads it, so the crew member sees the name they already know the producer
     by rather than an internal slug. */
  const brand = await withTenant({ tenantId: invite.tenantId }, () =>
    getWorkspaceBrand(),
  );

  return (
    // The workspace's own logo, when it has one, sets the invitation on its
    // letterhead; without a logo the title already names the workspace.
    <AuthPage
      mark={
        brand.logoUrl ? (
          <BrandMark
            companyName={brand.companyName}
            logoUrl={brand.logoUrl}
            size={28}
          />
        ) : undefined
      }
      title={`Join ${brand.companyName}`}
      lead={
        <>
          {/* Was `invite.role.toLowerCase()`, which printed the persisted
              enum: a field producer read "as field_producer". One map,
              shared with the users screen that shows the same roles to the
              producer. */}
          Invitation for {invite.email} as{" "}
          {MEMBERSHIP_ROLE_LABELS[invite.role as MembershipRoleKey] ??
            invite.role}
          .
        </>
      }
    >
      <JoinWorkspaceForm token={token} existingAccount={Boolean(existing)} />
    </AuthPage>
  );
}
