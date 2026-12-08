import { prisma } from "@/lib/prisma";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { isWritable } from "@/lib/billing/enforcement";
import { WorkspaceSettingsForm } from "@/components/system/WorkspaceSettingsForm";
import { requireSystemPageAdmin } from "@/lib/system-page";
import {
  toWorkspaceSettingsDTO,
  workspaceLastChangeFromActivity,
} from "@/lib/workspace-settings";
import {
  AdminPaperHeader,
  AdminPaperPage,
} from "@/components/admin/AdminPaper";
import GuidedExampleRemoval from "@/components/system/GuidedExampleRemoval";
import { previewExampleRemoval } from "@/lib/example-project-removal";

export const metadata = { title: "Company profile · Production Engine" };

const WORKSPACE_SELECT = {
  companyName: true,
  legalName: true,
  logoUrl: true,
  primaryColor: true,
  homeMarket: true,
  ianaTimezone: true,
  currency: true,
  documentNumberPrefix: true,
  replyToEmail: true,
  bccEmail: true,
  mailingAddress: true,
  showPoweredByOnPublicPages: true,
  updatedAt: true,
} as const;

async function Body({
  tenantId,
  writable,
}: {
  tenantId: string;
  writable: boolean;
}) {
  const [config, lastActivity, examplePreview] = await Promise.all([
    prisma.tenantConfig.findFirst({ select: WORKSPACE_SELECT }),
    prisma.activity.findFirst({
      where: { action: "workspace.settings.updated" },
      orderBy: { createdAt: "desc" },
      select: { metadata: true, createdAt: true },
    }),
    // Read live rather than described in copy: the seeder grows, and a number
    // written into a sentence would start lying the first time it does.
    previewExampleRemoval(tenantId),
  ]);

  return (
    <AdminPaperPage width="standard" className="workspace-settings-rail">
      <AdminPaperHeader
        title="Company Profile"
        summary="Control the identity and defaults Production Engine uses in the app, estimating, billing, and supported client documents."
      />
      {config ? (
        <WorkspaceSettingsForm
          config={toWorkspaceSettingsDTO(config, {
            writable,
            readOnlyReason: writable
              ? null
              : "This workspace is read-only because its billing status does not allow changes.",
            lastChange: workspaceLastChangeFromActivity(lastActivity),
          })}
          writable={writable}
          lastChange={workspaceLastChangeFromActivity(lastActivity)}
        />
      ) : (
        <div className="workspace-unavailable" role="alert">
          <strong>Company settings could not load.</strong>
          <p>
            No settings were changed. Contact support to restore this
            workspace&apos;s configuration before editing its identity or defaults.
          </p>
        </div>
      )}
      <GuidedExampleRemoval preview={examplePreview} writable={writable} />
    </AdminPaperPage>
  );
}

export default async function Page() {
  const page = await requireSystemPageAdmin();
  return runPageInTenantScope(() =>
    Body({
      tenantId: page.ctx.tenantId,
      writable: isWritable(page.ctx.status),
    }),
  );
}
