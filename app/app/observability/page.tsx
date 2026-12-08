import Link from "next/link";
import type { ReactNode } from "react";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { requirePlatformOwner } from "@/lib/platform/guard";
import { getPageTenant } from "@/lib/app-auth";
import { withTenant } from "@/lib/tenant-context";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { formatCentsOrPlaceholder } from "@/lib/money";

const POSTHOG_HOST = process.env.POSTHOG_HOST ?? "https://us.i.posthog.com";
const POSTHOG_DASHBOARD_URL = POSTHOG_HOST.replace(
  /^https:\/\/([a-z]+)\.i\.posthog\.com/,
  "https://$1.posthog.com",
);
const POSTHOG_PROJECT_ID =
  process.env.POSTHOG_PROJECT_ID ?? process.env.NEXT_PUBLIC_POSTHOG_PROJECT_ID;
const POSTHOG_PROJECT_URL = POSTHOG_PROJECT_ID
  ? `${POSTHOG_DASHBOARD_URL}/project/${POSTHOG_PROJECT_ID}`
  : POSTHOG_DASHBOARD_URL;

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Observability · Production Engine",
  robots: { index: false, follow: false },
};

export default async function ObservabilityPage() {
  await requirePlatformOwner();
  const page = await getPageTenant();
  if (!page) notFound();
  return withTenant(page.ctx, async () => {
    const posthogServerKeyConfigured = Boolean(process.env.POSTHOG_API_KEY);
    const posthogClientKeyConfigured = Boolean(
      process.env.NEXT_PUBLIC_POSTHOG_KEY,
    );
    const posthogHostConfigured = Boolean(process.env.NEXT_PUBLIC_POSTHOG_HOST);
    const allWired =
      posthogServerKeyConfigured &&
      posthogClientKeyConfigured &&
      posthogHostConfigured;

    const now = new Date();
    const last30 = daysAgo(now, 30);
    const last90 = daysAgo(now, 90);

    const [
      briefs90,
      estimates90,
      sentOrClientFacing90,
      accepted90,
      draftEstimates,
      assistantRunStats30,
      assistantMessageStats30,
      recentAssistantRuns,
    ] = await Promise.all([
      prisma.brief.count({ where: { createdAt: { gte: last90 } } }),
      prisma.estimate.count({ where: { createdAt: { gte: last90 } } }),
      prisma.estimate.count({
        where: {
          createdAt: { gte: last90 },
          status: { in: ["SENT", "ACCEPTED", "REVISION_REQUESTED"] },
        },
      }),
      prisma.estimate.count({
        where: { createdAt: { gte: last90 }, status: "ACCEPTED" },
      }),
      prisma.estimate.findMany({
        where: { createdAt: { gte: last90 }, status: "DRAFT" },
        orderBy: { updatedAt: "desc" },
        take: 8,
        select: {
          id: true,
          estimateNumber: true,
          title: true,
          totalCents: true,
          updatedAt: true,
          contact: { select: { name: true, company: true } },
        },
      }),
      prisma.assistantRun.aggregate({
        where: { createdAt: { gte: last30 } },
        _count: { _all: true },
        _avg: { latencyMs: true, tokensIn: true, tokensOut: true },
      }),
      prisma.assistantMessage.aggregate({
        where: { createdAt: { gte: last30 }, role: "assistant" },
        _count: { _all: true },
        _avg: { latencyMs: true, tokensIn: true, tokensOut: true },
      }),
      prisma.assistantRun.findMany({
        where: { createdAt: { gte: last30 } },
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          id: true,
          decisionMode: true,
          projectId: true,
          latencyMs: true,
          tokensIn: true,
          tokensOut: true,
          createdAt: true,
          project: { select: { name: true } },
        },
      }),
    ]);

    const generatedToSent = percent(sentOrClientFacing90, estimates90);
    const sentToAccepted = percent(accepted90, sentOrClientFacing90);
    const llmRuns30 =
      assistantRunStats30._count._all + assistantMessageStats30._count._all;
    const avgLlmLatencyMs = avg([
      assistantRunStats30._avg.latencyMs,
      assistantMessageStats30._avg.latencyMs,
    ]);
    const avgLlmTokens =
      avg([
        sumNullable(
          assistantRunStats30._avg.tokensIn,
          assistantRunStats30._avg.tokensOut,
        ),
        sumNullable(
          assistantMessageStats30._avg.tokensIn,
          assistantMessageStats30._avg.tokensOut,
        ),
      ]) ?? null;

    return (
      <AdminPaperPage width="wide" className="space-y-10">
          <section className="space-y-3">
            <div className="text-xs font-[family-name:var(--font-heading)] uppercase tracking-[0.18em] text-muted">
              Product observability
            </div>
            <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
              <div>
                <h1 className="font-[family-name:var(--font-heading)] text-3xl font-bold uppercase tracking-wide text-white">
                  What needs action now
                </h1>
                <p className="mt-2 max-w-3xl text-sm leading-relaxed text-chrome">
                  Live admin counts plus PostHog investigation links. The
                  primary operating question is whether briefs and generated
                  estimates are turning into sent work, accepted work, and
                  useful AI visibility.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <ExternalLink href={`${POSTHOG_PROJECT_URL}/activity`}>
                  PostHog activity
                </ExternalLink>
                <ExternalLink href={`${POSTHOG_PROJECT_URL}/llm-analytics`}>
                  LLM analytics
                </ExternalLink>
              </div>
            </div>
          </section>

          <section className="grid gap-4 md:grid-cols-4">
            <Metric label="Briefs, 90d" value={briefs90} />
            <Metric label="Generated estimates, 90d" value={estimates90} />
            <Metric
              label="Sent/generated"
              value={generatedToSent}
              intent="warn"
            />
            <Metric label="Accepted/sent" value={sentToAccepted} />
          </section>

          <section className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.65fr)]">
            <div className="space-y-4">
              <SectionHeader
                eyebrow="Revenue bottleneck"
                title="Drafts are the queue"
                body="The audit showed generated estimates outpacing sent estimates. This list is the immediate operating surface: send it, revise it, or kill it."
              />
              <div className="overflow-hidden border border-card-border bg-card">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-card-border text-[10px] uppercase tracking-widest text-muted">
                    <tr>
                      <th className="px-4 py-3 font-normal">Estimate</th>
                      <th className="px-4 py-3 font-normal">Contact</th>
                      <th className="px-4 py-3 text-right font-normal">
                        Total
                      </th>
                      <th className="px-4 py-3 text-right font-normal">
                        Updated
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {draftEstimates.length === 0 ? (
                      <tr>
                        <td className="px-4 py-5 text-chrome" colSpan={4}>
                          No draft estimates from the last 90 days. The funnel
                          leak is not sitting in the current draft queue.
                        </td>
                      </tr>
                    ) : (
                      draftEstimates.map((estimate) => (
                        <tr
                          key={estimate.id}
                          className="border-b border-card-border last:border-0"
                        >
                          <td className="px-4 py-3">
                            <Link
                              href={`/app/estimates/${estimate.id}`}
                              className="font-mono text-xs text-white hover:text-steel"
                            >
                              {estimate.estimateNumber}
                            </Link>
                            <div className="mt-1 text-xs text-chrome">
                              {estimate.title}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs text-chrome">
                            {estimate.contact?.name ?? "No contact"}
                            {estimate.contact?.company
                              ? ` · ${estimate.contact.company}`
                              : ""}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-white">
                            {formatCurrency(estimate.totalCents)}
                          </td>
                          <td className="px-4 py-3 text-right text-xs text-muted">
                            {formatDate(estimate.updatedAt)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-4">
              <SectionHeader
                eyebrow="Next move"
                title="Raise sent/generated"
                body="Anything below 25% means the business is doing estimating work without enough client-facing sales motion."
              />
              <div className="border border-card-border bg-card p-4 text-sm text-chrome">
                <p className="text-white">
                  I recommend working the draft queue before generating more
                  estimates.
                </p>
                <ol className="mt-4 space-y-3 text-sm">
                  <li>1. Send the best ready draft today.</li>
                  <li>2. Revise weak drafts into client-safe offers.</li>
                  <li>
                    3. Delete nothing here; close out stale drafts manually in
                    the estimate record.
                  </li>
                </ol>
                <Link
                  href="/app/estimates"
                  className="mt-5 inline-flex text-xs font-[family-name:var(--font-heading)] uppercase tracking-widest text-steel hover:text-white"
                >
                  Open estimates
                </Link>
              </div>
            </div>
          </section>

          <section className="grid gap-6 lg:grid-cols-2">
            <div className="space-y-4">
              <SectionHeader
                eyebrow="LLM visibility"
                title="Assistant cost and reliability"
                body="PostHog now receives manual $ai_generation events from the main Production Engine assistant routes. Local admin rows below show whether those routes are actually being used."
              />
              <div className="grid gap-3 sm:grid-cols-3">
                <Metric label="Local AI rows, 30d" value={llmRuns30} />
                <Metric
                  label="Avg latency"
                  value={
                    avgLlmLatencyMs == null
                      ? "n/a"
                      : `${Math.round(avgLlmLatencyMs)}ms`
                  }
                />
                <Metric
                  label="Avg tokens"
                  value={
                    avgLlmTokens == null ? "n/a" : Math.round(avgLlmTokens)
                  }
                />
              </div>
              <div className="border border-card-border bg-card">
                {recentAssistantRuns.length === 0 ? (
                  <div className="px-4 py-5 text-sm text-chrome">
                    No AssistantRun rows in the last 30 days. Use the Assistant
                    Producer or Bids before expecting PostHog LLM
                    traces.
                  </div>
                ) : (
                  recentAssistantRuns.map((run) => (
                    <div
                      key={run.id}
                      className="flex items-center justify-between gap-4 border-b border-card-border px-4 py-3 last:border-0"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm text-white">
                          {run.decisionMode}
                        </div>
                        <div className="truncate text-xs text-muted">
                          {run.project.name}
                        </div>
                      </div>
                      <div className="shrink-0 text-right text-xs font-mono text-chrome">
                        <div>
                          {run.latencyMs == null ? "n/a" : `${run.latencyMs}ms`}
                        </div>
                        <div>{formatDate(run.createdAt)}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="space-y-4">
              <SectionHeader
                eyebrow="Public traffic"
                title="Traffic without attribution is wasted"
                body="The audit found real public traffic from direct, Google, Instagram, rentals, ChatGPT, Facebook, and X, but almost no UTM discipline."
              />
              <div className="border border-card-border bg-card">
                <ActionRow
                  label="UTM discipline"
                  detail="Use tagged links for Instagram, Facebook, X, email, and outbound ChatGPT shares. Goal: campaign present on every intentional distribution link."
                  href={`${POSTHOG_PROJECT_URL}/insights`}
                />
                <ActionRow
                  label="Marketing funnel dashboard"
                  detail="Track public pageview -> discovery_started -> discovery_submitted -> booking_cta_clicked -> call_booked."
                  href={`${POSTHOG_PROJECT_URL}/dashboards`}
                  last
                />
              </div>
            </div>
          </section>

          <section className="grid gap-6 lg:grid-cols-2">
            <div className="space-y-4">
              <SectionHeader
                eyebrow="Error tracking"
                title="PostHog issue ownership"
                body="The audit found the top active issue unassigned with no grouping or assignment rules. That has to be handled inside PostHog."
              />
              <div className="border border-card-border bg-card">
                <ActionRow
                  label="Top issue"
                  detail="Open the highest-volume active issue and assign an owner before it becomes background noise."
                  href={`${POSTHOG_PROJECT_URL}/error_tracking`}
                />
                <ActionRow
                  label="Assignment rule"
                  detail="Route posthog-node ingestion/runtime errors to the owner who can inspect Vercel logs and PostHog SDK behavior."
                  href={`${POSTHOG_PROJECT_URL}/error_tracking`}
                />
                <ActionRow
                  label="Grouping rule"
                  detail="Prevent noisy response-pipe failures from burying distinct production defects."
                  href={`${POSTHOG_PROJECT_URL}/error_tracking/settings`}
                  last
                />
              </div>
            </div>

            <div className="space-y-4">
              <SectionHeader
                eyebrow="Wiring"
                title="Capture status"
                body="Configuration is necessary, but not sufficient. If all rows are connected, the next proof is live activity in PostHog."
              />
              <div className="border border-card-border bg-card">
                <StatusRow
                  label="PostHog client SDK"
                  ok={posthogClientKeyConfigured}
                  hint="NEXT_PUBLIC_POSTHOG_KEY"
                />
                <StatusRow
                  label="PostHog server SDK"
                  ok={posthogServerKeyConfigured}
                  hint="POSTHOG_API_KEY"
                />
                <StatusRow
                  label="PostHog host"
                  ok={posthogHostConfigured}
                  hint="NEXT_PUBLIC_POSTHOG_HOST"
                  last
                />
              </div>
              {!allWired && (
                <div className="border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-sm text-amber-300">
                  PostHog is partially configured. Fix missing env vars before
                  trusting any funnel, replay, error, or LLM readout.
                </div>
              )}
            </div>
          </section>
      </AdminPaperPage>
    );
  });
}

function daysAgo(now: Date, days: number): Date {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

function percent(numerator: number, denominator: number): string {
  if (denominator <= 0) return "n/a";
  return `${Math.round((numerator / denominator) * 100)}%`;
}

function avg(values: Array<number | null | undefined>): number | null {
  const valid = values.filter(
    (value): value is number => typeof value === "number",
  );
  if (valid.length === 0) return null;
  return valid.reduce((sum, value) => sum + value, 0) / valid.length;
}

function sumNullable(
  a: number | null | undefined,
  b: number | null | undefined,
): number | null {
  if (typeof a !== "number" && typeof b !== "number") return null;
  return (a ?? 0) + (b ?? 0);
}

// Sole caller feeds Estimate.totalCents, which is integer cents.
function formatCurrency(cents: number | null): string {
  return formatCentsOrPlaceholder(cents, "n/a");
}

function formatDate(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
  }).format(date);
}

function Metric({
  label,
  value,
  intent,
}: {
  label: string;
  value: string | number;
  intent?: "warn";
}) {
  return (
    <div className="border border-card-border bg-card px-4 py-4">
      <div className="text-[10px] font-[family-name:var(--font-heading)] uppercase tracking-[0.16em] text-muted">
        {label}
      </div>
      <div
        className={`mt-2 font-[family-name:var(--font-heading)] text-3xl font-bold ${
          intent === "warn" ? "text-amber-300" : "text-white"
        }`}
      >
        {value}
      </div>
    </div>
  );
}

function SectionHeader({
  eyebrow,
  title,
  body,
}: {
  eyebrow: string;
  title: string;
  body: string;
}) {
  return (
    <div>
      <div className="text-[10px] font-[family-name:var(--font-heading)] uppercase tracking-[0.18em] text-muted">
        {eyebrow}
      </div>
      <h2 className="mt-1 font-[family-name:var(--font-heading)] text-xl font-bold uppercase tracking-wide text-white">
        {title}
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-chrome">{body}</p>
    </div>
  );
}

function StatusRow({
  label,
  ok,
  hint,
  last,
}: {
  label: string;
  ok: boolean;
  hint: string;
  last?: boolean;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-4 px-4 py-3 ${
        last ? "" : "border-b border-card-border"
      }`}
    >
      <div>
        <div className="text-sm text-steel">{label}</div>
        <div className="mt-0.5 font-mono text-xs text-muted">{hint}</div>
      </div>
      <span
        className={`shrink-0 border px-2 py-1 text-[10px] font-[family-name:var(--font-heading)] uppercase tracking-widest ${
          ok
            ? "border-green-500/40 bg-green-500/5 text-green-400"
            : "border-red-500/40 bg-red-500/5 text-red-400"
        }`}
      >
        {ok ? "Connected" : "Missing"}
      </span>
    </div>
  );
}

function ActionRow({
  label,
  detail,
  href,
  local,
  last,
}: {
  label: string;
  detail: string;
  href: string;
  local?: boolean;
  last?: boolean;
}) {
  const className = `block px-4 py-3 hover:bg-black/40 ${
    last ? "" : "border-b border-card-border"
  }`;
  const content = (
    <>
      <div className="text-sm text-white">{label}</div>
      <div className="mt-1 text-sm leading-relaxed text-chrome">{detail}</div>
    </>
  );

  if (local) {
    return (
      <Link href={href} className={className}>
        {content}
      </Link>
    );
  }

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
    >
      {content}
    </a>
  );
}

function ExternalLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="border border-card-border px-3 py-2 text-xs font-[family-name:var(--font-heading)] uppercase tracking-widest text-steel hover:border-steel hover:text-white"
    >
      {children}
    </a>
  );
}
