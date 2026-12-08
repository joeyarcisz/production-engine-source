import ProjectShell from "@/components/admin/production/project-shell/ProjectShell";
import { notFound } from "next/navigation";

export const metadata = {
  title: "Project shell preview · Production Engine",
  robots: { index: false, follow: false },
};

export default function ProjectShellPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();

  return (
    <ProjectShell
      projectId="preview"
      title='Northstar · "Built for Tomorrow"'
      clientName="Orbit Agency"
      projectType="National Broadcast"
      phaseLabel="Shoot · Day 2 / 3"
      currentKey="production-book"
      isHome
    >
      <div className="mx-auto max-w-[1180px] px-8 py-16 text-center font-[family-name:var(--font-heading)] text-[12px] uppercase tracking-[0.22em] text-muted">
        Project page content renders here.
      </div>
    </ProjectShell>
  );
}
