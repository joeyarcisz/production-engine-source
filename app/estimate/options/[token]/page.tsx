import type { Metadata } from "next";
import type { ReactNode } from "react";
import type {
  ClientOptionScenario,
  ClientOptionsPageData,
} from "@/lib/client-options";
import { getClientOptionsPageData } from "@/lib/client-options";
import { resolveClientOptionsScenarioMarkers } from "@/lib/client-options-view-state";
import { BrandMark } from "@/components/shared/BrandMark";
import { SITE_URL } from "@/lib/data";
import { formatEstimateShootWindow } from "@/lib/estimate-shoot-window";
import { prisma } from "@/lib/prisma";
import { brandPageMetadata, getWorkspaceBrand, type WorkspaceBrand } from "@/lib/tenant-branding";
import { withTenant } from "@/lib/tenant-context";
import {
  resolveApprovalToken,
  resolveEstimatePortalToken,
} from "@/lib/public-tokens";

import { toPublicEstimateTitle } from "@/lib/estimate-portal";
export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ token: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

const PAPER = "#dcd6c8";
const PAPER_HI = "#eae3d2";
const LINEN = "#c8bfab";
const ASH = "#8a8170";
const IRON = "#5c5446";
const GRAPHITE = "#2a2722";
const INK = "#0a0a0a";

/**
 * Both the canonical viewToken and the legacy approval token name a tenant;
 * try the canonical resolver first since it's the live path, and fall back to
 * the legacy one, same order the page body uses below. Neither resolver has
 * a side effect, so metadata and the page body can each resolve the token on
 * their own without double-counting anything.
 */
async function resolveOptionsTenant(token: string) {
  return (await resolveEstimatePortalToken(token)) ?? (await resolveApprovalToken(token));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { token } = await params;
  const resolved = await resolveOptionsTenant(token);
  if (!resolved) {
    return {
      title: "Estimate Options | Production Engine",
      description: "Review estimate options, approve a path, or request revisions.",
      robots: { index: false, follow: false },
    };
  }
  const brand = await withTenant({ tenantId: resolved.tenantId }, () =>
    getWorkspaceBrand(),
  );
  return {
    ...brandPageMetadata(brand, "Estimate Options"),
    description: "Review estimate options, approve a path, or request revisions.",
    robots: { index: false, follow: false },
  };
}

function fieldValue(
  searchParams: Record<string, string | string[] | undefined>,
  key: string
): string | undefined {
  const value = searchParams[key];
  return Array.isArray(value) ? value[0] : value;
}

function approvalMessage(error?: string) {
  switch (error) {
    case "missing-option":
      return "Choose an estimate option before approving.";
    case "invalid-link":
      return "This approval link is not valid.";
    case "already-used":
      return "This approval link has already been used.";
    case "approval-failed":
      return "That approval could not be completed. Review the options and try again.";
    case "capacity":
      // Not "try again": the studio has to clear space or change plans first.
      return "We could not complete this approval. Please contact the studio directly so they can finish it on their end.";
    case "server-error":
      return "The approval could not be completed because of a server error.";
    default:
      return null;
  }
}

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function mailtoHref(data: ClientOptionsPageData) {
  const title = toPublicEstimateTitle(data.estimate?.title) ?? "estimate";
  const subject = encodeURIComponent(`Revision request: ${title}`);
  const body = encodeURIComponent(
    [
      `Estimate: ${title}`,
      `Approval link: ${SITE_URL}/estimate/options/${data.token}`,
      "",
      "Requested changes:",
      "",
    ].join("\n")
  );
  return `mailto:${data.replyToEmail}?subject=${subject}&body=${body}`;
}

