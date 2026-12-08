// Public project-budget share link.
//
// Session-less surface: the token resolves the tenant FROM the row
// (lib/public-tokens resolveProjectBudgetShareToken), then everything runs
// inside withTenant({ tenantId }) on the scoped client, the same shape as
// /book/[token] next door.
//
// This page reads the budget through buildSharedBudgetView and renders only
// what that returns. It does not take the row and pick fields at render time,
// because then the rule for what a client may see would live in JSX and be
// re-decided by whoever edits the markup next.
import { notFound } from "next/navigation";
import { isShareExpired } from "@/lib/book-share";
import { buildSharedBudgetView } from "@/lib/budget-share-view";
import { formatBudgetRateBasis } from "@/lib/catalog-constants";
import { formatCents } from "@/lib/money";
import { prisma } from "@/lib/prisma";
import { resolveProjectBudgetShareToken } from "@/lib/public-tokens";
import { withTenant } from "@/lib/tenant-context";
import { getTenantTimeZone } from "@/lib/tenant-timezone";
import { formatAdminDate } from "@/lib/dates";
import { getWorkspaceBrand, brandPageMetadata } from "@/lib/tenant-branding";
import { BrandMark } from "@/components/shared/BrandMark";

export const dynamic = "force-dynamic";

// Closing a job shuts its client links. The job's deletedAt (stamped by Close
// and by Delete) 404s this page the way loadProjectForBookByShareToken 404s the
// Book, and the token is left alone so reopening serves it again. The metadata
// asks the same question, so a closed job's 404 is titled like an unknown
// token's instead of carrying the workspace's name.
const OPEN_JOB = { project: { deletedAt: null } };

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const resolved = await resolveProjectBudgetShareToken(token);
  const brand = resolved
    ? await withTenant({ tenantId: resolved.tenantId }, async () =>
        (await prisma.projectBudget.findFirst({
          where: { id: resolved.budgetId, ...OPEN_JOB },
          select: { id: true },
        }))
          ? getWorkspaceBrand()
          : null,
      )
    : null;
  if (!brand) {
    return { title: "Project Budget", robots: { index: false, follow: false } };
  }
  return {
    ...brandPageMetadata(brand, "Project Budget"),
    robots: { index: false, follow: false },
  };
}

