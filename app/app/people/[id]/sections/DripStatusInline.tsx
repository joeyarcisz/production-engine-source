/**
 * One-line "drip status" strip on the person card. Renders only when
 * the most-recently-active Contact for this Person carries
 * discovery-followup drip state. No chrome when there's no drip.
 *
 * Active drip:
 *   "Drip step 2 of 3, next ~Apr 28  [Stop sequence]"
 *
 * Paused drip:
 *   "Drip stopped (reason: booked) on Apr 24"
 *
 * Completed drip:
 *   "Drip complete (3 of 3) on Apr 28"
 *
 * Producer-only affordance per the per-card RM rule. Lives near the
 * RelationshipSignals chips in PersonDetailHeader.
 */
import { prisma } from "@/lib/prisma";
import {
  DRIP_STEP_DELAY_DAYS,
  DRIP_TOTAL_STEPS,
} from "@/lib/drip/templates";
import DripPauseButton from "../DripPauseButton";

interface Props {
  personId: string;
}

function formatShort(d: Date): string {
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export default async function DripStatusInline({ personId }: Props) {
  // PE seam: nested async RSCs render outside the page wrapper's tenant
  // scope (lazy render pass): enter it here, fail-closed guard verified.
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const contact = await runPageInTenantScope(() => prisma.contact.findFirst({
    where: {
      personId,
      deletedAt: null,
      dripStartedAt: { not: null },
    },
    orderBy: { dripStartedAt: "desc" },
    select: {
      id: true,
      dripStartedAt: true,
      dripLastStep: true,
      dripLastStepSentAt: true,
      dripPausedAt: true,
      dripPauseReason: true,
    },
  }));
  if (!contact || !contact.dripStartedAt) return null;

  const labelClass =
    "text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]";

  if (contact.dripPausedAt) {
    return (
      <div className="flex items-center gap-2 text-[11px] text-muted">
        <span className={labelClass}>Follow-up emails</span>
        <span className="text-chrome">
          stopped
          {contact.dripPauseReason
            ? ` (${contact.dripPauseReason.replace(/_/g, " ")})`
            : ""}
          {" on "}
          {formatShort(contact.dripPausedAt)}
        </span>
      </div>
    );
  }

  if (contact.dripLastStep >= DRIP_TOTAL_STEPS) {
    return (
      <div className="flex items-center gap-2 text-[11px] text-muted">
        <span className={labelClass}>Follow-up emails</span>
        <span className="text-chrome">
          complete ({contact.dripLastStep} of {DRIP_TOTAL_STEPS})
          {contact.dripLastStepSentAt
            ? ` on ${formatShort(contact.dripLastStepSentAt)}`
            : ""}
        </span>
      </div>
    );
  }

  const nextStep = (contact.dripLastStep + 1) as 1 | 2 | 3;
  const nextDelay = DRIP_STEP_DELAY_DAYS[nextStep];
  const nextSendAt = new Date(
    contact.dripStartedAt.getTime() + nextDelay * 86_400_000,
  );

  return (
    <div className="flex items-center gap-2 text-[11px] text-muted">
      <span className={labelClass}>Follow-up emails</span>
      <span className="text-chrome">
        step {contact.dripLastStep} of {DRIP_TOTAL_STEPS}
        {", next around "}
        {formatShort(nextSendAt)}
      </span>
      <DripPauseButton contactId={contact.id} />
    </div>
  );
}
