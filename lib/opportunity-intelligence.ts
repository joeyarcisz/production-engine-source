// One source for the wording of a client reply, so the estimate list, the
// estimate builder and the pipeline card cannot describe the same answer three
// different ways. lib/estimate-status.ts imports Prisma type-only, so this
// stays safe for the client components that read this module.
import type { BriefStatus } from "@prisma/client";
import { clientReplyLabel, clientReplyTone } from "@/lib/estimate-status";

type IntelligenceActivity = {
  type: string;
  description: string;
  createdAt: string;
};

type IntelligenceEstimate = {
  status: string;
  total?: number | null;
  updatedAt: string;
  clientRespondedAt?: string | null;
  responseAcknowledged?: boolean;
};

type IntelligenceBrief = {
  status: string;
  intakeStage?: string | null;
  projectType?: string | null;
  projectTypeHint?: string | null;
  summary?: string | null;
  updatedAt: string;
};

type IntelligenceContact = {
  name: string;
  company: string | null;
  stage: string;
  lastContact: string | null;
  nextAction: string | null;
  notes: string | null;
};

export type OpportunityIntelligenceInput = {
  title: string;
  company: string | null;
  stage: string;
  estimatedValueLow: number | null;
  estimatedValueHigh: number | null;
  lastTouch: string | null;
  nextAction: string | null;
  priority: string | null;
  notes: string | null;
  contact?: IntelligenceContact | null;
  createdAt: string;
  updatedAt: string;
  activities?: IntelligenceActivity[];
  estimates?: IntelligenceEstimate[];
  briefs?: IntelligenceBrief[];
};

// The Bids board counts deals with a bid out by comparing against this label,
// so both sides read the same constant.
export const NO_BID_LABEL = "No bid yet";

export type OpportunitySignalTone = "strong" | "steady" | "watch" | "weak";

export type OpportunityIntelligence = {
  stageLabel: string;
  relationshipMomentum: {
    label: string;
    tone: OpportunitySignalTone;
    detail: string;
  };
  clientEngagement: {
    label: string;
    tone: OpportunitySignalTone;
    detail: string;
  };
  relationshipStrength: {
    label: string;
    tone: OpportunitySignalTone;
    detail: string;
  };
  proposalStatus: {
    label: string;
    tone: OpportunitySignalTone;
    detail: string;
  };
  operationalFit: {
    label: string;
    tone: OpportunitySignalTone;
    detail: string;
  };
  strategicValue: {
    label: string;
    tone: OpportunitySignalTone;
    detail: string;
  };
  projectDna: string[];
  riskSignal: string;
  recommendedMove: string;
};

const OPPORTUNITY_STAGE_DISPLAY: Record<string, string> = {
  lead: "Lead",
  qualification: "Talking",
  proposal: "Bidding",
  negotiation: "Negotiating",
  waiting_client_feedback: "Waiting on client",
  nurture_reactivation: "Keep in touch",
  won: "Awarded",
  lost: "Lost",
  deferred: "On hold",
};

const ESTIMATE_STATUS_DISPLAY: Record<string, string> = {
  DRAFT: "Drafting bid",
  SENT: "Proposal sent",
  ACCEPTED: "Awarded",
  DECLINED: "Stalled",
  EXPIRED: "Bid expired",
  REVISION_REQUESTED: "Revision requested",
};

const BRIEF_STATUS_DISPLAY: Record<BriefStatus, string> = {
  draft: "Brief in progress",
  analyzing: "Reading the brief",
  ready: "Breakdown ready",
  promoted: "Sent to Bids",
  archived: "Old brief",
};

