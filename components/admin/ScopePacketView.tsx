"use client";

import Link from "next/link";
import { EmptyState } from "@/components/app/EmptyState";
import DeliverableMatrixTable from "./DeliverableMatrixTable";
import type { ScopePacketToolInput } from "@/lib/scope-engine-types";

export interface ScopePacketScenarioAction {
  label: string;
  estimateId: string | null;
  estimateNumber: string | null;
  total: number | null;
  pending: boolean;
  disabled?: boolean;
  onGenerate?: () => void;
}

function severityRank(severity: string) {
  if (severity === "high") return 0;
  if (severity === "medium") return 1;
  return 2;
}

function confidenceCopy(confidence: string) {
  if (confidence === "high") return "Strong enough to price";
  if (confidence === "low") return "Needs producer confirmation";
  return "Moderate, watch assumptions";
}

function DetailSection({
  title,
  summary,
  children,
  defaultOpen = false,
}: {
  title: string;
  summary: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <details
      open={defaultOpen}
      className="group border border-card-border bg-card"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-4 py-3 transition-colors hover:bg-white/[0.03]">
        <span>
          <span className="block font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel">
            {title}
          </span>
          <span className="mt-0.5 block text-xs text-muted">{summary}</span>
        </span>
        <span className="text-sm text-muted transition-transform group-open:rotate-45">
          +
        </span>
      </summary>
      <div className="border-t border-card-border px-4 py-4 text-sm text-chrome">
        {children}
      </div>
    </details>
  );
}

function actionText(action: ScopePacketScenarioAction | undefined) {
  if (!action) return null;
  if (action.pending) return "Generating...";
  if (action.estimateId) return "Open estimate";
  return "Generate estimate";
}

function BidArchitectureRow({
  scenario,
  action,
}: {
  scenario: ScopePacketToolInput["bidScenarios"][number];
  action?: ScopePacketScenarioAction;
}) {
  const body = (
    <>
      <span className="font-[family-name:var(--font-heading)] text-sm text-steel">
        {scenario.label}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-white">{scenario.title}</p>
        {scenario.description && (
          <p className="mt-1 line-clamp-2 text-xs text-muted">
            {scenario.description}
          </p>
        )}
        {action?.estimateId && (
          <p className="mt-1 text-[10px] uppercase tracking-widest text-muted">
            {action.total
              ? `$${action.total.toLocaleString()}`
              : "Estimate ready"}
            {action.estimateNumber ? ` / ${action.estimateNumber}` : ""}
          </p>
        )}
      </div>
      {action && (
        <span className="shrink-0 pt-0.5 font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-widest text-steel opacity-75 transition-opacity group-hover:opacity-100">
          {actionText(action)}
        </span>
      )}
    </>
  );

  const rowClass =
    "group flex w-full items-start gap-3 border-b border-card-border/70 pb-2 text-left transition-colors last:border-b-0 last:pb-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-steel";

  if (!action) {
    return <div className={rowClass}>{body}</div>;
  }

  if (action.estimateId) {
    return (
      <Link
        href={`/app/estimates/${action.estimateId}`}
        className={`${rowClass} hover:border-steel hover:bg-white/[0.03]`}
      >
        {body}
      </Link>
    );
  }

  return (
    <button
      type="button"
      onClick={action.onGenerate}
      disabled={action.pending || action.disabled || !action.onGenerate}
      className={`${rowClass} cursor-pointer hover:border-steel hover:bg-white/[0.03] disabled:cursor-wait disabled:opacity-60`}
    >
      {body}
    </button>
  );
}

