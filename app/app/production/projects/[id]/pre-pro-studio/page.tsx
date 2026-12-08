import { notFound } from "next/navigation";
import { isProjectFeatureParked } from "@/lib/parked-project-features";
import PreProEmbed from "./PreProEmbed";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
export const metadata = {
  title: "Pre-Pro studio · Production Engine",
  robots: { index: false, follow: false },
};
async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const studioOrigin = process.env.PRE_PRO_STUDIO_ORIGIN?.replace(/\/$/, "");
  return (
    <AdminPaperPage width="wide">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl uppercase tracking-[0.2em] text-white">
            Pre-Pro
          </h1>
          <p className="mt-1 text-xs text-muted">
            Cinematography shoot plans and to-scale machinist lighting diagrams,
            grounded in your owned kit.
          </p>
        </div>
        {studioOrigin && (
          <a
            href={`${studioOrigin}/embed`}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 border border-card-border bg-[#060606] px-3 py-2 text-[11px] uppercase tracking-[0.2em] text-steel hover:border-chrome hover:text-white"
          >
            Open full studio
          </a>
        )}
      </div>
      {studioOrigin ? (
        <PreProEmbed projectId={id} studioOrigin={studioOrigin} />
      ) : (
        <div className="rounded-md border border-card-border bg-card p-8">
          <h2 className="text-sm uppercase tracking-widest text-steel">
            Studio connection required
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-muted">
            Pre-Pro Studio is not set up for this workspace yet.
          </p>
        </div>
      )}
    </AdminPaperPage>
  );
}
export default async function Scoped(...args: Parameters<typeof Page>) {
  if (isProjectFeatureParked("pre-pro-studio")) notFound();
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => Page(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
