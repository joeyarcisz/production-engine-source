/**
 * Transactional emails for the public Crew Profile intake (/crew-profile).
 *
 * Two sends per submission:
 *  1. Workspace-owner notification: who submitted and what they entered, so a
 *     new crew profile is never invisible.
 *  2. Thank-you to the crew member (only when an email was provided), with the
 *     tenant's optional oversight copy.
 *
 * Plain-text bodies (mirrors the donor admin's lib/crew-email.ts, which is
 * not a file in this tree). The typed sendEmail wrapper keeps provider
 * acceptance explicit for the caller.
 */
import { isEmailAccepted, sendEmail } from "@/lib/resend-client";
import type { CrewProfileOutcome } from "@/lib/crew-profile";

/** PE seam: sender + recipients are TENANT DATA, resolved by the caller
 * (TenantConfig.resendSenderEmail / owner membership email) with a platform
 * env default. Nothing here is a mailbox literal. */
function platformFrom(): string {
  return process.env.PE_MAIL_FROM ?? "Production Engine <no-reply@production-engine.com>";
}

export interface CrewIntakeEmailInput {
  name: string | null;
  email: string | null;
  phone: string | null;
  instagram: string | null;
  website: string | null;
  /** Day rate in dollars, exactly as the visitor typed it (e.g. "750"). */
  dayRate: string | null;
  /** Kit fee in dollars, exactly as the visitor typed it (e.g. "150"). */
  kitFee: string | null;
  gearNotes: string | null;
  outcome: CrewProfileOutcome;
}

export interface CrewIntakeEmailResult {
  /** Resend id for the thank-you to the crew member, null if not sent. */
  thankYouId: string | null;
  /** Resend id for the owner notification, null if it failed. */
  ownerId: string | null;
  /** Resend error for the thank-you, null if it sent or was not attempted. */
  thankYouError: string | null;
  /** Resend error for the owner notification, null if it sent. */
  ownerError: string | null;
}

function firstName(name: string | null): string {
  if (!name) return "there";
  return name.trim().split(/\s+/)[0] || "there";
}

function field(value: string | null | undefined): string {
  const v = value?.trim();
  return v ? v : "(not provided)";
}

function outcomeLabel(outcome: CrewProfileOutcome): string {
  if (outcome === "created") return "New contact created";
  if (outcome === "updated") return "Matched an existing contact, filled blanks";
  return "Matched an existing contact, no new info";
}

/** Subject suffix: the most identifiable thing we have about the submitter. */
function subjectLabel(input: CrewIntakeEmailInput): string {
  return (
    input.name?.trim() ||
    input.email?.trim() ||
    input.phone?.trim() ||
    input.instagram?.trim() ||
    "unknown"
  );
}

export function buildThankYouText(name: string | null, companyName: string): string {
  return [
    `Hey ${firstName(name)},`,
    ``,
    `Thanks for filling out your crew profile with ${companyName}. We have your details.`,
    ``,
    `We will be reaching out about upcoming jobs soon. Looking forward to talking with you about upcoming work.`,
    ``,
    `The ${companyName} Team`,
    
  ].join("\n");
}

export function buildOwnerText(input: CrewIntakeEmailInput): string {
  return [
    `A crew profile was just submitted through your workspace's crew form.`,
    ``,
    `Name:       ${field(input.name)}`,
    `Email:      ${field(input.email)}`,
    `Phone:      ${field(input.phone)}`,
    `Instagram:  ${field(input.instagram)}`,
    `Website:    ${field(input.website)}`,
    `Day rate:   ${input.dayRate?.trim() ? `$${input.dayRate.trim()}` : "(not provided)"}`,
    `Kit fee:    ${input.kitFee?.trim() ? `$${input.kitFee.trim()}/day` : "(not provided)"}`,
    `Gear notes: ${field(input.gearNotes)}`,
    ``,
    `Record: ${outcomeLabel(input.outcome)}`,
    ``,
    `Review new crew profiles in the admin People directory.`,
  ].join("\n");
}

/**
 * Send the owner notification and (when an email exists) the crew thank-you.
 * Never throws: each send returns { id, error } and we surface the ids so the
 * caller can record them on the Activity trail. Email failure must not fail
 * the submission (the DB write already happened).
 */
export async function sendCrewIntakeEmails(
  input: CrewIntakeEmailInput,
  tenant: {
    /** Where the owner notification goes: the workspace owner's email. */
    ownerEmail: string;
    /** Tenant display name for the thank-you copy + subject. */
    companyName: string;
    /** TenantConfig.resendSenderEmail when set; platform default otherwise. */
    from?: string | null;
    /** TenantConfig.bccEmail: the tenant's OWN oversight copy, optional. */
    bcc?: string | null;
  },
): Promise<CrewIntakeEmailResult> {
  const from = tenant.from?.trim() || platformFrom();
  const owner = await sendEmail(
    {
      from,
      to: tenant.ownerEmail,
      subject: `New crew profile: ${subjectLabel(input)}`,
      text: buildOwnerText(input),
    },
    { route: "crew-intake-email:owner" },
  );

  let thankYouId: string | null = null;
  let thankYouError: string | null = null;
  if (input.email?.trim()) {
    const thanks = await sendEmail(
      {
        from,
        to: input.email.trim(),
        ...(tenant.bcc?.trim() ? { bcc: tenant.bcc.trim() } : {}),
        subject: `Thanks for your crew profile | ${tenant.companyName}`,
        text: buildThankYouText(input.name, tenant.companyName),
      },
      { route: "crew-intake-email:thank-you" },
    );
    thankYouId = isEmailAccepted(thanks) ? thanks.id : null;
    thankYouError = thanks.error;
  }

  return {
    thankYouId,
    ownerId: isEmailAccepted(owner) ? owner.id : null,
    thankYouError,
    ownerError: owner.error,
  };
}