export default function ScopePacketView({
  packet,
  scenarioActions = [],
}: {
  packet: ScopePacketToolInput;
  scenarioActions?: ScopePacketScenarioAction[];
}) {
  const topRisks = [...packet.risks]
    .sort((a, b) => severityRank(a.severity) - severityRank(b.severity))
    .slice(0, 3);
  const topAssumptions = packet.assumptions.slice(0, 3);
  const topExclusions = packet.exclusions.slice(0, 3);
  const deliverableCount = packet.deliverableMatrix.rows.length;
  const actionByLabel = new Map(
    scenarioActions.map((action) => [action.label.toUpperCase(), action]),
  );

  return (
    <div className="space-y-4">
      <section className="border border-card-border bg-card p-4">
        <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
          Job type
        </p>
        <p className="mt-2 max-w-4xl text-sm leading-relaxed text-chrome">
          {packet.summary}
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            ["Production path", packet.projectType || "Unclassified"],
            ["Shoot shape", `${packet.shootDays || 0} day${packet.shootDays === 1 ? "" : "s"}`],
            ["Market", packet.market || "Not set"],
            ["Estimate posture", confidenceCopy(packet.confidence)],
          ].map(([label, value]) => (
            <div key={label} className="border-l border-steel/25 pl-3">
              <p className="font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-widest text-muted">
                {label}
              </p>
              <p className="mt-1 text-sm text-steel">{value}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="grid grid-cols-1 gap-3 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="border border-card-border bg-card p-4">
          <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel">
            Notes
          </p>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            <div>
              <p className="text-[10px] uppercase tracking-widest text-muted">
                Most important risks
              </p>
              {topRisks.length === 0 ? (
                <div className="mt-2">
                  <EmptyState
                    title="No critical risks flagged."
                    detail="Risks are read out of the brief when the packet is built: a permit that may not clear, a location with no power, a delivery date ahead of the edit. Nothing in this brief tripped one. If you know of a risk the read missed, write it into Scope correction and revise the scope."
                  />
                </div>
              ) : (
                <ul className="mt-2 space-y-2">
                  {topRisks.map((risk, index) => (
                    <li key={`${risk.text}-${index}`} className="text-sm text-chrome">
                      <span className="mr-2 text-[9px] uppercase tracking-widest text-amber-200">
                        {risk.severity}
                      </span>
                      {risk.text}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-widest text-muted">
                Assumptions to protect
              </p>
              {topAssumptions.length === 0 ? (
                <div className="mt-2">
                  <EmptyState
                    title="No major assumptions declared."
                    detail="Assumptions are what the price depends on: one shoot day, client-supplied talent, two rounds of revision. The packet writes them from the brief, and they carry into the estimate and the proposal. Add the ones you are pricing against in Scope correction, then revise the scope."
                  />
                </div>
              ) : (
                <ul className="mt-2 space-y-2">
                  {topAssumptions.map((item, index) => (
                    <li key={`${item.text}-${index}`} className="text-sm text-chrome">
                      {item.text}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-widest text-muted">
                Limits
              </p>
              {topExclusions.length === 0 ? (
                <div className="mt-2">
                  <EmptyState
                    title="No exclusions declared."
                    detail="An exclusion is the work this price does not cover: music licensing, travel, a second round of casting. With none declared, everything the brief mentions reads as included, which is where scope creep starts. Name them in Scope correction and revise the scope."
                  />
                </div>
              ) : (
                <ul className="mt-2 space-y-2">
                  {topExclusions.map((item, index) => (
                    <li key={`${item.text}-${index}`} className="text-sm text-chrome">
                      {item.text}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>

        <div className="border border-card-border bg-card p-4">
          <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel">
            Bid architecture
          </p>
          <div className="mt-3 space-y-2">
            {packet.bidScenarios.length === 0 ? (
              <EmptyState
                title="No scenarios generated."
                detail="Bid architecture is the same job priced at three levels of ambition, and each one can become an estimate from this panel. The three are written when the brief breakdown is generated, so regenerate the packet from the Scope tab to get them."
              />
            ) : (
              packet.bidScenarios.slice(0, 3).map((scenario) => (
                <BidArchitectureRow
                  key={scenario.label}
                  scenario={scenario}
                  action={actionByLabel.get(scenario.label.toUpperCase())}
                />
              ))
            )}
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <DetailSection
          title="Deliverable matrix"
          summary={`${deliverableCount} deliverable row${deliverableCount === 1 ? "" : "s"} hidden until needed`}
        >
          <DeliverableMatrixTable rows={packet.deliverableMatrix.rows} />
        </DetailSection>

        <DetailSection
          title="Full assumptions, exclusions, and risks"
          summary={`${packet.assumptions.length + packet.exclusions.length + packet.risks.length} secondary intelligence points compressed`}
        >
          <div className="grid gap-4">
            <div>
              <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
                Assumptions
              </p>
              {packet.assumptions.length === 0 ? (
                <div className="mt-2">
                  <EmptyState
                    title="No assumptions declared."
                    detail="This is the full list behind the three shown in Notes above. It is written when the packet is generated, so it fills in from the brief and from anything you add in Scope correction."
                  />
                </div>
              ) : (
                <ul className="mt-2 space-y-1.5">
                  {packet.assumptions.map((a, i) => (
                    <li key={i}>{a.text}</li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
                Exclusions
              </p>
              {packet.exclusions.length === 0 ? (
                <div className="mt-2">
                  <EmptyState
                    title="No explicit exclusions."
                    detail="This is the full list behind Limits in Notes above. It is written when the packet is generated, so it fills in from the brief and from anything you add in Scope correction."
                  />
                </div>
              ) : (
                <ul className="mt-2 space-y-1.5">
                  {packet.exclusions.map((e, i) => (
                    <li key={i}>{e.text}</li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
                Risks
              </p>
              {packet.risks.length === 0 ? (
                <div className="mt-2">
                  <EmptyState
                    title="No risks flagged."
                    detail="This is the full list behind Most important risks in Notes above, with the mitigation for each. It is written when the packet is generated, so it fills in from the brief and from anything you add in Scope correction."
                  />
                </div>
              ) : (
                <ul className="mt-2 space-y-2">
                  {packet.risks.map((r, i) => (
                    <li key={i}>
                      <span className="mr-2 text-[10px] uppercase tracking-widest text-muted">
                        {r.severity}
                      </span>
                      <span>{r.text}</span>
                      {r.mitigation && (
                        <div className="mt-1 text-xs text-muted">
                          Mitigation: {r.mitigation}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </DetailSection>
      </div>
    </div>
  );
}
