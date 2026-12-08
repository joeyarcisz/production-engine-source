import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import CrewMemberForm from "@/components/admin/CrewMemberForm";
import { AdminPaperHeader, AdminPaperPage } from "@/components/admin/AdminPaper";
import { runPageInTenantScope } from "@/lib/page-tenant";

export const metadata = { title: "New crew member · Production Engine" };

export default async function NewCrewPage({ searchParams }: { searchParams: Promise<{ fromContact?: string }> }) {
  const { fromContact } = await searchParams;
  const data = await runPageInTenantScope(async () => {
    let prefill: { name: string; email: string | null; phone: string | null; notes: string | null } | undefined;
    let fromContactId: string | undefined;
    let duplicateCrewMember: { id: string; name: string } | null = null;

    if (fromContact) {
      const contact = await prisma.contact.findFirst({ where: { id: fromContact }, select: { id: true, name: true, email: true, phone: true, notes: true } });
      if (contact) {
        fromContactId = contact.id;
        prefill = { name: contact.name, email: contact.email, phone: contact.phone, notes: contact.notes };
        if (contact.email) duplicateCrewMember = await prisma.crewMember.findFirst({ where: { email: contact.email, deletedAt: null }, select: { id: true, name: true } });
      }
    }
    return { prefill, fromContactId, duplicateCrewMember };
  });
  if (!data) redirect("/sign-in");

  return (
    <AdminPaperPage width="standard">
      <AdminPaperHeader
        title={data.prefill ? "Convert contact" : "New crew member"}
        summary={
          data.prefill
            ? "The contact's name, email and phone carry over. Add the role and the rate you book them at."
            : "Role is the only field the roster needs. Everything else can be filled in the first time you book them."
        }
      />
      <CrewMemberForm
        prefill={data.prefill}
        fromContactId={data.fromContactId}
        duplicateCrewMember={data.duplicateCrewMember}
      />
    </AdminPaperPage>
  );
}
