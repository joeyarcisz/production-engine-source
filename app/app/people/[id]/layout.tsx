import { notFound } from "next/navigation";
import Link from "next/link";
import { loadPersonDetail } from "@/lib/people/detail-loader";
import { prisma } from "@/lib/prisma";
import { AdminPaperHeader, AdminPaperPage } from "@/components/admin/AdminPaper";
import PersonDetailHeader from "./sections/PersonDetailHeader";
import PersonDetailTabs from "./PersonDetailTabs";
import PersonArchiveAction from "./PersonArchiveAction";

/**
 * Person detail shell. Wraps the per-tab sub-routes (Overview, Engagements,
 * Rate cards, Documents, Activity) with a shared header + tab strip so the
 * top stays mounted across tab switches. loadPersonDetail is wrapped in
 * React.cache() so the layout + the child page dedupe to one query.
 *
 * Merged + archived edge cases handled here (instead of duplicating across
 * every tab page): a Person that has been merged into another shows a
 * redirect banner; an archived Person shows a minimal Unarchive frame.
 */
async function PersonDetailLayout({
  params,
  children,
}: {
  params: Promise<{ id: string }>;
  children: React.ReactNode;
}) {
  const { id } = await params;

  // PE seam (03 port-map findFirst discipline).
  const stub = await prisma.person.findFirst({
    where: { id },
    select: {
      id: true,
      displayName: true,
      deletedAt: true,
      mergedIntoPersonId: true,
    },
  });

  if (stub?.deletedAt && stub.mergedIntoPersonId) {
    const survivor = await prisma.person.findFirst({
      where: { id: stub.mergedIntoPersonId, deletedAt: null },
      select: { id: true, displayName: true },
    });
    return (
      <AdminPaperPage>
        <AdminPaperHeader
          title={stub.displayName}
          action={
            <Link
              href="/app/people"
              className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)] transition-colors"
            >
              {"← Back to all people"}
            </Link>
          }
        />
        <section className="rounded border border-amber-500/40 bg-amber-500/10 px-5 py-4 space-y-2">
          <div className="flex items-center gap-2">
            <span className="text-[9px] uppercase tracking-[0.22em] font-bold px-2 py-0.5 border border-amber-500/60 text-amber-300 rounded-sm font-[family-name:var(--font-heading)]">
              Merged
            </span>
            <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              this Person was merged into another
            </span>
          </div>
          <p className="text-[13px] text-amber-200">
            {stub.displayName} was merged into{" "}
            {survivor ? (
              <Link
                href={`/app/people/${survivor.id}`}
                className="text-white underline underline-offset-2 hover:text-amber-100"
              >
                {survivor.displayName}
              </Link>
            ) : (
              <span className="text-muted">(that record was not found)</span>
            )}
            . All of their roles (Client, Crew, Cast, Talent, Vendor
            contact) now belong to that record.
          </p>
          {survivor ? (
            <Link
              href={`/app/people/${survivor.id}`}
              className="inline-block mt-2 text-[10px] uppercase tracking-widest bg-steel text-black px-3 py-1.5 rounded hover:bg-white transition-colors font-[family-name:var(--font-heading)]"
            >
              Open survivor &rsaquo;
            </Link>
          ) : null}
        </section>
      </AdminPaperPage>
    );
  }

  if (stub?.deletedAt && !stub.mergedIntoPersonId) {
    return (
      <AdminPaperPage>
        <AdminPaperHeader
          title={stub.displayName}
          action={
            <Link
              href="/app/people"
              className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)] transition-colors"
            >
              {"← Back to all people"}
            </Link>
          }
        />
        <section className="rounded border border-card-border bg-card/40 px-5 py-4 space-y-3">
          <div className="flex items-center gap-2">
            <span className="text-[9px] uppercase tracking-[0.22em] font-bold px-2 py-0.5 border border-muted/60 text-muted rounded-sm font-[family-name:var(--font-heading)]">
              Archived
            </span>
            <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              hidden from list and pickers
            </span>
          </div>
          <p className="text-[12px] text-chrome leading-relaxed">
            Historical bookings, rate history, and activities are preserved.
            Unarchive to make this Person visible to producers again.
          </p>
          <PersonArchiveAction personId={id} archived />
        </section>
      </AdminPaperPage>
    );
  }

  const data = await loadPersonDetail(id);
  if (!data) notFound();

  return (
    <AdminPaperPage className="space-y-4">
      <PersonDetailHeader data={data} />
      <PersonDetailTabs personId={id} />
      <div className="space-y-6">{children}</div>
    </AdminPaperPage>
  );
}


/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function PersonDetailLayoutScoped(
  props: Parameters<typeof PersonDetailLayout>[0]
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => PersonDetailLayout(props));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
