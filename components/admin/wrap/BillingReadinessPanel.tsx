import { prisma } from "@/lib/prisma";
import type {
  BillingReadinessCategory,
  BillingReadinessCheck,
} from "@/lib/billing-readiness";
import RecheckBillingButton from "./RecheckBillingButton";

interface Props {
  projectId: string;
}

interface TrafficLightProps {
  status: "green" | "yellow" | "red" | "grey";
  label: string;
}

function TrafficLight({ status, label }: TrafficLightProps) {
  const dotClass =
    status === "green"
      ? "bg-[#3b654d]"
      : status === "yellow"
        ? "bg-[#8a6228]"
        : status === "red"
          ? "bg-red-300"
          : "bg-card-border";
  const textClass =
    status === "green"
      ? "text-[#3b654d]"
      : status === "yellow"
        ? "text-[#8a6228]"
        : status === "red"
          ? "text-red-300"
          : "text-muted";
  return (
    <div className="flex items-center gap-3">
      <span
        className={`inline-block h-4 w-4 rounded-full ${dotClass}`}
        aria-hidden
      />
      <span
        className={`font-[family-name:var(--font-heading)] text-lg uppercase tracking-widest ${textClass}`}
      >
        {label}
      </span>
    </div>
  );
}

const CATEGORY_CLASS = "bg-card-border text-chrome";

// One category label per BillingReadinessCategory value. Only four of these
// (scope, commitments, delivery, payroll) had a producer-facing rename
// requested; the rest are labeled here so none renders as a raw schema word.
const CATEGORY_LABELS: Record<BillingReadinessCategory, string> = {
  scope: "Scope",
  commitments: "Vendor costs",
  delivery: "Delivery",
  payroll: "Crew pay",
  paper: "Open issues",
  rights: "Rights",
  actualization: "Actuals",
  crew: "Crew bookings",
};

function statusChipClass(check: BillingReadinessCheck): string {
  if (check.passed) return "bg-[#3b654d]/12 text-[#3b654d]";
  if (check.blocking) return "bg-amber-500/20 text-amber-200";
  return "bg-[#8a6228]/12 text-[#8a6228]";
}

function statusChipLabel(check: BillingReadinessCheck): string {
  if (check.passed) return "Passed";
  if (check.blocking) return "Needs attention";
  return "Warning";
}

async function BillingReadinessPanelBody({ projectId }: Props) {
  const snapshot = await prisma.billingReadinessSnapshot.findFirst({
    where: { projectId, project: { status: { not: "archived" } } },
    orderBy: { runAt: "desc" },
    select: {
      id: true,
      ready: true,
      checksJson: true,
      runAt: true,
    },
  });

  const checks: BillingReadinessCheck[] = Array.isArray(snapshot?.checksJson)
    ? (snapshot.checksJson as unknown as BillingReadinessCheck[])
    : [];

  let lightStatus: "green" | "yellow" | "red" | "grey" = "grey";
  let headline = "Never run";

  if (snapshot) {
    if (snapshot.ready) {
      const warningCount = checks.filter(
        (c) => !c.passed && !c.blocking,
      ).length;
      if (warningCount > 0) {
        lightStatus = "yellow";
        headline = "Warnings";
      } else {
        lightStatus = "green";
        headline = "Ready to invoice";
      }
    } else {
      lightStatus = "yellow";
      headline = "Not ready yet";
    }
  }

  return (
    <div className="border border-card-border rounded-md p-4 bg-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
            Billing readiness
          </h3>
          <div className="mt-3">
            <TrafficLight status={lightStatus} label={headline} />
          </div>
          {snapshot ? (
            <p className="mt-2 text-xs text-muted">
              Last run {snapshot.runAt.toLocaleString()}
            </p>
          ) : (
            <p className="mt-2 text-xs text-muted">
              Click Re-check to run first assessment.
            </p>
          )}
        </div>
        <RecheckBillingButton projectId={projectId} />
      </div>

      {snapshot && checks.length > 0 ? (
        <div className="mt-4 flex flex-col gap-2">
          {checks.map((check) => (
            <div
              key={check.name}
              className="flex flex-wrap items-start justify-between gap-3 border border-card-border rounded p-3"
            >
              <div className="flex flex-col gap-1 min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="text-sm text-steel font-[family-name:var(--font-heading)] uppercase tracking-widest">
                    {check.name}
                  </p>
                  <span
                    className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded whitespace-nowrap ${CATEGORY_CLASS}`}
                  >
                    {CATEGORY_LABELS[check.category]}
                  </span>
                </div>
                <p className="text-xs text-chrome">{check.details}</p>
              </div>
              <span
                className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded whitespace-nowrap ${statusChipClass(check)}`}
              >
                {statusChipLabel(check)}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default async function BillingReadinessPanel(props: Props) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  return runPageInTenantScope(() => BillingReadinessPanelBody(props));
}
