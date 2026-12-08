import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import VendorQuoteStatusChip from "@/components/admin/VendorQuoteStatusChip";
import QuoteActions from "@/components/vendors/QuoteActions";
import {
  Crumb,
  EmptyStrip,
  Fact,
  FactList,
  Panel,
  QuietLink,
  RecordHeader,
  formatDay,
  formatMoney,
} from "@/components/vendors/ProcurementKit";

export const metadata = { title: "Vendor quote · Production Engine" };

export const dynamic = "force-dynamic";

/**
 * Statuses that still have a legal forward move. A terminal quote renders no
 * action panel at all rather than an empty one.
 */
const ACTIONABLE = new Set(["draft", "open", "accepted"]);

/**
 * The quote record: what a vendor priced, broken down if they gave a breakdown,
 * and the one next move that matters. Creating quotes already worked from the
 * Sourcing queue's inline form; until this page existed there was no way to
 * open one again, so a logged bid could never be read back or acted on.
 *
 * This schema has no `description` column on VendorQuote, so the summary line
 * falls back the same way the Sourcing queue does: notes, then quote number.
 */
async function VendorQuoteRecord({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  // findFirst, not findUnique: VendorQuote is a PROJECT_CHILD model, so only
  // the filter operations get the tenant rewrite. findUnique would hand a
  // foreign tenant's quote to anyone who guessed the id.
  const quote = await prisma.vendorQuote.findFirst({
    where: { id },
    include: {
      vendor: { select: { id: true, name: true, category: true } },
      project: { select: { id: true, name: true } },
      lineItems: { orderBy: { sortOrder: "asc" } },
      commitments: { select: { id: true, status: true }, take: 1 },
    },
  });
  if (!quote) notFound();

  const bookedCommitment = quote.commitments[0] ?? null;
  const lineTotal =
    quote.lineItems.reduce((sum, line) => sum + line.lineTotalCents, 0) / 100;
  const summary = quote.notes ?? quote.quoteNumber ?? "Vendor quote";

  return (
    <AdminPaperPage width="standard">
      <Crumb href="/app/vendors/quotes">Vendor Quotes</Crumb>

      <RecordHeader
        eyebrow="Vendor quote"
        title={quote.vendor.name}
        status={<VendorQuoteStatusChip status={quote.status} />}
        summary={summary}
      />

      <FactList>
        <Fact
          label="Project"
          value={
            quote.project ? (
              <Link
                href={`/app/production/projects/${quote.project.id}?tab=budget&panel=build`}
                className="text-steel underline-offset-4 hover:text-white hover:underline"
              >
                {quote.project.name}
              </Link>
            ) : (
              "Not attached"
            )
          }
        />
        <Fact
          label="Quoted"
          value={formatMoney(quote.subtotalCents / 100) ?? "Not priced"}
        />
        <Fact
          label="Total"
          value={formatMoney(quote.totalCents / 100) ?? "Not priced"}
        />
        <Fact label="Quote number" value={quote.quoteNumber || "Not given"} />
        <Fact
          label="Valid until"
          value={formatDay(quote.expiresAt) ?? "No expiry given"}
        />
        <Fact
          label="Category"
          value={quote.vendor.category || "Uncategorized"}
        />
      </FactList>

      <Panel
        title="Line items"
        action={
          <QuietLink href={`/app/vendors/${quote.vendor.id}`}>
            Vendor record
          </QuietLink>
        }
      >
        {quote.lineItems.length === 0 ? (
          <EmptyStrip>The vendor gave one figure, not a breakdown.</EmptyStrip>
        ) : (
          <div className="divide-y divide-card-border/25 border-y border-card-border/35">
            {quote.lineItems.map((line) => (
              <div
                key={line.id}
                className="grid grid-cols-[minmax(0,1fr)_60px_110px_110px] gap-3 py-2 text-sm"
              >
                <span className="min-w-0 truncate text-steel">
                  {line.description}
                </span>
                <span className="text-right text-muted tabular-nums">
                  {line.quantity.toString()}
                </span>
                <span className="text-right text-muted tabular-nums">
                  {formatMoney(line.unitRateCents / 100)}
                </span>
                <span className="text-right text-steel tabular-nums">
                  {formatMoney(line.lineTotalCents / 100)}
                </span>
              </div>
            ))}
            <div className="grid grid-cols-[minmax(0,1fr)_110px] gap-3 py-2">
              <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                Line total
              </span>
              <span className="text-right text-sm text-steel tabular-nums">
                {formatMoney(lineTotal)}
              </span>
            </div>
          </div>
        )}
      </Panel>

      {quote.notes && (
        <Panel title="Notes">
          <p className="text-sm leading-relaxed text-chrome">{quote.notes}</p>
        </Panel>
      )}

      {bookedCommitment && (
        <Panel title="Booked">
          <QuietLink href={`/app/vendors/commitments/${bookedCommitment.id}`}>
            Open the commitment
          </QuietLink>
        </Panel>
      )}

      {!bookedCommitment && ACTIONABLE.has(quote.status) && (
        <Panel title="Next step">
          <QuoteActions
            quoteId={quote.id}
            status={quote.status}
            hasProject={Boolean(quote.projectId)}
          />
        </Panel>
      )}
    </AdminPaperPage>
  );
}

export default async function Scoped(
  ...args: Parameters<typeof VendorQuoteRecord>
) {
  const rendered = await runPageInTenantScope(() => VendorQuoteRecord(...args));
  if (rendered === null) redirect("/sign-in");
  return rendered;
}
