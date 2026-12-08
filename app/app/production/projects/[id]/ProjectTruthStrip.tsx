/**
 * The eight numbers a producer needs before they trust anything else on the
 * project page: what the shoot dates say, what the budget band says, how ready
 * the project is, how much of the risk is high-consequence, and when any of it
 * was last checked.
 *
 * A server component on purpose. Everything it renders is derived from one
 * audit object that the page already loads; keeping it on the server means the
 * audit itself never crosses into the client bundle. app/.../page.tsx renders
 * it and hands it to ProjectDetailClient as a node.
 *
 * Colours are calibrated for the cream canvas, not the dark one. The paper
 * scope in app/globals.css remaps the design tokens, so `text-muted` and
 * `bg-card` follow it, but literal Tailwind palette classes do not: a
 * `text-red-200` conflict flag would render as near-white on cream. The
 * negatives use the paper maroon from lib/paper-chip-colors.ts instead.
 */
import type { ProjectDetail } from "@/lib/production-types";
import { phaseLabel } from "@/lib/project-phase";
import type { ProjectCommandAudit } from "@/lib/production-intelligence/types";

function formatDate(iso: string | null | undefined) {
  if (!iso) return "Not set yet";
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function dateOnly(iso: string | null | undefined) {
  if (!iso) return null;
  return new Date(iso).toISOString().slice(0, 10);
}

function money(value: number | null | undefined) {
  if (value == null) return null;
  return `$${value.toLocaleString()}`;
}

function budgetRange(low: number | null, high: number | null) {
  if (low == null && high == null) return "Not set yet";
  if (low != null && high != null) return `${money(low)}-${money(high)}`;
  if (low != null) return `${money(low)}+`;
  return `Up to ${money(high)}`;
}

function riskClasses(riskLevel: string) {
  if (riskLevel === "Critical")
    return "border-[#7e2f2f]/45 text-[#7e2f2f] bg-[#7e2f2f]/12";
  if (riskLevel === "High")
    return "border-[#96522a]/40 text-[#96522a] bg-[#96522a]/12";
  if (riskLevel === "Medium")
    return "border-[#8a6228]/40 text-[#8a6228] bg-[#8a6228]/12";
  return "border-[#3b654d]/40 text-[#3b654d] bg-[#3b654d]/12";
}

function riskLabel(riskLevel: string) {
  return riskLevel === "Critical" ? "High consequence" : riskLevel;
}

function Field({
  label,
  value,
  flagged,
  strong,
}: {
  label: string;
  value: string;
  flagged?: boolean;
  strong?: boolean;
}) {
  return (
    <div
      className={`min-w-0 border-l pl-3 ${
        flagged ? "border-[#7e2f2f]" : "border-card-border"
      }`}
    >
      <div className="text-[9px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
        {label}
      </div>
      <div
        className={`mt-1 text-xs leading-snug ${
          flagged
            ? "text-[#7e2f2f] font-semibold"
            : strong
              ? "text-white"
              : "text-chrome"
        }`}
        title={value}
      >
        {value || "Not set yet"}
      </div>
    </div>
  );
}

export default function ProjectTruthStrip({
  project,
  audit,
  lastAuditAt,
}: {
  project: ProjectDetail;
  audit: ProjectCommandAudit;
  lastAuditAt?: string | null;
}) {
  const dateConflict = audit.accuracyIssues.some(
    (issue) => issue.category === "date_conflict",
  );
  const budgetConflict = audit.accuracyIssues.some(
    (issue) => issue.category === "budget_conflict",
  );
  const shootStart =
    project.scheduleDays[0]?.date ?? project.callSheets[0]?.shootDate ?? null;
  const shootEnd =
    project.scheduleDays[project.scheduleDays.length - 1]?.date ??
    project.callSheets[project.callSheets.length - 1]?.shootDate ??
    null;
  const shootRange =
    shootStart && shootEnd
      ? dateOnly(shootStart) === dateOnly(shootEnd)
        ? formatDate(shootStart)
        : `${formatDate(shootStart)} - ${formatDate(shootEnd)}`
      : "Not set yet";
  const highConsequenceItems = audit.blockers.filter(
    (blocker) => blocker.severity === "critical",
  ).length;
  const nextDecision = audit.decisions[0]?.title ?? "None open";

  return (
    // Sized by the card, not the window: beside the app nav and the binder
    // tabs the card is far narrower than the viewport, so viewport
    // breakpoints laid eight figures across a ~700px column.
    <section className="@container border border-card-border bg-card">
      <div className="grid gap-3 p-4 @4xl:grid-cols-[1.4fr_2.1fr] @4xl:items-center">
        <div className="min-w-0">
          <div className="text-[9px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
            Where It Stands
          </div>
          <h2 className="mt-1 truncate text-sm font-semibold uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            {project.title || "Not set yet"}
          </h2>
          {/*
            Each slash leads the item after it, inside a 0.75rem slot (a
            0.25rem glyph box plus 0.5rem margin) that the row pulls left by
            0.75rem, with the old 0.5rem gap on the slash's other side.
            The first item on every line therefore starts with its slash in
            the clipped margin, so a wrapped line never begins or ends on a
            dangling separator.
          */}
          <div className="mt-2 overflow-hidden text-[11px] text-chrome">
            <div className="-ml-3 flex flex-wrap gap-x-2 gap-y-2">
              {[
                `Client: ${project.clientName || "Not set yet"}`,
                `Type: ${project.projectType || "Not set yet"}`,
                `Phase: ${phaseLabel(project.phase)}`,
              ].map((item) => (
                <span
                  key={item}
                  className="before:mr-2 before:inline-block before:w-1 before:text-center before:text-muted before:content-['/']"
                >
                  {item}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="@container min-w-0">
          <div className="grid grid-cols-2 gap-3 @md:grid-cols-4 @5xl:grid-cols-8">
            <Field label="Shoot" value={shootRange} flagged={dateConflict} />
            <Field
              label="Project"
              value={`${formatDate(project.startDate)} - ${formatDate(project.endDate)}`}
              flagged={dateConflict}
            />
            <Field
              label="Budget"
              value={budgetRange(project.budgetLow, project.budgetHigh)}
              flagged={budgetConflict}
            />
            <div className="min-w-0 border-l border-card-border pl-3">
              <div className="text-[9px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                Ready
              </div>
              <div className="mt-1 text-xs font-semibold text-white">
                {audit.readiness.overallScore}%
              </div>
            </div>
            <div className="min-w-0 border-l border-card-border pl-3">
              <div className="text-[9px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                Risk
              </div>
              <span
                className={`mt-1 inline-flex max-w-full border px-2 py-0.5 text-[10px] uppercase tracking-widest ${riskClasses(audit.readiness.riskLevel)}`}
              >
                {riskLabel(audit.readiness.riskLevel)}
              </span>
            </div>
            <Field
              label="Serious Problems"
              value={String(highConsequenceItems)}
              flagged={highConsequenceItems > 0}
              strong
            />
            {/*
            Strong, not flagged. An open decision is the normal state of a
            live project, so the alarm ink is reserved for the two fields that
            mean something is actually wrong: a date or budget the audit found
            contradicting itself, and blockers it rated high-consequence.
          */}
            <Field
              label="Next Decision"
              value={nextDecision}
              strong={audit.decisions.length > 0}
            />
            <Field
              label="Last Check"
              value={
                lastAuditAt
                  ? formatDate(lastAuditAt)
                  : formatDate(audit.generatedAt)
              }
            />
          </div>
        </div>
      </div>
    </section>
  );
}
