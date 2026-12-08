import TimelineExplorer from "@/components/admin/TimelineExplorer";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { requirePlatformOwner } from "@/lib/platform/guard";

export const metadata = { title: "Build timeline · Production Engine" };

export default async function TimelinePage() {
  await requirePlatformOwner();
  return (
    <AdminPaperPage width="standard">
    <div>
      <div className="mb-8">
        <p className="mb-2 text-xs uppercase tracking-[0.3em] text-steel">
          Retrospective
        </p>
        <h1 className="text-3xl font-bold uppercase tracking-tight text-white">
          Build Timeline
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          What we shipped while building Production Engine. Filter by category;
          copy a retrospective prompt for any slice.
        </p>
      </div>
      <TimelineExplorer />
    </div>
    </AdminPaperPage>
  );
}
