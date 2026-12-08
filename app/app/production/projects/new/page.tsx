import NewProjectForm from "./NewProjectForm";
import { AdminPaperPage } from "@/components/admin/AdminPaper";

export const metadata = { title: "New project · Production Engine" };

// The contact list is no longer preloaded here. It shipped the whole contact
// table to the browser on every page load and could still only find people who
// already had a Contact row; the form searches People and contacts server-side
// instead (/api/production/project-contact-options).
async function NewProjectPage() {
  return (
    <AdminPaperPage width="narrow">
      <NewProjectForm />
    </AdminPaperPage>
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function NewProjectPageScoped(
  ...args: Parameters<typeof NewProjectPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => NewProjectPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
