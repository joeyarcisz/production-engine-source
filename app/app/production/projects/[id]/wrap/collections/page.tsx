import { prisma } from "@/lib/prisma";
import { getWrapProject, isWrapReadOnly } from "@/lib/wrap-access";
import ClosedProjectBanner from "@/components/wrap/ClosedProjectBanner";
import { notFound } from "next/navigation";
import CollectionNoteForm from "@/components/admin/wrap/CollectionNoteForm";
import CollectionStageChip from "@/components/admin/wrap/CollectionStageChip";
import CollectionNoteActions from "@/components/admin/wrap/CollectionNoteActions";
import { compileAgingSnapshot } from "@/lib/collections";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";
import { formatCents } from "@/lib/money";
import { ownerLabel, resolveOwnerNames } from "@/lib/owner-user";

export const metadata = { title: "Project chase log · Production Engine" };

// Deliberately the UTC calendar day. Both dates on this page, invoiceSentAt
// and followUpAt, are date-only values: CollectionNoteForm and
// CollectionNoteActions take them from an <input type="date"> and store
// midnight UTC of the picked day. Reading that instant in a workspace zone
// west of UTC names the day before, so formatAdminDateIso would be the bug
// here, not the fix. The same holds for the followUpAt handed to
// CollectionNoteActions below, which seeds that input.
function formatDate(d: Date | null): string {
  if (!d) return "--";
  return d.toISOString().slice(0, 10);
}

async function ProjectWrapCollectionsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  // getWrapProject, NOT getActiveProject: closing a project writes `deletedAt`,
  // and getActiveProject filters on `deletedAt: null`, so this page used to 404
  // the instant the producer pressed Close. Wrap has to survive its own
  // terminal action, because these records are the artifacts OF closing.
  const project = await getWrapProject(id);
  if (!project) notFound();
  const readOnly = isWrapReadOnly(project);

  const [snapshot, notes] = await Promise.all([
    compileAgingSnapshot({ projectId: id }),
    prisma.collectionNote.findMany({
      where: { projectId: id },
      include: {
      },
      orderBy: [{ followUpAt: "asc" }, { createdAt: "desc" }],
    }),
  ]);

  // One read for the whole page rather than one per row. Owner is an AuthUser
  // id; see lib/owner-user.ts for why it is not a relation.
  const ownerNames = await resolveOwnerNames(notes.map((n) => n.ownerUserId));

  return (
    <AdminPaperPage width="wide">
      {readOnly && (
        <ClosedProjectBanner
          projectId={project.id}
          closedAt={(project.closedAt ?? project.deletedAt)?.toISOString() ?? null}
        />
      )}
      <header className="mb-6">
        <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
          Wrap: Chase Log
        </h1>
        <p className="text-xs text-muted mt-1">
          Outstanding:{" "}
          <span className="text-steel">
            {formatCents(snapshot.totalOutstandingCents)}
          </span>
          . {snapshot.current + snapshot.aging_30} in terms,{" "}
          {snapshot.aging_60 + snapshot.aging_90 + snapshot.aging_over} past
          60 days.
        </p>
      </header>

      <section className="mb-8">
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Add a collection note
        </h2>
        <CollectionNoteForm projectId={project.id} />
      </section>

      <section>
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Notes
        </h2>
        {notes.length === 0 ? (
          <EmptyState
            title="No collection notes yet."
            detail="The aging figures above are built from these notes, not from invoices, so they stay at zero until you write one. A note records what this client still owes, which stage the chase has reached, when the invoice went out, and the date you next follow up. Add a collection note above starts the first."
          />
        ) : (
          <div className="border border-card-border rounded-md bg-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-chrome border-b border-card-border">
                  <th scope="col" className="py-2 px-4">Stage</th>
                  <th scope="col" className="py-2 text-right">Outstanding</th>
                  <th scope="col" className="py-2">Invoice sent</th>
                  <th scope="col" className="py-2">Follow up</th>
                  <th scope="col" className="py-2">Owner</th>
                  <th scope="col" className="py-2">Note</th>
                  <th scope="col" className="py-2 pr-4 text-right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {notes.map((n) => (
                  <tr
                    key={n.id}
                    className="border-b border-card-border hover:bg-white/5"
                  >
                    <td className="py-2 px-4">
                      <CollectionStageChip stage={n.stage} />
                    </td>
                    <td className="py-2 text-right text-steel">
                      {formatCents(n.amountOutstandingCents)}
                    </td>
                    <td className="py-2 text-muted">
                      {formatDate(n.invoiceSentAt)}
                    </td>
                    <td className="py-2 text-muted">
                      {formatDate(n.followUpAt)}
                    </td>
                    <td className="py-2 text-chrome text-xs">
                      {/* Resolved to the person's name. This cell used to print the
                          word User over the first eight characters of the stored id,
                          a truncation that reads as anything only over an opaque
                          cuid, while the form filling this column asked a producer to
                          type one by hand. */}
                      {n.ownerUserId ? ownerLabel(n.ownerUserId, ownerNames) : "--"}
                    </td>
                    <td className="py-2 text-chrome text-xs">
                      {n.note}
                    </td>
                    <td className="py-2 pr-4">
                      <CollectionNoteActions
                        noteId={n.id}
                        stage={n.stage}
                        amountOutstandingCents={n.amountOutstandingCents}
                        followUpAt={
                          n.followUpAt
                            ? n.followUpAt.toISOString().slice(0, 10)
                            : ""
                        }
                      />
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

export default async function ProjectWrapCollectionsPageScoped(
  ...args: Parameters<typeof ProjectWrapCollectionsPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() =>
    ProjectWrapCollectionsPage(...args),
  );
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
