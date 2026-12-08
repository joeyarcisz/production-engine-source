// lib/cast-types.ts

export type CastCallSheetStatus = "draft" | "sent" | "confirmed";

export const INFLUENCER_TIER_BOUNDARIES = {
  NANO: { min: 0, max: 14999 },
  MICRO: { min: 15000, max: 74999 },
  MID_TIER: { min: 75000, max: 249999 },
  MACRO: { min: 250000, max: 999999 },
  MEGA: { min: 1000000, max: Infinity },
} as const;

export function suggestTierFromFollowers(count: number | null | undefined): string {
  if (!count) return "NOT_APPLICABLE";
  for (const [tier, range] of Object.entries(INFLUENCER_TIER_BOUNDARIES)) {
    if (count >= range.min && count <= range.max) return tier;
  }
  return "NOT_APPLICABLE";
}

export const INFLUENCER_TIER_CONFIG = [
  { value: "NOT_APPLICABLE", label: "N/A", color: "#707070" },
  { value: "NANO", label: "Nano", color: "#9E9E9E" },
  { value: "MICRO", label: "Micro", color: "#4CAF50" },
  { value: "MID_TIER", label: "Mid", color: "#2196F3" },
  { value: "MACRO", label: "Macro", color: "#F5A623" },
  { value: "MEGA", label: "Mega", color: "#9C27B0" },
  { value: "CELEBRITY", label: "Celebrity", color: "#FFD700" },
] as const;

export const BOOKING_STATUS_CONFIG = [
  { value: "SCOUTED", label: "Scouted", color: "#9E9E9E" },
  { value: "CONTACTED", label: "Contacted", color: "#2196F3" },
  { value: "NEGOTIATING", label: "Negotiating", color: "#F5A623" },
  { value: "BOOKED", label: "Booked", color: "#4CAF50" },
  { value: "CONFIRMED", label: "Confirmed", color: "#00C853" },
  { value: "CANCELLED", label: "Cancelled", color: "#ff5252" },
] as const;

export const ROLE_TYPE_CONFIG = [
  { value: "PRINCIPAL", label: "Principal" },
  { value: "FEATURED_EXTRA", label: "Featured Extra" },
  { value: "EXTRA", label: "Extra" },
  { value: "VOICE_OVER", label: "Voice Over" },
  { value: "HAND_MODEL", label: "Hand Model" },
  { value: "STAND_IN", label: "Stand-In" },
  { value: "STUNT", label: "Stunt" },
  { value: "INFLUENCER", label: "Influencer" },
  { value: "BRAND_AMBASSADOR", label: "Brand Ambassador" },
  { value: "HOST_PRESENTER", label: "Host / Presenter" },
] as const;

/**
 * Display name for a stored roleType. Several members need a name rather than
 * a de-underscored stored value: STAND_IN reads "Stand-In" and HOST_PRESENTER
 * reads "Host / Presenter". Falls back to the raw value so a row written
 * before a member existed still shows what it holds.
 */
export function roleTypeLabel(roleType: string): string {
  return ROLE_TYPE_CONFIG.find((r) => r.value === roleType)?.label ?? roleType;
}

export const INFLUENCER_ROLE_TYPES = ["INFLUENCER", "BRAND_AMBASSADOR", "HOST_PRESENTER"];

export const DELIVERABLE_STATUS_CONFIG = [
  { value: "BRIEFED", label: "Briefed", color: "#9E9E9E" },
  { value: "CONCEPT_APPROVED", label: "Concept OK", color: "#78909C" },
  { value: "DRAFT_SUBMITTED", label: "Draft Submitted", color: "#1565C0" },
  { value: "IN_REVIEW", label: "In Review", color: "#F5A623" },
  { value: "REVISION_REQUESTED", label: "Revision Req", color: "#ff5252" },
  { value: "REVISED", label: "Revised", color: "#1565C0" },
  { value: "COMPLIANCE_REVIEW", label: "Compliance", color: "#FF6F00" },
  { value: "CONTENT_APPROVED", label: "Content OK", color: "#4CAF50" },
  { value: "CAPTION_APPROVED", label: "Caption OK", color: "#66BB6A" },
  { value: "SCHEDULED", label: "Scheduled", color: "#7C4DFF" },
  { value: "POSTED", label: "Posted", color: "#00C853" },
  { value: "METRICS_DUE", label: "Metrics Due", color: "#F5A623" },
  { value: "METRICS_RECEIVED", label: "Metrics In", color: "#4CAF50" },
  { value: "CLOSED", label: "Closed", color: "#555555" },
] as const;

export const DELIVERABLE_FORMAT_CONFIG = [
  { value: "IG_REEL", label: "IG Reel", platform: "INSTAGRAM" },
  { value: "IG_STORY", label: "IG Story", platform: "INSTAGRAM" },
  { value: "IG_FEED_POST", label: "IG Post", platform: "INSTAGRAM" },
  { value: "IG_CAROUSEL", label: "IG Carousel", platform: "INSTAGRAM" },
  { value: "TIKTOK", label: "TikTok", platform: "TIKTOK" },
  { value: "TIKTOK_STORY", label: "TikTok Story", platform: "TIKTOK" },
  { value: "YT_SHORT", label: "YT Short", platform: "YOUTUBE" },
  { value: "YT_LONG_FORM", label: "YT Video", platform: "YOUTUBE" },
  { value: "X_POST", label: "X Post", platform: "X" },
  { value: "X_VIDEO", label: "X Video", platform: "X" },
  { value: "LIVE_STREAM", label: "Live Stream", platform: "OTHER" },
  { value: "OTHER", label: "Other", platform: "OTHER" },
] as const;

export const SOCIAL_PLATFORM_CONFIG = [
  { value: "INSTAGRAM", label: "Instagram" },
  { value: "TIKTOK", label: "TikTok" },
  { value: "YOUTUBE", label: "YouTube" },
  { value: "X", label: "X" },
  { value: "LINKEDIN", label: "LinkedIn" },
  { value: "OTHER", label: "Other" },
] as const;

export const UNION_STATUS_CONFIG = [
  { value: "NON_UNION", label: "Non-Union" },
  { value: "SAG_AFTRA", label: "SAG-AFTRA" },
  { value: "SAG_ELIGIBLE", label: "SAG Eligible" },
  { value: "FI_CORE", label: "Fi-Core" },
] as const;

export const PAYMENT_STRUCTURE_CONFIG = [
  { value: "FLAT_FEE", label: "Flat Fee" },
  { value: "PER_DELIVERABLE", label: "Per Deliverable" },
  { value: "MILESTONE", label: "Milestone" },
  { value: "HYBRID", label: "Hybrid" },
] as const;

export const W9_STATUS_CONFIG = [
  { value: "NOT_REQUESTED", label: "Not Requested", color: "#707070" },
  { value: "REQUESTED", label: "Requested", color: "#F5A623" },
  { value: "RECEIVED", label: "Received", color: "#4CAF50" },
] as const;

export const RELEASE_FORM_STATUS_CONFIG = [
  { value: "NOT_SENT", label: "Not Sent", color: "#707070" },
  { value: "SENT", label: "Sent", color: "#F5A623" },
  { value: "SIGNED", label: "Signed", color: "#4CAF50" },
] as const;
