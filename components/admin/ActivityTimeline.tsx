"use client";

import type { ActivityType } from "@prisma/client";
import { EmptyState } from "@/components/app/EmptyState";
import { ACTIVITY_TYPE_LABELS } from "@/lib/crm-types";
import { relativeTime } from "@/lib/dates";
import type { CRMActivity } from "@/lib/crm-types";
import { isImessageTouchMetadata } from "@/lib/imessage-touchpoints";

const activityTypeColors: Record<string, string> = {
  imessage: "border-[#2f6b7a]/40 text-[#2f6b7a]",
  note: "border-[#2f6b7a]/40 text-[#2f6b7a]",
  email_sent: "border-[#5b4a6b]/40 text-[#5b4a6b]",
  call: "border-green-500/40 text-green-400",
  meeting: "border-amber-500/40 text-amber-400",
  stage_change: "border-[#96522a]/40 text-[#96522a]",
  created: "border-[#3b654d]/40 text-[#3b654d]",
  updated: "border-[#2f6b7a]/40 text-[#2f6b7a]",
};

function activityDisplayType(activity: CRMActivity): string {
  return isImessageTouchMetadata(activity.metadata, activity.action)
    ? "imessage"
    : activity.type;
}

function activityDisplayLabel(activity: CRMActivity): string {
  return isImessageTouchMetadata(activity.metadata, activity.action)
    ? "iMessage"
    : ACTIVITY_TYPE_LABELS[activity.type as ActivityType] || activity.type;
}


export default function ActivityTimeline({
  activities,
}: {
  activities: CRMActivity[];
}) {
  if (activities.length === 0) {
    return (
      <div className="py-4">
        <EmptyState
          title="No activity recorded yet."
          detail="Every touch on this record lands here. Notes, calls, and meetings come from the log form above. Emails sent from this record, and stage changes, are written automatically. The first one you log starts the timeline."
        />
      </div>
    );
  }

  return (
    <div className="relative pl-4">
      {/* Vertical line */}
      <div className="absolute left-1.5 top-2 bottom-2 w-px bg-card-border" />

      <div className="space-y-3">
        {activities.map((activity) => {
          const displayType = activityDisplayType(activity);
          return (
          <div key={activity.id} className="relative flex items-start gap-3">
            {/* Dot */}
            <div className="absolute -left-4 top-2 w-2 h-2 rounded-full bg-card-border shrink-0" />

            {/* Content */}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`text-[10px] uppercase tracking-widest px-2 py-0.5 border rounded-sm ${
                    activityTypeColors[displayType] || "border-card-border text-muted"
                  }`}
                >
                  {activityDisplayLabel(activity)}
                </span>
                <span className="text-muted text-[10px] uppercase tracking-widest">
                  {relativeTime(activity.createdAt)}
                </span>
              </div>
              <p className="text-white text-sm mt-1">{activity.description}</p>
            </div>
          </div>
          );
        })}
      </div>
    </div>
  );
}