function PageFrame({ children, sentWithFrom }: { children: ReactNode; sentWithFrom?: string | null }) {
  return (
    <main className="min-h-screen px-4 py-5 sm:px-6 lg:px-8" style={{ background: PAPER, color: INK }}>
      <div className="mx-auto max-w-7xl">
        {children}
        {sentWithFrom ? (
          <p
            className="mt-10 text-center text-[10px] font-semibold uppercase"
            style={{ color: ASH, fontFamily: "var(--font-rajdhani), Rajdhani, sans-serif", letterSpacing: "0.18em" }}
          >
            <a href={`https://production-engine.com/estimator?from=${sentWithFrom}`} rel="noopener" target="_blank">
              Sent with Production Engine
            </a>
          </p>
        ) : null}
      </div>
      <style>{`html, body { background: ${PAPER}; }`}</style>
    </main>
  );
}

function Header({ data, brand }: { data: ClientOptionsPageData; brand?: WorkspaceBrand | null }) {
  // Date-only columns: formatted in UTC, not the tenant zone. See
  // lib/estimate-shoot-window.ts.
  const shootWindow = formatEstimateShootWindow(
    data.estimate?.shootStartDate,
    data.estimate?.shootEndDate,
  );
  return (
    <header
      className="flex flex-col gap-5 border-b pb-6 sm:flex-row sm:items-end sm:justify-between"
      style={{ borderColor: `${INK}33` }}
    >
      <div>
        <BrandMark
          companyName={data.companyName}
          logoUrl={brand?.logoUrl}
          accentColor={brand?.accentColor}
          size={24}
          rule
        />
        <h1
          className="mt-3 max-w-4xl text-4xl font-bold uppercase leading-[0.95] sm:text-5xl lg:text-6xl"
          style={{
            fontFamily: "var(--font-rajdhani), Rajdhani, sans-serif",
            letterSpacing: "0.035em",
          }}
        >
          Estimate Options
        </h1>
        <p className="mt-4 max-w-2xl text-base leading-7" style={{ color: IRON }}>
          Review the paths, pick the one that fits, and the approved option becomes the
          production budget.
        </p>
      </div>
      <div className="grid gap-2 text-sm sm:min-w-64">
        <MetaRow label="Estimate" value={toPublicEstimateTitle(data.estimate?.title) ?? "Unavailable"} />
        <MetaRow label="Status" value={data.state === "pending" ? "Ready for decision" : data.state} />
        {shootWindow ? <MetaRow label="Shoot" value={shootWindow} /> : null}
        {data.estimate ? <MetaRow label="Updated" value={formatDate(data.estimate.updatedAt)} /> : null}
      </div>
    </header>
  );
}

function MetaRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b pb-2" style={{ borderColor: `${INK}22` }}>
      <span
        className="text-[10px] font-semibold uppercase"
        style={{
          color: ASH,
          fontFamily: "var(--font-rajdhani), Rajdhani, sans-serif",
          letterSpacing: "0.18em",
        }}
      >
        {label}
      </span>
      <span className="text-right font-medium" style={{ color: GRAPHITE }}>
        {value}
      </span>
    </div>
  );
}

function Notice({
  tone,
  children,
}: {
  tone: "good" | "warn" | "neutral";
  children: ReactNode;
}) {
  const styles = {
    good: { background: "#d9e5cf", border: "#748863", color: "#26351e" },
    warn: { background: "#ead9c5", border: "#a56a43", color: "#4b2a18" },
    neutral: { background: PAPER_HI, border: LINEN, color: GRAPHITE },
  }[tone];

  return (
    <div className="mt-6 border px-4 py-3 text-sm leading-6" style={styles}>
      {children}
    </div>
  );
}

function EmptyState({ data, brand }: { data: ClientOptionsPageData; brand?: WorkspaceBrand | null }) {
  const copy =
    data.state === "expired"
      ? "This approval link has expired. Ask the production team for a refreshed estimate link."
      : data.state === "closed"
        ? "This approval link is no longer open for a client decision."
        : "This estimate link is unavailable.";

  return (
    <PageFrame>
      <Header data={data} brand={brand} />
      <Notice tone={data.state === "not_found" ? "warn" : "neutral"}>{copy}</Notice>
      <a
        className="mt-8 inline-flex px-5 py-3 text-sm font-bold uppercase"
        href={`mailto:${data.replyToEmail}`}
        style={{
          background: INK,
          color: PAPER,
          fontFamily: "var(--font-rajdhani), Rajdhani, sans-serif",
          letterSpacing: "0.14em",
        }}
      >
        Contact production team
      </a>
    </PageFrame>
  );
}

