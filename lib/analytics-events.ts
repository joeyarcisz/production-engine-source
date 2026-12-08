/**
 * Canonical event names for product analytics.
 *
 * Centralizing the names here keeps PostHog dashboards stable. Renaming
 * an event after data has accumulated breaks every saved chart that
 * references it; treating these as a typed enum forces grep-able usage
 * across the codebase.
 *
 * Naming convention:
 *   - snake_case
 *   - subject_action format (project_created, not created_project)
 *   - past tense for completed events (project_created, estimate_generated)
 *   - present tense for in-progress signals (assistant_run_started)
 *   - prefix client-only events with `client_` only when needed for clarity
 *     (most events fire from the server side after the action commits)
 */
export const Events = {
  // Auth + onboarding
  LOGIN_SUCCESS: "login_success",
  LOGOUT: "logout",
  TENANT_PROVISIONED: "tenant_provisioned",
  PASSWORD_SET_VIA_MAGIC_LINK: "password_set_via_magic_link",
  FIRST_ESTIMATE_IN_WORKSPACE: "first_estimate_in_workspace",
  ONBOARDING_STEP_COMPLETED: "onboarding_step_completed",
  ONBOARDING_DISMISSED: "onboarding_dismissed",
  ONBOARDING_RESTARTED: "onboarding_restarted",

  // Walkthrough + dashboard
  WELCOME_VIEWED: "welcome_viewed",
  WELCOME_PRIMARY_CTA_CLICKED: "welcome_primary_cta_clicked",
  WELCOME_SUPPORTING_CARD_CLICKED: "welcome_supporting_card_clicked",

  // Pipeline + intake
  PROJECT_ENGINE_OPENED: "project_engine_opened",
  PROJECT_CREATED: "project_created",
  CONTACT_CREATED: "contact_created",
  OPPORTUNITY_CREATED: "opportunity_created",

  // Scope + estimate
  ESTIMATE_GENERATED: "estimate_generated",
  ESTIMATE_LINE_ITEM_EDITED: "estimate_line_item_edited",
  SCOPE_SCENARIO_GENERATED: "scope_scenario_generated",

  // Assistant Producer
  ASSISTANT_RUN_STARTED: "assistant_run_started",
  ASSISTANT_RUN_COMPLETED: "assistant_run_completed",
  ASSISTANT_ACTION_ACCEPTED: "assistant_action_accepted",
  ASSISTANT_ACTION_REJECTED: "assistant_action_rejected",
  ASSISTANT_ACTION_EDITED: "assistant_action_edited",

  // Approvals
  APPROVAL_CHAIN_CREATED: "approval_chain_created",
  APPROVAL_DECIDED: "approval_decided",

  // People + directories
  CREW_MEMBER_CREATED: "crew_member_created",
  CAST_MEMBER_CREATED: "cast_member_created",
  USER_INVITED: "user_invited",

  // Tenant settings
  TENANT_BRANDING_UPDATED: "tenant_branding_updated",
  BILLING_PORTAL_OPENED: "billing_portal_opened",

  // Public funnel (marketing site, scope tool, signup)
  DISCOVERY_STARTED: "discovery_started",
  DISCOVERY_SUBMITTED: "discovery_submitted",
  ESTIMATOR_STARTED: "estimator_started",
  ESTIMATOR_SUBMITTED: "estimator_submitted",
  SCOPE_STEP_COMPLETED: "scope_step_completed",
  SCOPE_SUBMITTED: "scope_submitted",
  ACCESS_REQUESTED: "access_requested",
  BLOG_SUBSCRIBED: "blog_subscribed",
  // Crew intake funnel. SUBMITTED fires on a successful public crew-profile
  // submission; REVIEWED fires when a producer clears it from the
  // /admin/people review queue. Together they form the submitted -> triaged
  // funnel for the crew bench.
  CREW_PROFILE_SUBMITTED: "crew_profile_submitted",
  CREW_PROFILE_REVIEWED: "crew_profile_reviewed",

  // Booking loop. BOOKING_CTA_CLICKED is intent (any "book a call" link
  // click); CALL_BOOKED fires only when the scheduler webhook confirms
  // a real booking. Never collapse the two: clicks are noise compared
  // to confirmed calls.
  BOOKING_CTA_CLICKED: "booking_cta_clicked",
  CALL_BOOKED: "call_booked",
  CALL_CANCELED: "call_canceled",

  // Drip automation. EMAIL_DRIP_SENT fires for every successful send;
  // EMAIL_DRIP_STOPPED fires whenever a suppression rule short-circuits
  // a scheduled step. `suppressionReason` on the stopped event names
  // which rule fired (booked, stage_change, do_not_contact, bounced,
  // unsubscribed, manual_reply).
  EMAIL_DRIP_SENT: "email_drip_sent",
  EMAIL_DRIP_STOPPED: "email_drip_stopped",

  // Brief + estimate funnel (admin)
  BRIEF_SUBMITTED: "brief_submitted",
  ESTIMATE_SENT: "estimate_sent",
  PUBLIC_ESTIMATE_VIEWED: "public_estimate_viewed",
  ESTIMATE_ACCEPTED: "estimate_accepted",

  // Production
  CALLSHEET_CREATED: "callsheet_created",
  CREW_ADDED_TO_PROJECT: "crew_added_to_project",

  // Assistant Producer (per-project chat)
  ASSISTANT_SESSION_STARTED: "assistant_session_started",
  ASSISTANT_TOOL_CALLED: "assistant_tool_called",
} as const;

