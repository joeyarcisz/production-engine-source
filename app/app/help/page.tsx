import {
  AdminPaperHeader,
  AdminPaperPage,
} from "@/components/admin/AdminPaper";
import { AskWorkspace } from "@/components/onboarding/AskWorkspace";
import { GuidanceLibrary } from "@/components/onboarding/GuidanceLibrary";
import { guidanceTopicsFor } from "@/lib/product-guidance";
import { getSession } from "@/lib/app-auth";
import { isPlatformOwner } from "@/lib/platform/access";

export const metadata = { title: "Product guide · Production Engine" };

/**
 * The guide lists a topic per surface, and two of those surfaces
 * (/app/observability, /app/timeline) are gated by `requirePlatformOwner()`.
 * They were listed for everyone, so a workspace member could read the entry,
 * press its primary action and land on a 404, the only dead link the app
 * rendered to a signed-in owner. The list is cut here rather than in the
 * client component because this is the only layer that holds the session.
 */
export default async function ProductGuidePage() {
  const session = await getSession().catch(() => null);
  const topics = guidanceTopicsFor(isPlatformOwner(session?.uid));

  return (
    <AdminPaperPage width="standard">
      <AdminPaperHeader
        title="Product Guide"
        meta={`${topics.length} guides`}
        summary="The working sequence and key checks for each area of the workspace."
      />
      <AskWorkspace />
      <GuidanceLibrary available={topics} />
    </AdminPaperPage>
  );
}
