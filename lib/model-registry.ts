/**
 * Tenancy classification registry, the single source of truth consulted by
 * the Prisma scoping extension (lib/prisma.ts) and enforced against
 * prisma/schema.prisma by tests/platform/model-registry.test.ts.
 *
 * Rules (launch-plan convention #2):
 *  - New BUSINESS models default to SCOPED (real tenantId column, composite
 *    uniques that include tenantId, auto-stamped + auto-filtered).
 *  - PLATFORM (global, extension-exempt) requires a documented exemption:
 *    this is how the audit's cross-tenant leaks (shared vendor rates,
 *    globally-unique client emails) are prevented from ever recurring.
 *  - An unregistered model makes the registry test AND every runtime query
 *    on it fail: registration is not optional.
 */

/** Tenant-defining models, no tenantId (they ARE the tenant). */
export const ROOT_MODELS: ReadonlySet<string> = new Set(["Tenant"]);

/** Tenant business data, auto-stamped and auto-filtered by the extension. */
export const SCOPED_MODELS: ReadonlySet<string> = new Set([
  "Membership",
  "MembershipInvite",
  // Workspace API tokens for the MCP server (hash only; lib/api-tokens.ts).
  "ApiToken",
  // Pointers from a project to an asset in another system (REST API v1).
  "ExternalLink",
  // Idempotency-Key rows for REST API v1 POSTs (lib/api-v1/idempotency.ts).
  "ApiIdempotencyKey",
  // Approved OAuth connections to the MCP server (hash only; lib/oauth/server.ts).
  "OAuthGrant",
  "OAuthConsumedRefreshToken",
  "TenantConfig",
  "OnboardingProgress",
  // Per-workspace AI spend ledger (self-serve trial ceiling).
  "AiSpendEntry",
  "AiCreditEntry",
  // Per-upload storage reservations, given back on delete (lib/billing/storage-release.ts).
  "StorageReservation",
  // Estimator persistence (WS1)
  "Brief",
  "Estimate",
  "EstimateScenario",
  "EstimateSnapshot",
  "RateCard",
  "RateCardEntry",
  // Approval → Project → Budget (WS2)
  "ApprovalToken",
  "Project",
  "Budget",
  "BudgetLine",
  // CRM (phase 3)
  "Client",
  "Contact",
  "Opportunity",
  // Reference data: hybrid baseline (phase 4)
  "Vendor",
  "Location",
  "NetworkResource",
  // Intake + scope engine (phase 5)
  "IntakeStaging",
  "IntakeExtractionRun",
  "ScopeSnapshot",
  // People domain (GLM Admin clone, module 1)
  "Person",
  "PersonMergeEvent",
  "CrewMember",
  "CastMember",
  "Talent",
  "VendorContact",
  "Activity",
  "PersonRateCard",
  "PersonFollowUp",
  "W9Request",
  "Timecard",
  "TimecardSignoffLink",
  "CrewStartPacketLink",
  // Project Engine (GLM Admin clone, module 2)
  "BriefAttachment",
  "ScopeAssumption",
  "ScopeExclusion",
  "ScopeRisk",
  "DeliverableMatrix",
  "BidScenario",
  "BidComparison",
  "ProposalRevision",
  "ProposalRevisionOption",
  "ProposalAccessToken",
  "ClientDecision",
  "CatalogItem",
  "EstimateLineItem",
  // Projects / production (GLM Admin clone, module 3)
  "Season",
  "ProjectMember",
  "ProjectCrew",
  "CrewAvailabilityRequest",
  "ProjectCast",
  "InfluencerDeliverable",
  "CallSheet",
  "CallSheetKeyContact",
  "CallSheetCastCall",
  "CallSheetEmergencyContact",
  "CallSheetMeal",
  "CallSheetVehicle",
  "CallSheetNote",
  "CallSheetRecipient",
  "TalentCallSheet",
  "TalentCall",
  "TalentCallSheetRecipient",
  "CrewCall",
  "ShotList",
  "Shot",
  "ShotCastAssignment",
  "ShotCreativeRef",
  "ScheduleDay",
  "ScheduleCrewAssignment",
  "ScheduleEquipmentAssignment",
  "ShootDaySchedule",
  "ScheduleBlock",
  "Treatment",
  "TreatmentFile",
  "TreatmentSlide",
  "Script",
  "ScriptFile",
  "ReferenceItem",
  "Board",
  "BoardElement",
  "SafetyPlan",
  "SafetyRisk",
  "SafetyEquipment",
  "SafetyCertification",
  "SafetyFile",
  "TaskBoard",
  "Task",
  "TaskChecklistItem",
  "TaskTemplate",
  "TaskTemplateItem",
  "CalendarFeed",
  "CalendarFeedEvent",
  "CalendarEvent",
  "CalendarSubscription",
  "MediaDrive",
  "Deliverable",
  "DeliverableVersion",
  "ReviewNote",
  "ReviewLink",
  "BillingMilestoneDeliverable",
  "ProjectFile",
  // Scoped, despite being reached by an unscoped token: lib/public-tokens
  // resolves the token to tenant coordinates and every later read happens
  // inside withTenant, exactly like CompanyDocumentShare.
  "ProjectFileShare",
  "TravelBooking",
  "DailyProductionReport",
  "DPRSetup",
  "MealEvent",
  "CompanyMove",
  "HotCostEntry",
  "HotCostSnapshot",
  "SetIssue",
  "WeatherEvent",
  "AssistantRun",
  "AssistantMessage",
  "ProjectAuditRun",
  "ProjectReadinessSnapshot",
  "ProjectRisk",
  "ProjectBlocker",
  "ProjectDecision",
  "ProjectDependencyChain",
  "ProjectAccuracyIssue",
  "ProjectAutomationDraft",
  "ProjectPhaseGateOverride",
  // Money (GLM Admin clone, module 4)
  "CashPosition",
  "BurdenProfile",
  "ProjectBudget",
  "BudgetLineItem",
  "BudgetScenario",
  "FundingStatus",
  "FundingMilestone",
  "VendorCommitment",
  "PurchaseOrder",
  "VendorInvoice",
  "VendorPaymentStatus",
  "CommitmentLedgerEntry",
  "RevenueLedgerEntry",
  "EFCSnapshot",
  "ActualizationEntry",
  "ChangeOrder",
  "ApprovalChain",
  "ApprovalStep",
  "ApprovalDecision",
  "ApprovalMemo",
  "ExtraApproval",
  "PayrollPacket",
  "Packet",
  "PreferredRateHistory",
  "ScopeChange",
  "CostExposure",
  "PortalTask",
  "PortalNotification",
  "ClientUser",
  "ClientSession",
  "ClientProjectAccess",
  "ClientAccessCode",
  "ClientPortalConfig",
  "PortalAsset",
  "DownloadableFile",
  "ApprovalHold",
  "BlogPost",
  "SalesTargetAccount",
  "SalesSignal",
  "SalesPlaybookRun",
  "SalesTouch",
  "SalesOutreachSequence",
  "SalesOutreachSequenceStep",
  "SalesSendReservation",
  "SalesWebhookReceipt",
  "SalesInboundProof",
  "SalesOutcome",
  "SalesLearningMemory",
  "OpportunityAssistantRun",
  "OpportunityMessage",
  "VersionVariant",
  "LocalizationVariant",
  "LegalCopyVariant",
  "TrafficPackage",
  "QCPass",
  "DeliveryReceipt",
  "RightsWindow",
  "ExpirationEvent",
  "AssetIdentifier",
  "OverageRequest",
  "OverageTransition",
  "WrapPacket",
  "OpenIssue",
  "ActualizationSummary",
  "VendorCloseout",
  "PayrollCloseout",
  "BillingReadinessSnapshot",
  "CollectionNote",
  "ReleaseHold",
  "ArchiveRecord",
  "LearningCapture",
  "ClientInvoice",
  "ClientInvoiceLineItem",
  "ClientInvoicePayment",
  "ReimbursableExpense",
  // The workspace's connected Stripe account, used to collect client deposits.
  // Scoped like QuickBooksConnection beside it: one row per workspace, and the
  // Connect webhook's tenant-blind lookup goes through the quarantined
  // resolver in lib/public-tokens.ts rather than around the extension.
  "TenantPaymentAccount",
  "QuickBooksConnection",
  "QbAccountMap",
  "QbTermMap",
  "QbReconcileAlert",
  "QBSyncLog",
  "QboSnapshot",
  // Outgoing webhooks + Slack (lib/webhooks.ts)
  "WebhookEndpoint",
  "WebhookDelivery",
  // Plaid bank feeds, read-only (lib/plaid.ts)
  "PlaidItem",
  "PlaidAccount",
  "PlaidTransaction",
  // Live Google Sheets workbook, export only (lib/google-sheets-workbook.ts)
  "GoogleSheetsWorkbook",
  "PlaidTransactionReview",
  "PlaidMerchantRule",
  "PlaidFinanceSettings",
  // Resources (GLM Admin clone, module 5)
  "VendorCategory",
  "VendorQuote",
  "VendorQuoteLineItem",
  "LocationPhoto",
  "LocationAgreement",
  "ProjectLocation",
  "LocationListing",
  "ProjectEquipment",
  "ShotEquipmentRef",
  "GearItem",
  "Avail",
  "Hold",
  "Booking",
  "Permit",
  "PermitRequirement",
  "InsuranceRequest",
  "COIRecord",
  "LodgingBooking",
  "LocationVisit",
  "CinematographyPlan",
  "CinematographyPlanVersion",
  "CinematographyPlanAction",
  "CinematographyGearSuggestion",
  "CinematographyPlanNote",
  // Documents (GLM Admin clone, module 6)
  "DocumentTemplate",
  "Document",
  "Signature",
  "CrewInvoice",
  "DealMemo",
  "StartworkPacket",
  // Library (GLM Admin clone, module 7)
  "CompanyDocument",
  "CompanyDocumentShare",
  // System / Integrations (GLM Admin clone, module 10)
  "TenantIntegration",
  // One-time OAuth code claims, so a duplicate callback cannot re-exchange.
  "OAuthCodeClaim",
  // Session registry (authority isolation). Scoped because a session is
  // issued for ONE workspace: an owner listing or revoking sessions must see
  // only their own workspace's, and the extension guarantees that without the
  // route having to remember a tenantId filter.
  "UserSession",
]);