async function PublicBudgetPageInner({ budgetId }: { budgetId: string }) {
  const budget = await prisma.projectBudget.findFirst({
    where: { id: budgetId, ...OPEN_JOB },
    select: {
      shareExpiresAt: true,
      updatedAt: true,
      contingencyBps: true,
      insuranceBps: true,
      productionFeeBps: true,
      project: { select: { name: true } },
      lineItems: {
        select: {
          id: true,
          category: true,
          description: true,
          rateType: true,
          unitRateCents: true,
          quantity: true,
          days: true,
          overtimeRateCents: true,
          overtimeHours: true,
          markupBps: true,
          sortOrder: true,
        },
      },
    },
  });
  if (!budget) notFound();

  const brand = await getWorkspaceBrand();

  if (isShareExpired(budget.shareExpiresAt)) {
    return <ExpiredState companyName={brand.companyName} />;
  }

  const view = buildSharedBudgetView({
    projectTitle: budget.project.name,
    budget,
  });

  return (
    <div className="min-h-screen bg-black">
      <div className="sticky top-0 z-30 border-b border-card-border bg-black/85 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-4 py-3 sm:px-8">
          <BrandMark
            companyName={brand.companyName}
            logoUrl={brand.logoUrl}
            accentColor={brand.accentColor}
            size={20}
            rule
          />
          <span className="text-muted">·</span>
          <span className="truncate font-heading text-[11px] uppercase tracking-[0.14em] text-steel">
            Project Budget
          </span>
        </div>
      </div>

      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-8">
        <h1 className="font-heading text-xl uppercase tracking-[0.2em] text-white">
          {view.projectTitle}
        </h1>
        <p className="mt-2 text-xs text-muted">
          Cost stack as of{" "}
          {formatAdminDate(new Date(view.updatedAt), {
            year: "numeric",
            month: "long",
            day: "numeric",
          })}
        </p>

        {view.categories.length === 0 ? (
          <p className="mt-8 text-sm text-chrome">
            This budget has no line items yet.
          </p>
        ) : (
          <div className="mt-8 space-y-6">
            {view.categories.map((category) => (
              <section
                key={category.code}
                className="border border-card-border/70"
              >
                <header className="flex items-center justify-between gap-4 border-b border-card-border/70 bg-white/5 px-4 py-3">
                  <h2 className="font-heading text-[11px] uppercase tracking-[0.14em] text-steel">
                    {category.code}. {category.name}
                    <span className="ml-2 text-muted">{category.lineType}</span>
                  </h2>
                  <p className="text-sm text-white">
                    {formatCents(category.amountCents)}
                  </p>
                </header>
                <div className="divide-y divide-card-border/50">
                  {category.lines.map((line) => (
                    <div
                      key={line.id}
                      className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center"
                    >
                      <p className="min-w-0 truncate text-sm text-white">
                        {line.description}
                      </p>
                      <p className="text-xs text-muted sm:text-right">
                        {formatBudgetRateBasis(line.rateType, line.quantity, line.days)}
                      </p>
                      <p className="text-sm text-steel sm:text-right">
                        {formatCents(line.amountCents)}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}

        <dl className="mt-8 space-y-2 border-t border-card-border pt-6 text-sm">
          <Row label="Above the line" value={view.atlSubtotalCents} />
          <Row label="Below the line" value={view.btlSubtotalCents} />
          <Row label="Subtotal" value={view.subtotalCents} />
          <Row label="Insurance" value={view.insuranceCents} />
          <Row label="Contingency" value={view.contingencyCents} />
          <Row label="Production fee" value={view.productionFeeCents} />
          <div className="flex items-center justify-between border-t border-card-border pt-3">
            <dt className="font-heading text-[11px] uppercase tracking-[0.14em] text-steel">
              Total
            </dt>
            <dd className="text-base text-white">
              {formatCents(view.totalCents)}
            </dd>
          </div>
        </dl>
      </div>

      {brand.showPoweredByOnPublicPages === false ? null : (
        <div className="mx-auto max-w-4xl px-4 py-6 text-center sm:px-8">
          <p className="font-heading text-[10px] uppercase tracking-[0.14em] text-muted">
            <a
              href="https://production-engine.com/estimator?from=budget"
              rel="noopener"
              target="_blank"
            >
              Sent with Production Engine
            </a>
          </p>
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-muted">{label}</dt>
      <dd className="text-chrome">{formatCents(value)}</dd>
    </div>
  );
}

export default async function PublicBudgetPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const resolved = await resolveProjectBudgetShareToken(token);
  if (!resolved) notFound();
  // No session on a public token page, so nothing stamped a timezone and the
  // date below rendered in whatever zone the serverless region runs in.
  const timeZone = await withTenant({ tenantId: resolved.tenantId }, () =>
    getTenantTimeZone(),
  );
  return withTenant({ tenantId: resolved.tenantId, timezone: timeZone }, () =>
    PublicBudgetPageInner({ budgetId: resolved.budgetId }),
  );
}

function ExpiredState({ companyName }: { companyName: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-black px-6 text-steel">
      <div className="max-w-md text-center">
        <h1 className="mb-3 font-heading text-xl uppercase tracking-[0.2em] text-white">
          Link Expired
        </h1>
        <p className="mb-6 text-sm text-chrome">
          This budget link has expired. Please contact the producer for a new
          link.
        </p>
        <div className="font-heading text-[10px] uppercase tracking-[0.2em] text-muted">
          {companyName}
        </div>
      </div>
    </div>
  );
}
