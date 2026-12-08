/**
 * Fallbacks for in-page <Suspense> boundaries on the slow authenticated pages.
 *
 * These are NOT route-level loading.tsx files, and must never become them: a
 * route-level boundary sits above the page body and flushes HTTP 200 before
 * anything can fail (tests/platform/authenticated-status-honesty.test.ts).
 * These render *inside* a page whose auth, existence and tenant-scope checks
 * have already been awaited, so the status is settled before the first byte.
 *
 * Every block below mirrors the real component's box model exactly: same
 * borders, padding, gaps and row heights, so nothing moves when the real
 * content swaps in.
 */

function Bar({ className }: { className: string }) {
  return <div className={`animate-pulse rounded bg-card-border/25 ${className}`} />;
}

/**
 * A bar that stands in for a run of text. It carries no font size of its own:
 * the &nbsp; establishes a line box from whatever typography class the parent
 * element has, so the row is exactly as tall as the text it replaces. This is
 * what keeps the skeleton from resizing when the real content lands, and it is
 * why these blocks reuse the real components' class names verbatim rather than
 * approximating them with fixed pixel heights.
 */
function TextBar({ width }: { width: string }) {
  return (
    // No vertical-align override: default baseline alignment is what makes
    // this span occupy exactly the line box the replaced text would have.
    <span
      className={`inline-block max-w-full animate-pulse rounded bg-card-border/25 ${width}`}
    >
      &nbsp;
    </span>
  );
}

/**
 * Mirrors components/admin/BillingSettings.tsx element for element: the same
 * bordered card, the same 4-up BillingFact grid, the same caption line, and
 * the same single control (owners) or note (everyone else).
 *
 * This one has to be exact. It is the only boundary on either page with
 * content BELOW it (workspace identity, burden, MCP, integrations), so a
 * height mismatch here is the only way this change could move something a
 * reader is already looking at.
 */
export function BillingSettingsSkeleton({ canManage }: { canManage: boolean }) {
  return (
    <div className="border border-card-border bg-card p-5" aria-hidden="true">
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-5">
        {["Plan", "Status", "Users", "Active productions", "File storage"].map((label) => (
          <div key={label}>
            <p className="text-[10px] font-semibold uppercase text-muted">
              <TextBar width="w-20" />
            </p>
            <p className="mt-1 text-sm font-semibold uppercase text-steel">
              <TextBar width="w-16" />
            </p>
          </div>
        ))}
      </div>
      <p className="mt-4 text-xs text-muted">
        <TextBar width="w-64" />
      </p>
      {canManage ? (
        <div className="mt-5 flex flex-wrap gap-3">
          {/* Same box as the real button/link: border, px-4 py-2, text-xs. */}
          <span className="border border-card-border px-4 py-2 text-xs font-semibold uppercase">
            <TextBar width="w-28" />
          </span>
        </div>
      ) : (
        <p className="mt-5 text-xs text-muted">
          <TextBar width="w-72" />
        </p>
      )}
    </div>
  );
}

/** Mirrors components/admin/AiCreditsCard.tsx: bordered card, balance, note, buttons. */
export function AiCreditsSkeleton() {
  return (
    <div className="border border-card-border bg-card p-5" aria-hidden="true">
      <p className="text-[10px] font-semibold uppercase text-muted">
        <TextBar width="w-20" />
      </p>
      <p className="mt-1 text-sm font-semibold uppercase text-steel">
        <TextBar width="w-24" />
      </p>
      <p className="mt-2 text-xs text-muted">
        <TextBar width="w-40" />
      </p>
      <div className="mt-5 flex flex-wrap gap-3">
        <span className="border border-card-border px-4 py-2 text-xs font-semibold uppercase">
          <TextBar width="w-32" />
        </span>
      </div>
    </div>
  );
}

/**
 * Matches the QuickBooks block on /app/system/integrations: one connection
 * card, optionally followed by the sync dashboard. It rendered on /app/settings
 * until that page's copy was removed as a duplicate of this one.
 */
export function IntegrationsSkeleton() {
  return (
    <div className="space-y-4" aria-hidden="true">
      <div className="border border-card-border bg-card p-5">
        <Bar className="h-[10px] w-28" />
        <Bar className="mt-3 h-[18px] w-56 max-w-full" />
        <Bar className="mt-4 h-3 w-80 max-w-full" />
        <Bar className="mt-5 h-[34px] w-44" />
      </div>
    </div>
  );
}

/**
 * Matches the streamed part of /app/financials: FinanceCardRecordTable
 * sections, each `mx-auto max-w-3xl border-t border-card-border pt-4` with a
 * SectionTitle and an `mt-4 grid gap-3` of record cards
 * (`border border-card-border bg-black/20 p-4 sm:p-5`).
 *
 * Three sections of three rows is deliberately conservative. Those tables are
 * `take: 8` queries whose real row count is unknown until the data lands, and
 * an over-tall fallback pushes content up when it arrives, the same jump a
 * too-short one causes, just in the other direction.
 */
export function FinanceRecordTablesSkeleton() {
  return (
    <div className="space-y-5" aria-hidden="true">
      {[0, 1, 2].map((card) => (
        <section key={card} className="mx-auto max-w-3xl border-t border-card-border pt-4">
          {/* SectionTitle: text-xs heading, mt-2 text-sm detail. */}
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <Bar className="h-3 w-40" />
              <Bar className="mt-2 h-[14px] w-64 max-w-full" />
            </div>
            <Bar className="h-[14px] w-28 shrink-0" />
          </div>
          <div className="mt-4 grid gap-3">
            {[0, 1, 2].map((row) => (
              <div
                key={row}
                className="border border-card-border bg-black/20 p-4 text-sm sm:p-5"
              >
                <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_8rem_7rem] lg:items-start">
                  <div className="min-w-0">
                    <Bar className="h-[14px] w-1/2" />
                    <Bar className="mt-2 h-3 w-3/4" />
                    <Bar className="mt-3 h-[10px] w-24" />
                  </div>
                  <Bar className="h-9 w-full lg:w-32" />
                  <Bar className="h-[14px] w-24 lg:w-full" />
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