function ScenarioCard({
  data,
  scenario,
  approved,
  revisionRequested,
}: {
  data: ClientOptionsPageData;
  scenario: ClientOptionScenario;
  approved: boolean;
  revisionRequested: boolean;
}) {
  const isClosed = data.state !== "pending";
  return (
    <article
      className="flex min-h-full min-w-0 flex-col border bg-[#e4ddcc]"
      style={{
        borderColor: approved ? INK : revisionRequested ? "#a56a43" : `${INK}33`,
      }}
    >
      <div className="border-b p-5" style={{ borderColor: `${INK}22` }}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <p
              className="text-[10px] font-bold uppercase"
              style={{
                color: IRON,
                fontFamily: "var(--font-rajdhani), Rajdhani, sans-serif",
                letterSpacing: "0.18em",
              }}
            >
              {scenario.label}
            </p>
            <h2
              className="mt-2 text-2xl font-bold uppercase leading-none"
              style={{
                fontFamily: "var(--font-rajdhani), Rajdhani, sans-serif",
                letterSpacing: "0.05em",
              }}
            >
              {scenario.name}
            </h2>
          </div>
          <span
            className="border px-2 py-1 text-xs font-bold"
            style={{ borderColor: `${INK}55`, color: GRAPHITE }}
          >
            {scenario.key}
          </span>
        </div>
        <div className="mt-6">
          <span
            className="text-[11px] font-bold uppercase"
            style={{
              color: ASH,
              fontFamily: "var(--font-rajdhani), Rajdhani, sans-serif",
              letterSpacing: "0.16em",
            }}
          >
            Total
          </span>
          <p
            className="mt-1 text-4xl font-bold leading-none"
            style={{ fontFamily: "var(--font-rajdhani), Rajdhani, sans-serif" }}
          >
            {scenario.total}
          </p>
          <p className="mt-2 text-sm" style={{ color: IRON }}>
            {scenario.subtotal} before percentage-based production lines.
          </p>
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-5 p-5">
        {scenario.assumptions.length > 0 ? (
          <div>
            <h3 className="text-sm font-bold uppercase" style={{ color: GRAPHITE }}>
              Assumptions
            </h3>
            <ul className="mt-2 space-y-2 text-sm leading-6" style={{ color: IRON }}>
              {scenario.assumptions.slice(0, 4).map((assumption) => (
                <li key={assumption}>- {assumption}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {scenario.warnings.length > 0 ? (
          <div className="border px-3 py-3 text-sm leading-6" style={{ borderColor: "#a56a43", color: "#4b2a18" }}>
            {scenario.warnings[0]}
          </div>
        ) : null}

        <details className="group border-t pt-4" style={{ borderColor: `${INK}22` }}>
          <summary className="cursor-pointer text-sm font-bold uppercase" style={{ color: GRAPHITE }}>
            Line-item detail
          </summary>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[520px] border-collapse text-left text-xs">
              <thead style={{ color: ASH }}>
                <tr className="border-b" style={{ borderColor: `${INK}22` }}>
                  <th className="py-2 pr-3 font-semibold uppercase">Item</th>
                  <th className="py-2 pr-3 font-semibold uppercase">Dept</th>
                  <th className="py-2 pr-3 text-right font-semibold uppercase">Qty</th>
                  <th className="py-2 pr-3 text-right font-semibold uppercase">Days</th>
                  <th className="py-2 pr-3 text-right font-semibold uppercase">Rate</th>
                  <th className="py-2 text-right font-semibold uppercase">Total</th>
                </tr>
              </thead>
              <tbody style={{ color: GRAPHITE }}>
                {scenario.lines.map((line, index) => (
                  <tr key={`${line.name}-${index}`} className="border-b" style={{ borderColor: `${INK}18` }}>
                    <td className="py-2 pr-3 align-top">
                      <span className="font-semibold">{line.name}</span>
                      <span className="block text-[11px]" style={{ color: ASH }}>
                        {line.category}
                      </span>
                    </td>
                    <td className="py-2 pr-3 align-top">{line.department}</td>
                    <td className="py-2 pr-3 text-right align-top">{line.quantity}</td>
                    <td className="py-2 pr-3 text-right align-top">{line.days}</td>
                    <td className="py-2 pr-3 text-right align-top">
                      {line.percent ?? line.unitRate}
                    </td>
                    <td className="py-2 text-right align-top font-semibold">{line.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>

        {approved ? (
          <div className="mt-auto border px-3 py-3 text-sm font-semibold" style={{ borderColor: INK }}>
            Approved path. Project and budget have been created.
          </div>
        ) : revisionRequested ? (
          <div
            className="mt-auto border px-3 py-3 text-sm font-semibold"
            style={{ borderColor: "#a56a43", color: "#4b2a18" }}
          >
            Revision requested for this path. The estimate remains open.
          </div>
        ) : null}

        {!isClosed ? (
          <form
            method="post"
            action={
              data.kind === "canonical"
                ? `/estimate/options/${data.token}/respond`
                : `/estimate/options/${data.token}/approve`
            }
            className="mt-auto space-y-3"
          >
            {data.kind === "canonical" ? (
              <>
                <input type="hidden" name="action" value="approve" />
                <input type="hidden" name="optionToken" value={scenario.responseToken ?? ""} />
              </>
            ) : (
              <input type="hidden" name="scenarioKey" value={scenario.key} />
            )}
            <label className="block">
              <span
                className="text-[11px] font-bold uppercase"
                style={{
                  color: IRON,
                  fontFamily: "var(--font-rajdhani), Rajdhani, sans-serif",
                  letterSpacing: "0.14em",
                }}
              >
                Approval note
              </span>
              <textarea
                name="clientNote"
                rows={3}
                placeholder="Optional note for kickoff, PO, dates, or decision context."
                className="mt-2 w-full resize-y border bg-[#eee7d7] px-3 py-2 text-sm outline-none"
                style={{ borderColor: `${INK}33`, color: INK }}
              />
            </label>
            <button
              type="submit"
              className="w-full px-5 py-3 text-sm font-bold uppercase"
              style={{
                background: INK,
                color: PAPER,
                fontFamily: "var(--font-rajdhani), Rajdhani, sans-serif",
                letterSpacing: "0.14em",
              }}
            >
              Approve {scenario.name}
            </button>
          </form>
        ) : null}
      </div>
    </article>
  );
}

function RevisionPanel({ data }: { data: ClientOptionsPageData }) {
  if (data.kind === "canonical" && data.state !== "pending") return null;

  return (
    <section
      className="mt-10 grid gap-5 border-t pt-8 lg:grid-cols-[1fr_minmax(18rem,28rem)]"
      style={{ borderColor: `${INK}33` }}
    >
      <div>
        <h2
          className="text-2xl font-bold uppercase"
          style={{
            fontFamily: "var(--font-rajdhani), Rajdhani, sans-serif",
            letterSpacing: "0.05em",
          }}
        >
          Need a revision?
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-6" style={{ color: IRON }}>
          Send the specific change, budget target, or missing production detail. The clean next step is
          a revised option, not an ambiguous approval.
        </p>
      </div>
      {data.kind === "canonical" ? (
        <form method="post" action={`/estimate/options/${data.token}/respond`} className="space-y-3">
          <input type="hidden" name="action" value="revise" />
          {data.scenarios.length === 1 ? (
            <input type="hidden" name="optionToken" value={data.scenarios[0]?.responseToken ?? ""} />
          ) : (
            <label className="block">
              <span
                className="text-[11px] font-bold uppercase"
                style={{
                  color: IRON,
                  fontFamily: "var(--font-rajdhani), Rajdhani, sans-serif",
                  letterSpacing: "0.14em",
                }}
              >
                Option to revise
              </span>
              <select
                name="optionToken"
                required
                defaultValue={data.scenarios.find((scenario) => scenario.key === "B")?.responseToken ?? data.scenarios[0]?.responseToken ?? ""}
                className="mt-2 w-full border bg-[#eee7d7] px-3 py-2 text-sm"
                style={{ borderColor: `${INK}33`, color: INK }}
              >
                {data.scenarios.map((scenario) => (
                  <option key={scenario.key} value={scenario.responseToken ?? ""}>
                    {scenario.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block">
            <span
              className="text-[11px] font-bold uppercase"
              style={{
                color: IRON,
                fontFamily: "var(--font-rajdhani), Rajdhani, sans-serif",
                letterSpacing: "0.14em",
              }}
            >
              Requested changes
            </span>
            <textarea
              name="clientNote"
              required
              rows={4}
              placeholder="Name the specific scope, budget, schedule, or production change."
              className="mt-2 w-full resize-y border bg-[#eee7d7] px-3 py-2 text-sm outline-none"
              style={{ borderColor: `${INK}33`, color: INK }}
            />
          </label>
          <button
            type="submit"
            className="w-full border px-5 py-3 text-sm font-bold uppercase"
            style={{
              borderColor: INK,
              color: INK,
              fontFamily: "var(--font-rajdhani), Rajdhani, sans-serif",
              letterSpacing: "0.14em",
            }}
          >
            Request revision
          </button>
        </form>
      ) : (
        <a
          href={mailtoHref(data)}
          className="inline-flex h-fit items-center justify-center border px-5 py-3 text-sm font-bold uppercase"
          style={{
            borderColor: INK,
            color: INK,
            fontFamily: "var(--font-rajdhani), Rajdhani, sans-serif",
            letterSpacing: "0.14em",
          }}
        >
          Request revision
        </a>
      )}
    </section>
  );
}

function CommentPanel({ data }: { data: ClientOptionsPageData }) {
  if (data.kind !== "canonical" || data.state !== "pending") return null;

  return (
    <section
      className="mt-8 grid gap-5 border-t pt-8 lg:grid-cols-[1fr_minmax(18rem,28rem)]"
      style={{ borderColor: `${INK}33` }}
    >
      <div>
        <h2
          className="text-2xl font-bold uppercase"
          style={{
            fontFamily: "var(--font-rajdhani), Rajdhani, sans-serif",
            letterSpacing: "0.05em",
          }}
        >
          Add a comment
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-6" style={{ color: IRON }}>
          Send a question or decision note without approving a path or asking for a revision.
        </p>
      </div>
      <form method="post" action={`/estimate/options/${data.token}/respond`} className="space-y-3">
        <input type="hidden" name="action" value="comment" />
        {data.scenarios.length === 1 ? (
          <input type="hidden" name="optionToken" value={data.scenarios[0]?.responseToken ?? ""} />
        ) : (
          <label className="block">
            <span
              className="text-[11px] font-bold uppercase"
              style={{
                color: IRON,
                fontFamily: "var(--font-rajdhani), Rajdhani, sans-serif",
                letterSpacing: "0.14em",
              }}
            >
              Option to comment on
            </span>
            <select
              name="optionToken"
              required
              defaultValue={data.scenarios.find((scenario) => scenario.key === "B")?.responseToken ?? data.scenarios[0]?.responseToken ?? ""}
              className="mt-2 min-h-11 w-full border bg-[#eee7d7] px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[#0a0a0a] focus-visible:ring-offset-2 focus-visible:ring-offset-[#eee7d7]"
              style={{ borderColor: `${INK}33`, color: INK }}
            >
              {data.scenarios.map((scenario) => (
                <option key={scenario.key} value={scenario.responseToken ?? ""}>
                  {scenario.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block">
          <span
            className="text-[11px] font-bold uppercase"
            style={{
              color: IRON,
              fontFamily: "var(--font-rajdhani), Rajdhani, sans-serif",
              letterSpacing: "0.14em",
            }}
          >
            Comment
          </span>
          <textarea
            name="clientNote"
            required
            rows={4}
            placeholder="Ask a question or add context for the production team."
            className="mt-2 w-full resize-y border bg-[#eee7d7] px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[#0a0a0a] focus-visible:ring-offset-2 focus-visible:ring-offset-[#eee7d7]"
            style={{ borderColor: `${INK}33`, color: INK }}
          />
        </label>
        <button
          type="submit"
          className="w-full border px-5 py-3 text-sm font-bold uppercase"
          style={{
            borderColor: INK,
            color: INK,
            fontFamily: "var(--font-rajdhani), Rajdhani, sans-serif",
            letterSpacing: "0.14em",
          }}
        >
          Send comment
        </button>
      </form>
    </section>
  );
}

export default async function EstimateOptionsPage({ params, searchParams }: PageProps) {
  const { token } = await params;
  const resolvedSearchParams = (await searchParams) ?? {};
  const data = await getClientOptionsPageData(token);
  const error = approvalMessage(fieldValue(resolvedSearchParams, "error"));
  const { approvedScenario, revisedScenario, commentedScenario } =
    resolveClientOptionsScenarioMarkers({
      state: data.state,
      revisionParam: fieldValue(resolvedSearchParams, "revision"),
      commentParam: fieldValue(resolvedSearchParams, "comment"),
      scenarioParam: fieldValue(resolvedSearchParams, "scenario"),
      approvedScenarioKey: data.approvedScenarioKey,
      scenarios: data.scenarios,
    });

  const resolvedToken =
    data.kind === "canonical"
      ? await resolveEstimatePortalToken(token)
      : await resolveApprovalToken(token);
  const tenantExtras = resolvedToken
    ? await withTenant({ tenantId: resolvedToken.tenantId }, async () => {
        const [tenantConfig, brand] = await Promise.all([
          prisma.tenantConfig.findFirst({
            select: { showPoweredByOnPublicPages: true },
          }),
          getWorkspaceBrand(),
        ]);
        return { tenantConfig, brand };
      })
    : null;

  if (!data.estimate || data.state === "not_found" || data.state === "expired" || data.state === "closed") {
    return <EmptyState data={data} brand={tenantExtras?.brand} />;
  }

  const sentWithFrom =
    tenantExtras?.tenantConfig?.showPoweredByOnPublicPages === false ? null : "estimate";

  return (
    <PageFrame sentWithFrom={sentWithFrom}>
      <Header data={data} brand={tenantExtras?.brand} />

      {approvedScenario ? (
        <Notice tone="good">
          Approved. The selected option is locked, the production project exists, and the budget was
          seeded from the approved line items.
        </Notice>
      ) : null}

      {revisedScenario ? (
        <Notice tone="good">
          Revision request recorded. The estimate and its prior decision history remain intact.
        </Notice>
      ) : null}

      {commentedScenario ? (
        <Notice tone="good">
          Comment recorded for option {commentedScenario}. The estimate remains open for a decision.
        </Notice>
      ) : null}

      {error ? <Notice tone="warn">{error}</Notice> : null}

      <section className="mt-8 grid gap-5 lg:grid-cols-3">
        {data.scenarios.map((scenario) => (
          <ScenarioCard
            key={scenario.key}
            data={data}
            scenario={scenario}
            approved={approvedScenario === scenario.key}
            revisionRequested={revisedScenario === scenario.key}
          />
        ))}
      </section>

      <RevisionPanel data={data} />
      <CommentPanel data={data} />
    </PageFrame>
  );
}
