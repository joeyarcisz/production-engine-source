import { prisma } from "@/lib/prisma";
import ScriptWorkspace from "@/components/admin/production/creative/ScriptWorkspace";

export const metadata = { title: "Script · Production Engine" };

async function ScriptPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const [scripts, briefCount] = await Promise.all([
    prisma.script.findMany({
      where: { projectId: id },
      include: { files: true },
      orderBy: { version: "desc" },
    }),
    prisma.brief.count({ where: { projectId: id } }),
  ]);

  return (
    <ScriptWorkspace
      projectId={id}
      initialScripts={scripts.map((s) => ({
        ...s,
        createdAt: s.createdAt.toISOString(),
        updatedAt: s.updatedAt.toISOString(),
        files: s.files.map((f) => ({
          ...f,
          createdAt: f.createdAt.toISOString(),
        })),
      }))}
      hasBrief={briefCount > 0}
    />
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function ScriptPageScoped(
  ...args: Parameters<typeof ScriptPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => ScriptPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