const DNA_RULES: Array<{ label: string; pattern: RegExp }> = [
  {
    label: "Creators",
    pattern: /\b(creator|influencer|ugc|talent|host|cast)\b/i,
  },
  {
    label: "Multi-city",
    pattern:
      /\b(multi[-\s]?city|travel|road|atlanta|austin|houston|la|los angeles|new york|chicago|miami|denver)\b/i,
  },
  {
    label: "Social",
    pattern:
      /\b(social|reels?|tiktok|shorts?|vertical|paid social|meta|youtube)\b/i,
  },
  {
    label: "Documentary",
    pattern: /\b(documentary|docu|doc|interview|verite|story)\b/i,
  },
  {
    label: "Premium Commercial",
    pattern:
      /\b(commercial|campaign|brand film|broadcast|hero spot|anthem|launch)\b/i,
  },
  {
    label: "Event",
    pattern: /\b(event|conference|live|activation|expo|summit|game day)\b/i,
  },
  {
    label: "Rights",
    pattern:
      /\b(rights|usage|license|union|legal|music|talent release|exclusivity)\b/i,
  },
  {
    label: "Travel",
    pattern: /\b(travel|lodging|flight|mileage|per diem|out of town)\b/i,
  },
  {
    label: "Post",
    pattern: /\b(edit|editorial|color|vfx|motion|graphics|version|cutdown)\b/i,
  },
  {
    label: "Rentals",
    pattern:
      /\b(rental|lens|camera package|gear|lighting|grip|red|arri|sony)\b/i,
  },
];

const GENERIC_NEXT_ACTION =
  /\b(follow up|check in|reach out|touch base|call|email)\b/i;

function daysSince(date: string | null | undefined): number | null {
  if (!date) return null;
  const time = new Date(date).getTime();
  if (!Number.isFinite(time)) return null;
  return Math.max(0, Math.floor((Date.now() - time) / 86_400_000));
}

function moneyRange(low: number | null, high: number | null): string {
  const value = high ?? low ?? 0;
  if (!value) return "No range";
  if (value >= 1000) return `$${Math.round(value / 1000)}K ceiling`;
  return `$${value} ceiling`;
}

function combinedSearchText(opportunity: OpportunityIntelligenceInput): string {
  return [
    opportunity.title,
    opportunity.company,
    opportunity.notes,
    opportunity.nextAction,
    opportunity.contact?.name,
    opportunity.contact?.company,
    opportunity.contact?.notes,
    ...(opportunity.activities ?? []).map((activity) => activity.description),
    ...(opportunity.briefs ?? []).flatMap((brief) => [
      brief.summary,
      brief.projectType,
      brief.projectTypeHint,
      brief.intakeStage,
    ]),
  ]
    .filter(Boolean)
    .join(" ");
}

function hasAny(text: string, pattern: RegExp): boolean {
  return pattern.test(text);
}

function latestByDate<T extends { updatedAt?: string; createdAt?: string }>(
  rows: T[] | undefined,
): T | null {
  if (!rows?.length) return null;
  return (
    [...rows].sort((a, b) => {
      const ad = new Date(a.updatedAt ?? a.createdAt ?? 0).getTime();
      const bd = new Date(b.updatedAt ?? b.createdAt ?? 0).getTime();
      return bd - ad;
    })[0] ?? null
  );
}

export function getOpportunityStageDisplay(stage: string): string {
  return OPPORTUNITY_STAGE_DISPLAY[stage] ?? stage;
}

export function getOpportunityProjectDna(
  opportunity: OpportunityIntelligenceInput,
): string[] {
  const text = combinedSearchText(opportunity);
  const labels = DNA_RULES.filter((rule) => rule.pattern.test(text)).map(
    (rule) => rule.label,
  );

  if (
    labels.length === 0 &&
    (opportunity.estimatedValueHigh ?? opportunity.estimatedValueLow ?? 0) >=
      50_000
  ) {
    labels.push("Premium Commercial");
  }

  if (labels.length === 0) {
    labels.push("Unclear");
  }

  return Array.from(new Set(labels)).slice(0, 4);
}

