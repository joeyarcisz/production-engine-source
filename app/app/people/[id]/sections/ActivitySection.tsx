/**
 * Activity log section. Wraps the existing components/admin/ActivityTimeline
 * with the GLM Admin dashboard-card framing. Pulls activity entries linked
 * via any of the Person's role projections.
 */
import ActivityTimeline from "@/components/admin/ActivityTimeline";
import type { ActivityEntry } from "@/lib/people/detail-loader";
import type { CRMActivity } from "@/lib/crm-types";
import CollapsedSectionStrip from "./CollapsedSectionStrip";
import LogTouchInline from "./LogTouchInline";

export default function ActivitySection({
  activities,
  personId,
}: {
  activities: ActivityEntry[];
  personId: string;
}) {
  if (activities.length === 0) {
    return (
      <CollapsedSectionStrip
        title="Activity"
        emptyIndicator="no activity yet"
        action={<LogTouchInline personId={personId} />}
      >
        <p>
          No activity logged for this Person. Activity rows are written
          by message sends, status changes, manual notes, and any
          producer touch on a project that references this Person.
        </p>
      </CollapsedSectionStrip>
    );
  }

  // ActivityTimeline expects CRMActivity shape. Adapt our minimal
  // ActivityEntry to that shape; fields we don't have stay null.
  const adapted: CRMActivity[] = activities.map((a) => ({
    id: a.id,
    type: a.type as CRMActivity["type"],
    action: a.action,
    description: a.description,
    metadata: a.metadata,
    contactId: null,
    opportunityId: null,
    crewMemberId: null,
    createdAt: a.createdAt,
  }));

  return (
    <section className="rounded border border-card-border bg-card overflow-hidden">
      <header className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-card-border flex-wrap">
        <div className="flex items-center gap-3">
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Activity
          </h2>
          <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
            {activities.length} most recent
          </span>
        </div>
        <LogTouchInline personId={personId} />
      </header>
      <div className="p-4">
        <ActivityTimeline activities={adapted} />
      </div>
    </section>
  );
}
