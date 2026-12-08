/**
 * Intake Review Screen: spec section 9.
 *
 * Lands here after Create + Build Checklist (and reachable from the
 * brief detail page). Shows:
 *   - Completeness score with band breakdown
 *   - Open questions / risks / next steps from the parsed brief
 *   - Concrete checklist (missing fields + parsed unknowns)
 *   - "Open workspace" CTA to dive into the full scope-engine flow
 *
 * Server-rendered. Reads everything from the brief row + the parsed
 * JSON; no extra database round-trips beyond the single findUnique.
 */
import { prisma } from "@/lib/prisma";
import { notFound } from "next/navigation";
import Link from "next/link";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import {
  scoreBriefIntake,
  buildIntakeChecklist,
  buildMissingInfoReviewCategories,
} from "@/lib/intake-completeness";
import type { ParsedBrief } from "@/lib/parse-brief";

export const metadata = { title: "Brief review · Production Engine" };

async function IntakeReviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const brief = await prisma.brief.findFirst({
    where: { id },
  });
  if (!brief) notFound();

  const result = scoreBriefIntake(brief);
  const checklist = buildIntakeChecklist(brief);
  const categories = buildMissingInfoReviewCategories(brief);
  const parsed: ParsedBrief | null = brief.parsedBrief
    ? (brief.parsedBrief as unknown as ParsedBrief)
    : null;

  const scoreColor =
    result.score >= 75
      ? "text-emerald-700 border-emerald-600/40"
      : result.score >= 50
        ? "text-amber-700 border-amber-500/40"
        : "text-red-700 border-red-500/40";

  return (
    <AdminPaperPage width="wide">
      <header className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
            Brief Review
          </h1>
          <p className="text-xs text-muted mt-2">
            {brief.title}
            {brief.clientName ? ` · ${brief.clientName}` : ""}
          </p>
        </div>
        <Link
          href={`/app/project-engine/briefs/${brief.id}`}
          className="text-[10px] uppercase tracking-widest bg-steel text-black px-4 py-2 rounded font-[family-name:var(--font-heading)] hover:bg-white transition-colors"
        >
          Open workspace →
        </Link>
      </header>

      {/* Completeness card */}
      <section className="border border-card-border bg-card rounded-sm overflow-hidden">
        <div className="grid grid-cols-1 md:grid-cols-[200px_1fr]">
          <div
            className={`flex flex-col items-center justify-center p-6 border-b md:border-b-0 md:border-r border-card-border ${scoreColor.includes("border-") ? "" : ""}`}
          >
            <div
              className={`text-5xl font-[family-name:var(--font-heading)] font-bold ${scoreColor.split(" ")[0]}`}
            >
              {result.score}%
            </div>
            <div className="text-[10px] uppercase tracking-widest text-muted mt-1 font-[family-name:var(--font-heading)]">
              Brief completeness
            </div>
          </div>
          <div className="p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {result.bands.map((band) => (
                <div
                  key={band.key}
                  className="flex items-center gap-3 px-3 py-2 border border-card-border/50 rounded"
                >
                  <div className="w-12 text-right text-[11px] text-chrome tabular-nums">
                    {Math.round(band.weight * band.ratio)}/{band.weight}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[10px] uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
                      {band.label}
                    </div>
                    <div className="text-[10px] text-muted truncate">
                      {band.note}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Parsed AI summary: Open questions / Risks / Next steps */}
      {parsed && (
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <ParsedColumn
            title="Open questions"
            tone="amber"
            empty="No open questions flagged."
            items={parsed.unknowns}
          />
          <ParsedColumn
            title="Risks to flag"
            tone="red"
            empty="No risks flagged."
            items={parsed.risks}
          />
          <ParsedColumn
            title="Recommended next steps"
            tone="emerald"
            empty="No next steps yet."
            items={parsed.recommended_next_steps}
          />
        </section>
      )}

      <section className="border border-card-border bg-card rounded-sm">
        <header className="px-5 py-3 border-b border-card-border">
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Missing Info Review
          </h2>
          <p className="text-[10px] text-muted mt-1">
            Producer categories checked before quote, scope, or estimate work.
          </p>
        </header>
        <div className="p-5 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
          {categories.map((category) => (
            <div
              key={category.id}
              className="border border-card-border/50 rounded px-3 py-2 min-h-[96px]"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[10px] uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
                    {category.label}
                  </div>
                  <div className="text-[10px] text-muted mt-0.5">
                    {category.description}
                  </div>
                </div>
                <CategoryStatusBadge status={category.status} />
              </div>
              <p className="text-[10px] text-chrome mt-2 leading-relaxed">
                {category.note}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Checklist */}
      <section className="border border-card-border bg-card rounded-sm">
        <header className="px-5 py-3 border-b border-card-border flex items-center justify-between">
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Brief Checklist
          </h2>
          <span className="text-[10px] text-muted">
            {checklist.length} item{checklist.length === 1 ? "" : "s"}
          </span>
        </header>
        <div className="p-5">
          {checklist.length === 0 ? (
            <p className="text-sm text-muted">
              Nothing outstanding. The brief is complete enough to quote.
            </p>
          ) : (
            <ol className="space-y-2">
              {checklist.map((item) => (
                <li
                  key={item.id}
                  className="flex items-start gap-3 px-3 py-2 border border-card-border/50 rounded hover:bg-white/[0.02] transition-colors"
                >
                  <ChecklistBadge source={item.source} />
                  <span className="text-sm text-chrome">{item.label}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </section>

      {/* Brief snapshot */}
      <section className="border border-card-border bg-card rounded-sm">
        <header className="px-5 py-3 border-b border-card-border flex items-center justify-between">
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            What we have
          </h2>
          {brief.parsedBriefAt && (
            <span className="text-[10px] text-muted">
              Last parsed{" "}
              {new Date(brief.parsedBriefAt).toLocaleString("en-US", {
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
              })}
            </span>
          )}
        </header>
        <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-xs">
          <Snapshot label="Project type" value={brief.projectType} />
          <Snapshot label="Brief stage" value={brief.intakeStage} />
          <Snapshot label="Client" value={brief.clientName} />
          <Snapshot label="Agency" value={brief.agency} />
          <Snapshot
            label="Primary contact"
            value={brief.primaryContactName}
          />
          <Snapshot
            label="Contact email"
            value={brief.primaryContactEmail}
          />
          <Snapshot
            label="Schedule flexibility"
            value={brief.scheduleFlexibility}
          />
          <Snapshot
            label="Proposal due"
            value={fmtDate(brief.proposalDueDate)}
          />
          <Snapshot
            label="Shoot start"
            value={fmtDate(brief.targetStartDate)}
          />
          <Snapshot
            label="Shoot end"
            value={fmtDate(brief.targetEndDate)}
          />
          <Snapshot
            label="Delivery deadline"
            value={fmtDate(brief.deliveryDeadline)}
          />
          <Snapshot
            label="Budget"
            value={
              brief.budgetKnown
                ? brief.budgetRangeMinCents || brief.budgetRangeMaxCents
                  ? // PE seam (C2): columns are integer cents; render dollars.
                    `$${Math.round((brief.budgetRangeMinCents ?? 0) / 100).toLocaleString()} – $${Math.round((brief.budgetRangeMaxCents ?? 0) / 100).toLocaleString()}`
                  : "Known but unranged"
                : "Not yet shared"
            }
          />
        </div>
      </section>
    </AdminPaperPage>
  );
}

function fmtDate(d: Date | null): string | null {
  if (!d) return null;
  return new Date(d).toISOString().slice(0, 10);
}

function Snapshot({
  label,
  value,
}: {
  label: string;
  value: string | null | undefined;
}) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
        {label}
      </div>
      <div className="text-sm text-chrome mt-0.5">
        {value ? (
          String(value).replace(/_/g, " ")
        ) : (
          <span className="text-muted/60 italic"></span>
        )}
      </div>
    </div>
  );
}

function CategoryStatusBadge({
  status,
}: {
  status: "present" | "missing" | "needs_review";
}) {
  const config = {
    present: { label: "In", className: "bg-emerald-500/10 text-emerald-700" },
    missing: {
      label: "Missing",
      className: "bg-black/5 text-red-700 border border-red-700/40",
    },
    needs_review: {
      label: "Review",
      className: "bg-black/5 text-amber-700 border border-amber-700/40",
    },
  } as const;
  const item = config[status];
  return (
    <span
      className={`shrink-0 text-[9px] uppercase tracking-widest font-[family-name:var(--font-heading)] px-1.5 py-0.5 rounded ${item.className}`}
    >
      {item.label}
    </span>
  );
}

function ChecklistBadge({
  source,
}: {
  source: "completeness" | "parsed_unknown" | "next_step";
}) {
  const config = {
    completeness: {
      color: "bg-black/5 text-amber-700 border border-amber-700/40",
      label: "Gap",
    },
    parsed_unknown: {
      color: "bg-black/5 text-red-700 border border-red-700/40",
      label: "Ask",
    },
    next_step: { color: "bg-emerald-500/10 text-emerald-700", label: "Do" },
  } as const;
  const { color, label } = config[source];
  return (
    <span
      className={`shrink-0 text-[9px] uppercase tracking-widest font-[family-name:var(--font-heading)] px-1.5 py-0.5 rounded ${color}`}
    >
      {label}
    </span>
  );
}

function ParsedColumn({
  title,
  tone,
  empty,
  items,
}: {
  title: string;
  tone: "amber" | "red" | "emerald";
  empty: string;
  items: string[];
}) {
  const dotColor =
    tone === "red"
      ? "bg-red-400"
      : tone === "emerald"
        ? "bg-emerald-700"
        : "bg-amber-400";
  return (
    <div className="border border-card-border bg-card rounded-sm">
      <div className="px-4 py-2 border-b border-card-border text-[10px] uppercase tracking-widest text-white font-[family-name:var(--font-heading)] flex items-center justify-between">
        <span>{title}</span>
        {items.length > 0 && (
          <span className="text-chrome">{items.length}</span>
        )}
      </div>
      <div className="p-4">
        {items.length === 0 ? (
          <p className="text-[11px] text-muted/70 italic">{empty}</p>
        ) : (
          <ul className="space-y-1.5">
            {items.map((item, i) => (
              <li
                key={i}
                className="flex items-start gap-2 text-xs text-chrome"
              >
                <span
                  className={`mt-1.5 inline-block w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`}
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}


/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function IntakeReviewPageScoped(
  ...args: Parameters<typeof IntakeReviewPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => IntakeReviewPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