export type EventName = (typeof Events)[keyof typeof Events];

/**
 * Type-safe properties for each event. Add a key here when you find
 * yourself wanting to slice an event in PostHog by some dimension.
 *
 * Keep these scoped: don't shovel raw payloads into the event. Cherry
 * pick the 1–4 dimensions that actually matter for analysis. Raw rows
 * live in Postgres; events live for funnels.
 */
export interface EventProperties {
  // Common dims most events benefit from
  tenantId?: string;
  tenantName?: string;
  userRole?: string;

  // Project/pipeline dims
  projectId?: string;
  projectStatus?: string;
  briefId?: string;
  scenarioCount?: number;

  // Estimate dims
  estimateId?: string;
  estimateTotalCents?: number;
  estimateLineItemCount?: number;
  estimateLowCents?: number;
  estimateHighCents?: number;

  // Assistant dims
  assistantDecisionMode?: string;
  assistantRunId?: string;
  producerAction?: "accepted" | "rejected" | "edited" | "ignored";
  toolName?: string;
  toolCount?: number;
  latencyMs?: number;
  tokensIn?: number | null;
  tokensOut?: number | null;

  // Approval dims
  approvalChainId?: string;
  approvalDecisionState?: string;

  // Walkthrough dims
  walkthroughStepLabel?: string;
  walkthroughDestination?: string;
  onboardingVersion?: number;
  onboardingPercent?: number;
  onboardingStepId?: string;

  // Public funnel dims (set by lib/analytics-utm.ts on the first event of
  // a session after a UTM landing). `source` distinguishes admin vs
  // public traffic so marketing dashboards can filter cleanly. Common
  // values: "admin", "public", "discovery_form", "lens_explorer",
  // "herovideo-ai-alternative", "signup_request_access". Kept as
  // string|null for handler ergonomics;
  // callers should prefer the documented enum where possible.
  source?: string | null;
  hostname?: string | null;
  landingPath?: string | null;
  referrer?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmTerm?: string | null;
  utmContent?: string | null;
  gclid?: string | null;
  fbclid?: string | null;

  // Booking-loop dims
  bookingScheduler?: "calcom" | "calendly" | "other";
  bookingSource?:
    | "discovery_page"
    | "discovery_thankyou"
    | "confirmation_email"
    | "drip_email"
    | "footer"
    | "nav"
    | "other";
  schedulerEventId?: string | null;
  schedulerEventType?: string | null;

  // Drip-automation dims
  dripSequence?: string | null;
  dripStep?: number;
  dripScheduledFor?: string | null;
  suppressionReason?:
    | "booked"
    | "stage_change"
    | "do_not_contact"
    | "bounced"
    | "complained"
    | "unsubscribed"
    | "manual_reply";

  // Discovery / quote / blog funnel dims. Allow null so handlers that
  // derive these from optional request fields can pass `value ?? null`
  // without a special case.
  projectType?: string | null;
  budgetBand?: string | null;
  timeline?: string | null;
  step?: string | null;
  inputLength?: number;
  itemCount?: number;
  quoteId?: string;
  grandTotalCents?: number;
  equipmentTotalCents?: number;
  fulfillmentMethod?: string;
  protectionTier?: string;
  requiresIdVerification?: boolean;
  requiresCOI?: boolean;
  blogPostSlug?: string | null;
  contactId?: string | null;

  // Free-form for things not yet promoted to typed dims
  // (do NOT put PII / secrets here)
  [extra: string]: unknown;
}
