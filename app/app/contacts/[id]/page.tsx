import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getPageTenant } from "@/lib/app-auth";
import { withTenant } from "@/lib/tenant-context";

export default async function ContactDetailRedirect({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const page = await getPageTenant();
  if (!page) redirect("/sign-in");
  const { id } = await params;
  return withTenant(page.ctx, async () => {
    const contact = await prisma.contact.findFirst({
      where: { id },
      select: { personId: true, name: true },
    });
    if (!contact) notFound();
    if (contact.personId) redirect(`/app/people/${contact.personId}`);
    redirect(`/app/people?roles=client&q=${encodeURIComponent(contact.name)}`);
  });
}
