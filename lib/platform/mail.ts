/**
 * Platform front-door intake address, the SaaS's own marketing/auth/legal
 * surfaces, not tenant data. Per-tenant intake/sender addresses stay in
 * TenantConfig. This module is the single sanctioned home for the platform
 * address and is allowlisted per-rule in scripts/check-de-glm.mjs.
 */
export const PLATFORM_INTAKE_EMAIL = "intake@production-engine.com";

/**
 * Where people reach a person for help, and where security reports go.
 * support@ and security@production-engine.com do not exist on the domain's
 * mail host (a test to both bounced on 2026-09-30), so both route to the
 * intake inbox, which receives mail. Point them at dedicated addresses here
 * once those exist, after a test send to each comes back without a bounce.
 */
export const PLATFORM_SUPPORT_EMAIL = PLATFORM_INTAKE_EMAIL;
export const PLATFORM_SECURITY_EMAIL = PLATFORM_INTAKE_EMAIL;

/**
 * Where a reply to a platform email lands. Platform mail goes out from a
 * no-reply sender, and a message that invites a reply has to give the reply
 * somewhere to go: a person, not a mailbox nobody reads. Set PE_MAIL_REPLY_TO
 * in each deployment to the inbox that should get replies and platform alerts.
 * The fallback is the intake inbox, so no personal address lives in source.
 */
export const PLATFORM_REPLY_TO_EMAIL =
  process.env.PE_MAIL_REPLY_TO?.trim() || PLATFORM_INTAKE_EMAIL;
