import ChangeOrderWizard from "@/components/admin/ChangeOrderWizard";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { prisma } from "@/lib/prisma";
import { notFound } from "next/navigation";
import { AdminPaperPage } from "@/components/admin/AdminPaper";

export const metadata = { title: "New change order · Production Engine" };

export default async function NewChangeOrder({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const project = await runPageInTenantScope(() =>
    prisma.project.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, name: true },
    }),
  );
  if (!project) notFound();
  return (
    <AdminPaperPage width="standard">
      <h1 className="mb-6 font-[family-name:var(--font-heading)] text-2xl uppercase tracking-widest text-steel">
        New change order
      </h1>
      <ChangeOrderWizard projectId={id} />
    </AdminPaperPage>
  );
}
