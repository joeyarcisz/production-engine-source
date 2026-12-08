import { prisma } from "@/lib/prisma";
import Link from "next/link";
import type { CollectionStage, Prisma } from "@prisma/client";
import { compileAgingSnapshot } from "@/lib/collections";
import { collectionsAgingTiles } from "@/lib/admin-empty-state";
import CollectionStageChip, {
  COLLECTION_STAGE_LABELS,
} from "@/components/admin/wrap/CollectionStageChip";
import WrapSiblingNav from "@/components/admin/wrap/WrapSiblingNav";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";
import { formatCents } from "@/lib/money";
import { ownerLabel, resolveOwnerNames } from "@/lib/owner-user";

export const metadata = { title: "Chase Log · Production Engine" };

const STAGE_OPTIONS: CollectionStage[] = [
  "current",
  "aging_30",
  "aging_60",
  "aging_90",
  "aging_over",
  "written_off",
  "paid",
];

function isValidStage(raw: string | undefined): raw is CollectionStage {
  return (
    raw === "current" ||
    raw === "aging_30" ||
    raw === "aging_60" ||
    raw === "aging_90" ||
    raw === "aging_over" ||
    raw === "written_off" ||
    raw === "paid"
  );
}


function formatDate(d: Date | null): string {
  if (!d) return "--";
  return d.toISOString().slice(0, 10);
}

function truncate(s: string, max = 60): string {
  if (s.length <= max) return s;
  return `${s.slice(0, max - 1).trim()}...`;
}

/** Notes listed at once. The aging tiles read every note regardless. */
const NOTE_WINDOW = 100;