/**
 * Intentionally global, extension-exempt. Exemptions:
 *  - PlanTier: pricing is product data, not tenant data.
 *  - StripeEvent: idempotency ledger keyed by Stripe's global event id,
 *    written by the webhook before a tenant is resolvable.
 *  - MarketingLead: public marketing-site lead capture (Gate-0 growth,
 *    wave 0); captured pre-tenant, PE is the recipient.
 *  - EstimatorShare: public estimator share links (Gate-0 growth, wave 0);
 *    standalone /estimator output with no tenant context, token-resolved.
 * (The pgvector KB is also platform-global but lives OUTSIDE Prisma on the
 *  raw pg pool: see lib/estimator-kb.ts.)
 */
export const PLATFORM_MODELS: ReadonlySet<string> = new Set([
  // Public-endpoint rate limiting: IP+action ledger, pre-tenant by nature
  // (GLM Admin clone, module 1, donor lib/rate-limit.ts).
  "ApiRateLimit",
  // OAuth dynamic client registration (RFC 7591): a client such as the Claude
  // app registers before anyone signs in, so no workspace exists yet. It holds
  // a name and redirect URIs, never tenant data, and grants nothing until a
  // signed-in admin approves it as an OAuthGrant, which is scoped.
  "OAuthClient",
  "PlanTier",
  "StripeEvent",
  // Native login identity (2026-07-09, no Clerk): email is the global login
  // key resolved before any tenant is known; tenant access still requires a
  // per-tenant Membership row.
  "AuthUser",
  // Password recovery authenticates the same global identity before a
  // workspace can be selected. The hash-only token grants no tenant access;
  // a valid Membership is still required before a session can be issued.
  "PasswordResetToken",
  // Persistent login lockout, keyed by the normalized email typed at the
  // login form. Pre-tenant by nature (the password has not been checked yet)
  // and written for unknown emails too, so it never confirms an account.
  "LoginThrottle",
  // Two-step sign-in (TOTP + recovery codes) belongs to the global AuthUser
  // identity: it is checked after the password and before any session or
  // workspace exists. Encrypted secret and hash-only codes; no tenant data.
  "UserMfa",
  "MfaRecoveryCode",
  // Public marketing-site lead capture (Gate-0 growth, wave 0): captured
  // pre-tenant from the public marketing funnel; PE is the recipient, not
  // a tenant's own scoped business data.
  "MarketingLead",
  // Public estimator share links (Gate-0 growth, wave 0): output of the
  // standalone /estimator tool, generated with no tenant context; resolved
  // by its own unguessable token, not a tenant relationship.
  "EstimatorShare",
  // Cron concurrency lock. The scheduled routes sweep EVERY tenant in one
  // invocation, so what needs serialising is the sweep, which is resolved
  // before any tenant scope is entered and belongs to no single tenant. The
  // row holds a key and a timestamp, never tenant data.
  "WorkflowLock",
  // Unverified self-serve signup. Pre-tenant by nature: the Tenant does not
  // exist until the emailed token is consumed, so this row cannot be scoped
  // to one. Hash-only token; it grants no tenant access by itself.
  "SignupRequest",
  // Global AI spend ledger for the cross-tenant circuit breaker. Carries no
  // tenant identifier at all: it exists so the platform can answer "how much
  // has trial traffic cost in this window" without a tenant scope and without
  // an unscoped client. Per-workspace detail is the SCOPED AiSpendEntry.
  "AiSpendLedger",
  // Email delivery ledger. A Resend webhook carries only Resend's message id,
  // so the row must be findable before any tenant is known, and signup, beta
  // invite and password-recovery mail is sent with no tenant at all. The row
  // records the ambient tenantId; tenant pages filter on it explicitly.
  "EmailSend",
  "EmailEvent",
]);
