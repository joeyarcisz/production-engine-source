import Link from "next/link";
import { formatCents } from "@/lib/money";
import type { TodayItemKind, TodaysMoney } from "@/lib/todays-money";

const KIND_LABEL: Record<TodayItemKind, string> = {
  receipt: "Receipt",
  card: "Card",
  hot_cost: "Hot cost",
};

const ITEM_CAP = 6;

function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * Today's spend on the job and where the whole job is heading, so a
 * producer on set sees an overage while there is still a day left to
 * absorb it. Figures come from lib/todays-money.ts, which counts each
 * purchase once, the way the books do.
 */
export default function OnSetTodaysMoney({ money, projectId }: { money: TodaysMoney; projectId: string }) {
  const overDay = money.dayBudgetCents !== null && money.todayCents > money.dayBudgetCents;
  const shown = money.items.slice(0, ITEM_CAP);
  const hidden = money.items.length - shown.length;
  const budgetHref = `/app/production/projects/${projectId}?tab=budget&panel=build`;

  return (
    <section className="space-y-3 rounded-md border border-card-border bg-card p-4" aria-labelledby="todays-money-heading">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="todays-money-heading" className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel">
          Today&apos;s money
        </h2>
        {money.shootDay !== null && money.daysTotal > 0 ? (
          <span className="text-xs text-muted">
            Day {money.shootDay} of {money.daysTotal}
          </span>
        ) : null}
      </div>

      <p className="text-sm text-steel">
        <span className={`text-2xl tabular-nums ${overDay ? "text-red-300" : "text-chrome"}`}>{formatCents(money.todayCents)}</span>{" "}
        spent and logged today
        {money.dayBudgetCents !== null ? (
          <>
            {" "}
            against a {formatCents(money.dayBudgetCents)} day
            {overDay ? <span className="text-red-300"> ({formatCents(money.todayCents - money.dayBudgetCents)} over)</span> : null}
          </>
        ) : null}
        .
      </p>

      {shown.length === 0 ? (
        <p className="text-xs text-muted">Nothing snapped, charged or logged as a hot cost today yet.</p>
      ) : (
        <ul className="divide-y divide-card-border/60 text-sm">
          {shown.map((item, index) => (
            <li key={`${item.kind}-${index}`} className="flex items-baseline justify-between gap-3 py-1.5">
              <span className="min-w-0 text-steel">
                <span className="block truncate">
                  <span className="mr-2 text-[10px] uppercase tracking-widest text-muted">{KIND_LABEL[item.kind]}</span>
                  {item.label}
                </span>
                {item.unapproved ? <span className="block text-xs text-muted">Not approved yet</span> : null}
              </span>
              <span className="shrink-0 tabular-nums text-chrome">{formatCents(item.amountCents)}</span>
            </li>
          ))}
          {hidden > 0 ? <li className="py-1.5 text-xs text-muted">and {hidden} more</li> : null}
        </ul>
      )}

      <div
        className={`space-y-1 rounded-md border p-3 text-sm ${
          money.pace === "over" && !money.insufficientData ? "border-red-500/25 bg-red-500/[0.035]" : "border-card-border"
        }`}
      >
        <p className="text-steel">
          {formatCents(money.spentToDateCents)} spent
          {money.committedCents > 0 ? <> and {formatCents(money.committedCents)} still owed</> : null} on a{" "}
          {formatCents(money.budgetCents)} budget.
        </p>
        {money.insufficientData ? (
          <p className="text-xs text-muted">The pace shows once the first shoot day wraps.</p>
        ) : (
          <p className={money.pace === "over" ? "text-red-300" : money.pace === "under" ? "text-green-300" : "text-steel"}>
            {money.pace === "over" ? "Over pace" : money.pace === "under" ? "Under pace" : "On pace"}: at this rate the job
            finishes at {formatCents(money.projectedCents)}
            {money.variancePercent !== 0 ? (
              <>
                {" "}
                ({money.variancePercent > 0 ? "+" : ""}
                {money.variancePercent}%)
              </>
            ) : null}
            .
          </p>
        )}
        {money.overDepartments.length > 0 ? (
          <p className="text-xs text-red-300">
            Running over:{" "}
            {joinNames(money.overDepartments.map((d) => `${d.name} at ${d.percentOfEstimate}% of its budget`))}.
          </p>
        ) : null}
        <Link href={budgetHref} className="inline-block text-xs text-muted underline hover:text-steel">
          Open the burn report
        </Link>
      </div>
    </section>
  );
}
