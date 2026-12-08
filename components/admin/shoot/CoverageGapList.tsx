import { runPageInTenantScope } from "@/lib/page-tenant";
import { prisma } from "@/lib/prisma";
import Link from "next/link";
import {
  COVERAGE_PRIORITIES,
  computeCoverageGaps,
  summarizeCoverageGaps,
  type CoverageGap,
  type CoveragePriority,
} from "@/lib/coverage-gap";

interface Props {
  shotListId: string;
}

const PRIORITY_LABELS: Record<CoveragePriority, string> = {
  must_have: "Must have",
  legally_required: "Legally required",
  editorial: "Editorial",
  alternate: "Alternate",
  vanity: "Vanity",
};

const PRIORITY_CHIP: Record<CoveragePriority, string> = {
  must_have: "bg-red-500/20 text-red-300",
  legally_required: "bg-red-500/20 text-red-300",
  editorial: "bg-[#8a6228]/12 text-[#8a6228]",
  alternate: "bg-card-border text-chrome",
  vanity: "bg-card-border text-chrome",
};

const PRIORITY_TEXT: Record<CoveragePriority, string> = {
  must_have: "text-red-300",
  legally_required: "text-red-300",
  editorial: "text-[#8a6228]",
  alternate: "text-chrome",
  vanity: "text-chrome",
};

async function CoverageGapListInner({ shotListId }: Props) {
  const shotList = await prisma.shotList.findFirst({
    where: { id: shotListId },
    include: {
      shots: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
    },
  });

  if (!shotList) return null;

  const plannedShots = shotList.shots.map((s) => ({
    id: s.id,
    description: s.description,
    priority: null,
  }));
  const capturedShotIds = new Set(
    shotList.shots.filter((s) => s.completed).map((s) => s.id),
  );
  const gaps = computeCoverageGaps({ plannedShots, capturedShotIds });
  const summary = summarizeCoverageGaps(gaps);

  return (
    <div className="border border-card-border rounded-md p-4 bg-card">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-[family-name:var(--font-heading)] text-steel text-sm uppercase tracking-widest">
          Coverage gaps
        </h3>
        <span className="text-[10px] uppercase tracking-widest text-muted">
          {gaps.length} of {shotList.shots.length} shots remaining
        </span>
      </div>

      <Link
        href={`/app/production/projects/${shotList.projectId}/shotlists/${shotList.id}`}
        className="mt-2 inline-flex min-h-[44px] items-center text-xs text-steel underline underline-offset-4 hover:text-muted"
      >
        {shotList.title}
      </Link>

      {shotList.shots.length === 0 ? (
        <p className="mt-3 text-xs text-muted">No shots planned in this list.</p>
      ) : gaps.length === 0 ? (
        <p className="mt-3 text-xs text-muted">All shots in this list are marked complete.</p>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {COVERAGE_PRIORITIES.filter((p) => summary[p] > 0).map((p) => (
              <span
                key={p}
                className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded ${PRIORITY_CHIP[p]}`}
              >
                {PRIORITY_LABELS[p]}: {summary[p]}
              </span>
            ))}
          </div>

          <ul className="mt-4 flex flex-col gap-3">
            {COVERAGE_PRIORITIES.map((priority) => {
              const grouped = gaps.filter((g: CoverageGap) => g.priority === priority);
              if (grouped.length === 0) return null;
              return (
                <li key={priority} className="flex flex-col gap-1">
                  <p
                    className={`text-[10px] uppercase tracking-widest ${PRIORITY_TEXT[priority]}`}
                  >
                    {PRIORITY_LABELS[priority]}
                  </p>
                  <ul className="flex flex-col gap-1 pl-3 border-l border-card-border">
                    {grouped.map((g) => (
                      <li key={g.shotId} className="text-sm text-steel">
                        {g.description}
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}


// PE seam: this nested async RSC is rendered by a scoped page but
// AFTER the page body's runPageInTenantScope has unwound (React renders
// nested async server components in a later pass), so it must enter the
// tenant scope itself before its scoped Prisma reads.
export default async function CoverageGapList(props: Props) {
  return runPageInTenantScope(() => CoverageGapListInner(props));
}
