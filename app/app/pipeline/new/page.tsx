import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getPageTenant } from "@/lib/app-auth";
import { withTenant } from "@/lib/tenant-context";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import OpportunityForm from "@/components/admin/OpportunityForm";

export const metadata = { title: "Add a Deal · Production Engine" };

export default async function NewOpportunityPage({
  searchParams,
}: {
  searchParams: Promise<{ contactId?: string }>;
}) {
  const page = await getPageTenant();
  if (!page) redirect("/sign-in");
  const { contactId } = await searchParams;
  return withTenant(page.ctx, async () => {
    const contacts = await prisma.contact.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true, company: true },
      orderBy: { name: "asc" },
    });
    return (
      <AdminPaperPage width="narrow">
        <OpportunityForm contacts={contacts} defaultContactId={contactId} />
      </AdminPaperPage>
    );
  });
}
