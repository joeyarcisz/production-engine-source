import { getPageTenant } from "@/lib/app-auth";
import { getReadableProject } from "@/lib/project-utils";
import { withTenant } from "@/lib/tenant-context";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import StartworkRosterRow from "@/components/admin/StartworkRosterRow";
import {
  isStartworkComplete,
  loadStartworkRoster,
} from "@/lib/pre-pro/startwork-roster";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";

export const metadata = { title: "Project start paperwork · Production Engine" };

/**
 * The screen the "Startwork incomplete" tile was counting against.
 *
 * The tile has always existed on the pre-pro cockpit. The page it implied did
 * not, and three of the four steps it counts had no writer a producer could
 * reach, so the number could never come down. Same roster rule as the tile,
 * out of lib/pre-pro/startwork-roster, so the two cannot disagree.
 */
export default async function ProjectStartworkPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const page = await getPageTenant();
  if (!page) redirect("/sign-in");
  const { id } = await params;

  return withTenant(page.ctx, async () => {
    // Closed jobs still read here: StartworkRosterRow disables its own
    // checkboxes and hides RequestW9Button through useProjectClosed().
    const project = await getReadableProject(id, {
      where: { tenantId: page.ctx.tenantId },
      select: { id: true },
    });
    if (!project) notFound();

    const roster = await loadStartworkRoster(id);
    const outstanding = roster.filter((row) => !isStartworkComplete(row));

    return (
      <AdminPaperPage width="wide">
        <header className="mb-6">
          <h1 className="font-[family-name:var(--font-heading)] text-2xl uppercase tracking-widest text-steel">
            Pre-Pro: Start paperwork
          </h1>
          <p className="mt-1 text-xs text-muted">
            The paperwork every booked crew member owes before they can be paid:
            W-9, direct deposit, I-9, deal memo. Ticking all four is what clears
            somebody off the Start paperwork incomplete count on the pre-pro cockpit.
          </p>
        </header>

        <section>
          <h2 className="mb-3 font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
            Booked crew ({roster.length})
            {roster.length > 0 && (
              <span className="ml-2 text-xs normal-case tracking-normal text-muted">
                {outstanding.length === 0
                  ? "all paperwork on file"
                  : `${outstanding.length} still outstanding`}
              </span>
            )}
          </h2>
          {roster.length === 0 ? (
            <EmptyState
              title="Nobody is booked on this project yet."
              detail="Start paperwork follows bookings: book a crew member and they appear here with their four paperwork steps. Until then there is nothing to collect, and the Start paperwork incomplete tile on the pre-pro cockpit reads zero because zero people owe anything."
            />
          ) : (
            <div className="flex flex-col gap-3">
              {roster.map((row) => (
                <StartworkRosterRow
                  key={row.crewMemberId}
                  projectId={id}
                  crewMemberId={row.crewMemberId}
                  name={row.name}
                  personId={row.personId}
                  packetId={row.packetId}
                  steps={{
                    w9Received: row.w9Received,
                    directDepositOnFile: row.directDepositOnFile,
                    i9Verified: row.i9Verified,
                    dealMemoOnFile: row.dealMemoOnFile,
                  }}
                />
              ))}
            </div>
          )}
        </section>

        <p className="mt-6 text-xs text-muted">
          A W-9 that comes back through a W-9 request ticks itself. The other
          three are recorded here.{" "}
          <Link
            href={`/app/production/projects/${id}/pre-pro`}
            className="text-steel hover:underline"
          >
            Back to pre-pro
          </Link>
        </p>
      </AdminPaperPage>
    );
  });
}
