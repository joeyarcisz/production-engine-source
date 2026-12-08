import { prisma } from "@/lib/prisma";
import Link from "next/link";
import VendorCloseoutStateChip from "@/components/admin/wrap/VendorCloseoutStateChip";
import PayrollCloseoutStateChip from "@/components/admin/wrap/PayrollCloseoutStateChip";
import WrapSiblingNav from "@/components/admin/wrap/WrapSiblingNav";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";
import { formatCentsOrPlaceholder } from "@/lib/money";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";

export const metadata = { title: "Closeouts · Production Engine" };

// Closeout *Cents columns are integer cents; divide exactly once, here.
function formatDollars(value: number | null | undefined): string {
  return formatCentsOrPlaceholder(value, "--");
}

function formatDate(d: Date | null): string {
  if (!d) return "--";
  return d.toISOString().slice(0, 10);
}

/**
 * Rows listed per table. Both sets accumulate one row per project and are never
 * deleted, so on a workspace with history they are what a cap is for. Each read
 * asks for one extra row so the page can say it is showing a window instead of
 * quietly ending.
 */
const CLOSEOUT_WINDOW = 100;

async function WrapCloseoutsQueue() {
  // Both reads are projected to the columns their table draws. The payroll one
  // had no cap at all and pulled whole rows: one closeout per project, kept
  // after wrap, so it grew for as long as the workspace did.
  const [vendorRows, payrollRows] = await Promise.all([
    prisma.vendorCloseout.findMany({
      where: {
        vendorCommitment: {
          project: { deletedAt: null },
        },
      },
      select: {
        id: true,
        state: true,
        finalInvoiceCents: true,
        expectedVsActualCents: true,
        closedAt: true,
        vendorCommitment: {
          select: {
            vendor: { select: { name: true } },
            project: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
      take: CLOSEOUT_WINDOW + 1,
    }),
    prisma.payrollCloseout.findMany({
      where: { project: { deletedAt: null } },
      select: {
        id: true,
        state: true,
        payrollVendorName: true,
        totalPaidCents: true,
        closedAt: true,
        project: { select: { id: true, name: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: CLOSEOUT_WINDOW + 1,
    }),
  ]);

  const vendorWindowed = vendorRows.length > CLOSEOUT_WINDOW;
  const payrollWindowed = payrollRows.length > CLOSEOUT_WINDOW;
  const vendorCloseouts = vendorRows.slice(0, CLOSEOUT_WINDOW);
  const payrollCloseouts = payrollRows.slice(0, CLOSEOUT_WINDOW);

  return (
    <AdminPaperPage width="wide">
      <header className="flex items-center justify-between mb-6 gap-3 flex-wrap">
        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
            Closeouts
          </h1>
          <p className="text-xs text-muted mt-1">
            Vendor and payroll closeouts across active projects.
          </p>
        </div>
        <WrapSiblingNav current="closeouts" />
      </header>

      <section className="mb-8">
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Vendor closeouts
        </h2>
        {vendorWindowed && (
          <p className="text-xs text-muted mb-3">
            Showing the {CLOSEOUT_WINDOW} most recently updated. Open a project
            to see all of its closeouts.
          </p>
        )}
        {vendorCloseouts.length === 0 ? (
          <EmptyState
            title="No vendor closeouts are open."
            detail="A closeout settles one vendor commitment: their final invoice in, expected against actual, then closed. This page reads across every project and cannot start one. Open a closeout on a project's Wrap tab and it appears here."
            action={{ label: "Projects", href: "/app/production/projects" }}
          />
        ) : (
          <div className="border border-card-border rounded-md bg-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-chrome border-b border-card-border">
                  <th scope="col" className="py-2 px-4">Project</th>
                  <th scope="col" className="py-2">Vendor</th>
                  <th scope="col" className="py-2">State</th>
                  <th scope="col" className="py-2 text-right">Final invoice</th>
                  <th scope="col" className="py-2 text-right">Expected vs actual</th>
                  <th scope="col" className="py-2 pr-4">Closed at</th>
                </tr>
              </thead>
              <tbody>
                {vendorCloseouts.map((c) => (
                  <tr
                    key={c.id}
                    className="border-b border-card-border hover:bg-white/5"
                  >
                    <td className="py-2 px-4">
                      <Link
                        href={`/app/production/projects/${c.vendorCommitment.project.id}/wrap/closeouts`}
                        className="text-steel hover:underline"
                      >
                        {c.vendorCommitment.project.name}
                      </Link>
                      <ExampleRecordTag recordId={c.id} />
                    </td>
                    <td className="py-2 text-chrome">
                      {c.vendorCommitment.vendor.name}
                    </td>
                    <td className="py-2">
                      <VendorCloseoutStateChip state={c.state} />
                    </td>
                    <td className="py-2 text-right text-chrome">
                      {formatDollars(c.finalInvoiceCents)}
                    </td>
                    <td
                      className={`py-2 text-right ${
                        c.expectedVsActualCents && c.expectedVsActualCents > 0
                          ? "text-red-300"
                          : c.expectedVsActualCents && c.expectedVsActualCents < 0
                            ? "text-emerald-300"
                            : "text-steel"
                      }`}
                    >
                      {formatDollars(c.expectedVsActualCents)}
                    </td>
                    <td className="py-2 text-muted pr-4">
                      {formatDate(c.closedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Payroll closeouts
        </h2>
        {payrollWindowed && (
          <p className="text-xs text-muted mb-3">
            Showing the {CLOSEOUT_WINDOW} most recently updated. Open a project
            to see its own closeout.
          </p>
        )}
        {payrollCloseouts.length === 0 ? (
          <EmptyState
            title="No payroll closeouts are open."
            detail="One row per project, covering the whole payroll run: which service paid the crew, what it came to, and the date it was signed off. Open a payroll closeout on a project's Wrap tab and it appears here."
            action={{ label: "Projects", href: "/app/production/projects" }}
          />
        ) : (
          <div className="border border-card-border rounded-md bg-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-chrome border-b border-card-border">
                  <th scope="col" className="py-2 px-4">Project</th>
                  <th scope="col" className="py-2">State</th>
                  <th scope="col" className="py-2">Payroll vendor</th>
                  <th scope="col" className="py-2 text-right">Total paid</th>
                  <th scope="col" className="py-2 pr-4">Closed at</th>
                </tr>
              </thead>
              <tbody>
                {payrollCloseouts.map((p) => (
                  <tr
                    key={p.id}
                    className="border-b border-card-border hover:bg-white/5"
                  >
                    <td className="py-2 px-4">
                      <Link
                        href={`/app/production/projects/${p.project.id}/wrap/closeouts`}
                        className="text-steel hover:underline"
                      >
                        {p.project.name}
                      </Link>
                      <ExampleRecordTag recordId={p.id} />
                    </td>
                    <td className="py-2">
                      <PayrollCloseoutStateChip state={p.state} />
                    </td>
                    <td className="py-2 text-chrome">
                      {p.payrollVendorName ?? "--"}
                    </td>
                    <td className="py-2 text-right text-chrome">
                      {formatDollars(p.totalPaidCents)}
                    </td>
                    <td className="py-2 text-muted pr-4">
                      {formatDate(p.closedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AdminPaperPage>
  );
}

export default async function WrapCloseoutsQueueScoped() {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(WrapCloseoutsQueue);
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
