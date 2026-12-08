import type { Metadata } from "next";
import { redirect } from "next/navigation";
import CrewInvoiceList from "@/components/admin/CrewInvoiceList";
import { resolvePageTenantContext } from "@/lib/page-tenant";
import { withTenant } from "@/lib/tenant-context";
import { decidePathAccess } from "@/lib/section-permissions";
import { prisma } from "@/lib/prisma";
import { holdsWorkspaceAdmin } from "@/lib/section-permissions";
import { listCrewBillSuggestions } from "@/lib/plaid-finance-db";
import CrewBillBankSuggestions from "@/components/admin/finance/CrewBillBankSuggestions";

export const metadata: Metadata = {
  title: "Crew Invoices · Production Engine",
};
export const dynamic = "force-dynamic";

export interface SerializedCrewInvoice {
  id: string;
  status: string;
  paymentMethod: string | null;
  paidAt: string | null;
  createdAt: string;
  updatedAt: string;
  crewMember: {
    id: string;
    name: string;
    role: string;
  };
  document: {
    id: string;
    status: string;
    lastEmailSentAt: string | null;
    formData: Record<string, unknown>;
    /**
     * Carried so the list can tag invoices on the seeded example project. The
     * money surfaces exclude that money; this list keeps the row, because
     * reaching it is what the guided walkthrough exists for
     * (lib/example-project.ts).
     */
    project: { id: string; name: string } | null;
  };
}

async function CrewInvoicesPage({
  canCreate,
  canOpenProjects,
  canMarkPaid,
}: {
  canCreate: boolean;
  canOpenProjects: boolean;
  canMarkPaid: boolean;
}) {
  // Projected to SerializedCrewInvoice above and nothing else. This was an
  // `include:`, which pulled every column of every crew invoice a workspace had
  // ever raised, one per crew member per project, and then used six of them.
  // The rows stay uncapped because CrewInvoiceList filters and counts across
  // the whole set; the payload is what needed bounding.
  const invoices = await prisma.crewInvoice.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      status: true,
      paymentMethod: true,
      paidAt: true,
      createdAt: true,
      updatedAt: true,
      crewMember: {
        select: { id: true, name: true, role: true },
      },
      document: {
        select: {
          id: true,
          status: true,
          lastEmailSentAt: true,
          formData: true,
          project: { select: { id: true, name: true } },
        },
      },
    },
  });

  const serialized: SerializedCrewInvoice[] = invoices.map((invoice) => ({
    id: invoice.id,
    status: invoice.status,
    paymentMethod: invoice.paymentMethod,
    paidAt: invoice.paidAt?.toISOString() ?? null,
    createdAt: invoice.createdAt.toISOString(),
    updatedAt: invoice.updatedAt.toISOString(),
    crewMember: {
      id: invoice.crewMember.id,
      name: invoice.crewMember.name,
      role: invoice.crewMember.role,
    },
    document: {
      id: invoice.document.id,
      status: invoice.document.status,
      lastEmailSentAt: invoice.document.lastEmailSentAt?.toISOString() ?? null,
      formData: invoice.document.formData as Record<string, unknown>,
      project: invoice.document.project
        ? { id: invoice.document.project.id, name: invoice.document.project.name }
        : null,
    },
  }));

  // Withdrawals in the connected bank that equal an unpaid bill. Empty when
  // no bank is connected, and the panel then renders nothing.
  const bankSuggestions = await listCrewBillSuggestions();

  return (
    <CrewInvoiceList
      invoices={serialized}
      canCreate={canCreate}
      canOpenProjects={canOpenProjects}
      bankSuggestions={
        <CrewBillBankSuggestions suggestions={bankSuggestions} canMarkPaid={canMarkPaid} />
      }
    />
  );
}

export default async function CrewInvoicesPageScoped() {
  // Resolve the tenant context up front so the add sheet can offer only the
  // doors this member may walk through. Creating a crew invoice writes a
  // document (the `documents` section); the roster path opens a project first
  // (the `production` section). Each is decided by the same predicate that
  // guards the page it points to.
  const ctx = await resolvePageTenantContext();
  if (!ctx) redirect("/sign-in");
  const access = { role: ctx.role, sections: ctx.sections };
  const canCreate = decidePathAccess("/app/documents/new", access).allow;
  const canOpenProjects = decidePathAccess(
    "/app/production/projects",
    access,
  ).allow;
  // Marking a crew bill paid is an administrator's decision (ADMIN_PATHS).
  const canMarkPaid = holdsWorkspaceAdmin(ctx.role);
  return withTenant(ctx, () =>
    CrewInvoicesPage({ canCreate, canOpenProjects, canMarkPaid }),
  );
}
