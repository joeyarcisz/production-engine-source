export type PreferredTier = "standard" | "preferred" | "top";

export const CONTACT_FOCUS_MEMBERSHIP_ACTION = "contact_focus_membership";

export function contactFocusMembershipIncluded(
  metadata: Record<string, unknown> | null,
): boolean {
  return metadata?.included === true;
}

export interface ContactFocusFollowUp {
  id: string;
  title: string;
  dueAt: Date;
  snoozeUntil: Date | null;
}

export interface ContactFocusImessage {
  lastTouchAt: Date;
  lastInboundAt: Date | null;
  lastOutboundAt: Date | null;
  handledThroughAt: Date | null;
}

export interface ContactFocusCandidate {
  id: string;
  isFocusMember: boolean;
  preferredTier: PreferredTier;
  followUp: ContactFocusFollowUp | null;
  imessage: ContactFocusImessage | null;
}

export type ContactAttentionState =
  | "follow_up_due"
  | "scheduled_follow_up"
  | "needs_reply"
  | "priority"
  | "waiting_on_them"
  | "handled"
  | "recent";

export interface ContactFocusResult extends ContactFocusCandidate {
  attentionState: ContactAttentionState;
}

const TIER_RANK: Record<PreferredTier, number> = {
  top: 0,
  preferred: 1,
  standard: 2,
};

const STATE_RANK: Record<ContactAttentionState, number> = {
  follow_up_due: 0,
  needs_reply: 1,
  scheduled_follow_up: 2,
  priority: 3,
  waiting_on_them: 4,
  handled: 5,
  recent: 6,
};

function effectiveDueAt(followUp: ContactFocusFollowUp | null): Date | null {
  if (!followUp) return null;
  return followUp.snoozeUntil && followUp.snoozeUntil > followUp.dueAt
    ? followUp.snoozeUntil
    : followUp.dueAt;
}

function stateFor(
  candidate: ContactFocusCandidate,
  now: Date,
): ContactAttentionState {
  const dueAt = effectiveDueAt(candidate.followUp);
  if (dueAt) return dueAt <= now ? "follow_up_due" : "scheduled_follow_up";
  const inboundAt = candidate.imessage?.lastInboundAt ?? null;
  const outboundAt = candidate.imessage?.lastOutboundAt ?? null;
  const handledThroughAt = candidate.imessage?.handledThroughAt ?? null;
  if (inboundAt && (!outboundAt || inboundAt > outboundAt)) {
    return !handledThroughAt || inboundAt > handledThroughAt
      ? "needs_reply"
      : "handled";
  }
  if (candidate.preferredTier !== "standard") return "priority";
  if (outboundAt && (!inboundAt || outboundAt >= inboundAt)) {
    return "waiting_on_them";
  }
  return "recent";
}

export function selectContactFocus(
  candidates: ContactFocusCandidate[],
  now: Date = new Date(),
): ContactFocusResult[] {
  return candidates
    .filter((candidate) => candidate.isFocusMember)
    .map((candidate) => ({
      ...candidate,
      attentionState: stateFor(candidate, now),
    }))
    .sort((a, b) => {
      const stateDiff =
        STATE_RANK[a.attentionState] - STATE_RANK[b.attentionState];
      if (stateDiff) return stateDiff;
      const dueDiff =
        (effectiveDueAt(a.followUp)?.getTime() ?? Number.MAX_SAFE_INTEGER) -
        (effectiveDueAt(b.followUp)?.getTime() ?? Number.MAX_SAFE_INTEGER);
      if (dueDiff) return dueDiff;
      const tierDiff = TIER_RANK[a.preferredTier] - TIER_RANK[b.preferredTier];
      if (tierDiff) return tierDiff;
      return (
        (b.imessage?.lastTouchAt.getTime() ?? 0) -
        (a.imessage?.lastTouchAt.getTime() ?? 0)
      );
    });
}

export type SyncFreshness = "live" | "stale" | "unavailable";

export function syncFreshness(
  lastSyncedAt: Date | null,
  now: Date = new Date(),
): SyncFreshness {
  if (!lastSyncedAt) return "unavailable";
  return now.getTime() - lastSyncedAt.getTime() <= 5 * 60_000
    ? "live"
    : "stale";
}