async function WrapCollectionsQueue({
  searchParams,
}: {
  searchParams: Promise<{ stage?: string; overdue?: string }>;
}) {
  const { stage: stageParam, overdue: overdueParam } = await searchParams;
  const stageFilter = isValidStage(stageParam) ? stageParam : null;
  const overdueFilter = overdueParam === "true";

  // Today as midnight UTC: anything with followUpAt <= now is due now or overdue.
  const today = new Date();

  const where: Prisma.CollectionNoteWhereInput = {
    project: { deletedAt: null },
    ...(stageFilter ? { stage: stageFilter } : {}),
    ...(overdueFilter
      ? {
          followUpAt: { lte: today, not: null },
          stage: stageFilter ?? { notIn: ["paid", "written_off"] },
        }
      : {}),
  };

  const [snapshot, windowedNotes, overdueCount] = await Promise.all([
    compileAgingSnapshot(),
    // Projected to the seven columns the table draws. The read used to be an
    // `include:` of the whole note at take: 200, which is a bulk read wearing a
    // page size, and it is the shape lib/list-payload-scan.ts exists to catch.
    // The aging tiles above are unaffected either way: they come from
    // compileAgingSnapshot, which reads every note through two columns.
    prisma.collectionNote.findMany({
      where,
      select: {
        id: true,
        stage: true,
        amountOutstandingCents: true,
        invoiceSentAt: true,
        followUpAt: true,
        ownerUserId: true,
        note: true,
        project: { select: { id: true, name: true } },
      },
      orderBy: [{ followUpAt: "asc" }, { createdAt: "desc" }],
      take: NOTE_WINDOW + 1,
    }),
    prisma.collectionNote.count({
      where: {
        project: { deletedAt: null },
        followUpAt: { lte: today, not: null },
        stage: { notIn: ["paid", "written_off"] },
      },
    }),
  ]);

  // Five cards reading 0 are five cards saying "no receivables", which the list
  // below already says in a sentence a producer can act on. Once anything is
  // outstanding the buckets are a real read: a zero in the 90+ column next to a
  // number in the 30 column is the shape of the problem.
  const tiles = collectionsAgingTiles(snapshot);
  const windowed = windowedNotes.length > NOTE_WINDOW;
  const notes = windowedNotes.slice(0, NOTE_WINDOW);

  // One read for the whole page rather than one per row. Owner is an AuthUser
  // id; see lib/owner-user.ts for why it is not a relation.
  const ownerNames = await resolveOwnerNames(notes.map((n) => n.ownerUserId));

  return (
    <AdminPaperPage width="wide">
      <div className="mb-4 rounded border border-card-border bg-card p-3 text-muted text-sm">
        Every job at once. To log a chase on one job, open it from{" "}
        <Link href="/app/production/projects" className="text-steel hover:underline">
          Projects
        </Link>{" "}
        and use the Wrap tab.
      </div>
      <header className="flex items-center justify-between mb-6 gap-3 flex-wrap">
        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
            Chase Log
          </h1>
          <p className="text-xs text-muted mt-1">
            What clients still owe on active jobs, by how late it is. Total owed:{" "}
            <span className="text-steel">
              {formatCents(snapshot.totalOutstandingCents)}
            </span>
            .
            {windowed
              ? ` The table lists the ${NOTE_WINDOW} nearest follow-ups; the aging above counts every note.`
              : ""}
          </p>
        </div>
        <WrapSiblingNav current="collections" />
      </header>

      <section className="mb-8" hidden={tiles.length === 0}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {tiles.map((t) => (
            <div
              key={t.label}
              className="border border-card-border rounded-md p-4 bg-card"
            >
              <h3 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel">
                {t.label}
              </h3>
              <p
                className={`mt-2 text-2xl font-[family-name:var(--font-heading)] ${t.amountClass}`}
              >
                {t.count}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="mb-4 flex flex-col gap-3">
        <nav className="flex gap-2 text-[10px] uppercase tracking-widest flex-wrap items-center">
          <Link
            href="/app/wrap/collections"
            className={`px-3 py-1 rounded border transition-colors ${
              !stageFilter && !overdueFilter
                ? "bg-steel text-black border-steel"
                : "bg-transparent text-muted border-card-border hover:text-steel"
            }`}
          >
            All
          </Link>
          <Link
            href="/app/wrap/collections?overdue=true"
            className={`px-3 py-1 rounded border transition-colors flex items-center gap-2 ${
              overdueFilter
                ? "bg-red-500/30 text-red-100 border-red-500/60"
                : overdueCount > 0
                  ? "bg-red-500/10 text-red-300 border-red-500/40 hover:bg-red-500/20"
                  : "bg-transparent text-muted border-card-border hover:text-steel"
            }`}
          >
            Follow-ups due
            {overdueCount > 0 && (
              <span
                className={`text-[9px] px-1.5 py-0.5 rounded ${
                  overdueFilter ? "bg-red-100 text-red-700" : "bg-red-500/30"
                }`}
              >
                {overdueCount}
              </span>
            )}
          </Link>
          {STAGE_OPTIONS.map((s) => {
            const active = s === stageFilter && !overdueFilter;
            return (
              <Link
                key={s}
                href={`/app/wrap/collections?stage=${s}`}
                className={`px-3 py-1 rounded border transition-colors ${
                  active
                    ? "bg-steel text-black border-steel"
                    : "bg-transparent text-muted border-card-border hover:text-steel"
                }`}
              >
                {/* The same map the rows below use. This printed the stored
                    key, and the CSS uppercase made it read as a machine
                    token: "AGING_OVER" and "WRITTEN_OFF" sat directly above
                    rows labelled "90+ days" and "Written off". */}
                {COLLECTION_STAGE_LABELS[s]}
              </Link>
            );
          })}
        </nav>
      </section>

      {notes.length === 0 ? (
        // A filtered view that says "nothing exists" is a lie: the rows may be
        // one tab away. Say which of the two situations the reader is in.
        stageFilter || overdueFilter ? (
          <EmptyState
            title="No collection notes match this filter."
            detail="Notes in other stages are still here. Clear the filter to see every note across your projects."
            action={{ label: "Show all notes", href: "/app/wrap/collections" }}
          />
        ) : (
          <EmptyState
            title="No collection notes yet."
            detail="The aging above is built from collection notes, not from invoices, so nothing appears here until you write one. A note records what a client still owes, which stage the chase is at, and when you next follow up. Add notes on a project's Wrap tab under Collections."
          />
        )
      ) : (
        <div className="border border-card-border rounded-md bg-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-chrome border-b border-card-border">
                <th scope="col" className="py-2 px-4">Project</th>
                <th scope="col" className="py-2">Stage</th>
                <th scope="col" className="py-2 text-right">Outstanding</th>
                <th scope="col" className="py-2">Invoice sent</th>
                <th scope="col" className="py-2">Follow up</th>
                <th scope="col" className="py-2">Owner</th>
                <th scope="col" className="py-2 pr-4">Note</th>
              </tr>
            </thead>
            <tbody>
              {notes.map((n) => (
                <tr
                  key={n.id}
                  className="border-b border-card-border hover:bg-white/5"
                >
                  <td className="py-2 px-4">
                    <Link
                      href={`/app/production/projects/${n.project.id}/wrap/collections`}
                      className="text-steel hover:underline"
                    >
                      {n.project.name}
                    </Link>
                  </td>
                  <td className="py-2">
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
                  <td className="py-2 text-chrome pr-4 text-xs">
                    {truncate(n.note)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminPaperPage>
  );
}

export default async function WrapCollectionsQueueScoped(
  ...args: Parameters<typeof WrapCollectionsQueue>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() =>
    WrapCollectionsQueue(...args),
  );
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
