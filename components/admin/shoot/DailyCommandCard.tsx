import { runPageInTenantScope } from "@/lib/page-tenant";
import { compileDailyCommandCard } from "@/lib/daily-command-card";

interface Props {
  projectId: string;
  dprId?: string;
}

async function DailyCommandCardInner({ projectId, dprId }: Props) {
  const result = await compileDailyCommandCard(projectId, dprId);

  return (
    <div className="border border-card-border rounded-md p-4 bg-card">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-[family-name:var(--font-heading)] text-steel text-sm uppercase tracking-widest">
            Shoot day
          </h3>
          <p className="text-xs text-muted mt-1">6 questions, answered</p>
        </div>
        {result.dprId && (
          <span className="text-[10px] uppercase tracking-widest text-muted">
            DPR linked
          </span>
        )}
      </div>

      <ul className="mt-4 flex flex-col">
        {result.answers.map((answer, idx) => (
          <li
            key={answer.key}
            className={`flex flex-col gap-1 py-3 ${idx > 0 ? "border-t border-card-border" : ""}`}
          >
            <p className="font-[family-name:var(--font-heading)] text-sm text-steel">
              {answer.question}
            </p>
            <p className="text-sm text-steel">{answer.answer}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}


// PE seam: this nested async RSC is rendered by a scoped page but
// AFTER the page body's runPageInTenantScope has unwound (React renders
// nested async server components in a later pass), so it must enter the
// tenant scope itself before its scoped Prisma reads.
export default async function DailyCommandCard(props: Props) {
  return runPageInTenantScope(() => DailyCommandCardInner(props));
}