export function getOpportunityIntelligence(
  opportunity: OpportunityIntelligenceInput,
): OpportunityIntelligence {
  const text = combinedSearchText(opportunity);
  const lastTouchDays =
    daysSince(opportunity.lastTouch) ??
    daysSince(opportunity.activities?.[0]?.createdAt) ??
    daysSince(opportunity.updatedAt);
  const contactDays = daysSince(opportunity.contact?.lastContact);
  const value =
    opportunity.estimatedValueHigh ?? opportunity.estimatedValueLow ?? 0;
  const latestEstimate = latestByDate(opportunity.estimates);
  const latestBrief = latestByDate(opportunity.briefs);
  const recentActivityCount = (opportunity.activities ?? []).filter(
    (activity) => {
      const age = daysSince(activity.createdAt);
      return age !== null && age <= 14;
    },
  ).length;

  const repeatRelationship =
    opportunity.contact?.stage === "client_account" ||
    opportunity.contact?.stage === "client_past" ||
    hasAny(
      text,
      /\b(repeat|returning|prior|previous|past client|again|retainer)\b/i,
    );
  const referralOrAgency = hasAny(
    text,
    /\b(referral|referred|warm intro|via [a-z]+|family|longtime|long-time|family friend|personal connection|family connection|inner circle)\b/i,
  );

  const relationshipStrength = repeatRelationship
    ? {
        label: "Repeat client",
        tone: "strong" as const,
        detail:
          "You have worked with them before, so use what you know.",
      }
    : referralOrAgency
      ? {
          label: "Referral",
          tone: "steady" as const,
          detail: "A referral beats a cold lead.",
        }
      : opportunity.contact
        ? {
            label: "Known contact",
            tone: "steady" as const,
            detail: "You know them, but not well yet.",
          }
        : {
            label: "Cold",
            tone: "watch" as const,
            detail: "No contact linked yet.",
          };

  const relationshipMomentum =
    opportunity.stage === "won"
      ? {
          label: "Awarded",
          tone: "strong" as const,
          detail: "Turn it into a project.",
        }
      : lastTouchDays === null
        ? {
            label: "Unclear",
            tone: "watch" as const,
            detail: "No contact history yet.",
          }
        : lastTouchDays <= 4 || recentActivityCount >= 2
          ? {
              label: "Strong",
              tone: "strong" as const,
              detail: "Good time to push it forward.",
            }
          : lastTouchDays <= 10
            ? {
                label: "Active",
                tone: "steady" as const,
                detail: `${lastTouchDays} days since you last talked.`,
              }
            : lastTouchDays <= 21
              ? {
                  label: "Cooling",
                  tone: "watch" as const,
                  detail: `${lastTouchDays} days since you last talked.`,
                }
              : {
                  label: "Gone quiet",
                  tone: "weak" as const,
                  detail: `${lastTouchDays} days with no word.`,
                };

  const clientEngagement =
    contactDays !== null && contactDays <= 7
      ? {
          label: "High",
          tone: "strong" as const,
          detail: "You talked with them this week.",
        }
      : lastTouchDays !== null && lastTouchDays <= 14
        ? {
            label: "Medium",
            tone: "steady" as const,
            detail: "Still a normal wait for a reply.",
          }
        : {
            label: "Low",
            tone: "watch" as const,
            detail: "Check in with them.",
          };

  // An answer nobody has read outranks the status it arrived under. A client
  // who comments does not move the estimate, so the status alone reported
  // "Sent" on a proposal the client had already replied to, on the pipeline
  // card and in the AI baseline both.
  const unreadReply =
    latestEstimate?.clientRespondedAt != null &&
    latestEstimate.responseAcknowledged === false;

  const proposalStatus = latestEstimate
    ? unreadReply
      ? {
          label: clientReplyLabel(latestEstimate.status),
          tone:
            clientReplyTone(latestEstimate.status) === "positive"
              ? ("strong" as const)
              : ("watch" as const),
          detail: "Waiting on you: nobody has opened this answer yet.",
        }
      : {
          label:
            ESTIMATE_STATUS_DISPLAY[latestEstimate.status] ??
            latestEstimate.status,
          tone:
            latestEstimate.status === "SENT" ||
            latestEstimate.status === "ACCEPTED"
              ? ("strong" as const)
              : latestEstimate.status === "REVISION_REQUESTED"
                ? ("watch" as const)
                : ("steady" as const),
          detail:
            latestEstimate.status === "REVISION_REQUESTED"
              ? "Sort out the scope changes before you revise it."
              : `${moneyRange(null, latestEstimate.total ?? value)} on the latest estimate.`,
        }
    : latestBrief
      ? {
          label:
            BRIEF_STATUS_DISPLAY[latestBrief.status as BriefStatus] ??
            latestBrief.status,
          tone: "steady" as const,
          detail: "A brief is started in Bids.",
        }
      : {
          label: NO_BID_LABEL,
          tone: "watch" as const,
          detail: "No estimate started yet.",
        };

  const weakFit =
    hasAny(
      text,
      /\b(unstable|unclear|too broad|low budget|no budget|rush|impossible|red flag)\b/i,
    ) ||
    (value > 0 &&
      value < 5_000 &&
      hasAny(text, /\b(commercial|multi|travel|broadcast|campaign)\b/i));
  const highFit =
    repeatRelationship ||
    hasAny(
      text,
      /\b(strong fit|excellent fit|creator-heavy|social campaign|interview|documentary|brand film)\b/i,
    ) ||
    value >= 50_000;

  const operationalFit = weakFit
    ? {
        label: "Unclear",
        tone: "watch" as const,
        detail:
          "Pin down scope and budget first.",
      }
    : highFit
      ? {
          label: "Strong",
          tone: "strong" as const,
          detail: "Worth pushing hard.",
        }
      : {
          label: "Okay",
          tone: "steady" as const,
          detail: "Could fit. Get a clearer job type.",
        };

  const strategicValue =
    repeatRelationship ||
    value >= 50_000 ||
    hasAny(
      text,
      /\b(agency|retainer|series|multi[-\s]?city|national|repeat)\b/i,
    )
      ? {
          label: "High",
          tone: "strong" as const,
          detail: "Could lead to repeat work.",
        }
      : value >= 15_000 || referralOrAgency
        ? {
            label: "Medium",
            tone: "steady" as const,
            detail: "Worth it if they stay in touch.",
          }
        : {
            label: "Early",
            tone: "watch" as const,
            detail: "Too early to tell.",
          };

  const riskSignal = hasAny(
    text,
    /\b(rights|legal|usage|music|release|union|exclusivity)\b/i,
  )
    ? "Rights or approval complexity"
    : hasAny(text, /\b(deliverable|version|cutdown|revision)\b/i)
      ? "Deliverable count may move"
      : hasAny(text, /\b(travel|lodging|flight|per diem)\b/i)
        ? "Travel costs"
        : weakFit
          ? "Scope is unclear"
          : "No red flags";

  const currentNextAction = opportunity.nextAction?.trim();
  const recommendedMove =
    currentNextAction && !GENERIC_NEXT_ACTION.test(currentNextAction)
      ? currentNextAction
      : unreadReply
        ? "Read what the client sent back on the estimate first."
        : // The status, not proposalStatus.label. Matching the display string
          // meant this move disappeared the moment the label was rephrased.
          latestEstimate?.status === "REVISION_REQUESTED"
          ? "Pin down the deliverables, who signs off, and how many revisions before you send it again."
        : relationshipMomentum.label === "Gone quiet"
          ? "Move it to Keep in touch unless a real job comes back up."
          : clientEngagement.label === "Low"
            ? "Check in and ask whether the job is still happening."
            : weakFit
              ? "Get the real budget and any limits before you build out the bid."
              : latestEstimate?.status === "SENT"
                ? "Confirm who decides, when, and whether the scope has changed."
                : "Find out the job type, how they found you, the real budget, and the shoot dates.";

  return {
    stageLabel: getOpportunityStageDisplay(opportunity.stage),
    relationshipMomentum,
    clientEngagement,
    relationshipStrength,
    proposalStatus,
    operationalFit,
    strategicValue,
    projectDna: getOpportunityProjectDna(opportunity),
    riskSignal,
    recommendedMove,
  };
}
