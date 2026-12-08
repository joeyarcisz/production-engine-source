/**
 * Resend client singleton + sendEmail wrapper.
 *
 * One Resend instance per process (lazy-initialized). The wrapper:
 *   1. Logs every Resend error through logError with the calling route.
 *   2. Returns a uniform { id, error, deliveryState } shape so callers can
 *      render UI without a try/catch dance, or pass throwOnError when they'd
 *      rather propagate.
 *   3. Returns an explicit unavailable result when no mail backend is
 *      configured, so callers never confuse a skipped send with acceptance.
 *
 * PE seam vs the donor: from-addresses are tenant data (TenantConfig) or the
 * platform env default, and there is NO platform-wide bcc: a tenant opts
 * into its own oversight copy via TenantConfig.bccEmail.
 */
import { Resend } from "resend";
import { logError } from "@/lib/logger";
import { getTenant } from "@/lib/tenant-context";
import { reserveEmailRecipients, UsageCapError } from "@/lib/billing/usage-caps";
import {
  isUndeliverableAddress,
  recordEmailSend,
  type EmailRef,
} from "@/lib/email-ledger";

let _resend: Resend | null = null;

export function getResend(): Resend {
  if (!_resend) {
    const key = process.env.RESEND_API_KEY;
    if (!key) {
      throw new Error("RESEND_API_KEY not set");
    }
    _resend = new Resend(key);
  }
  return _resend;
}

/** PE seam: from-addresses are TENANT DATA (TenantConfig.resendSenderEmail)
 * or the platform default (env PE_MAIL_FROM), never code literals. */
export type EmailFromAddress = string;

export interface SendEmailPayload {
  from: EmailFromAddress;
  to: string | string[];
  subject: string;
  html?: string;
  text?: string;
  replyTo?: string;
  bcc?: string | string[];
  cc?: string | string[];
  headers?: Record<string, string>;
  attachments?: Array<{ filename: string; content: Buffer | string }>;
}

export interface SendEmailOptions {
  /** Route identifier for structured logging. Required so errors are traceable. */
  route: string;
  /** When true, re-throw on Resend errors. Default false (returns { error }). */
  throwOnError?: boolean;
  /** What the email is about, so its delivery can be shown on that record. */
  ref?: EmailRef;
  /**
   * Platform mail must set this explicitly; every other send inside a
   * workspace counts toward the cap.
   */
  platform?: boolean;
}

function addressCount(value: string | string[] | undefined): number {
  if (!value) return 0;
  return Array.isArray(value) ? value.length : 1;
}

export function isPlatformEmail(options: SendEmailOptions): boolean {
  return options.platform === true;
}

export interface SendEmailResult {
  id: string | null;
  error: string | null;
  deliveryState:
    | "accepted"
    | "unavailable"
    | "rejected"
    | "unconfirmed"
    | "failed";
}

interface ResendResponseLike {
  data?: { id?: string | null } | null;
  error?: { message?: string | null } | null;
}

export function classifyResendResponse(
  result: ResendResponseLike,
): SendEmailResult {
  if (result.error) {
    return {
      id: null,
      error: result.error.message?.trim() || "Email provider rejected the message",
      deliveryState: "rejected",
    };
  }

  const id = result.data?.id?.trim() || null;
  if (!id) {
    return {
      id: null,
      error: "Email provider did not return an acceptance id",
      deliveryState: "unconfirmed",
    };
  }

  return { id, error: null, deliveryState: "accepted" };
}

export function isEmailAccepted(
  result: SendEmailResult,
): result is SendEmailResult & {
  id: string;
  error: null;
  deliveryState: "accepted";
} {
  return result.deliveryState === "accepted" && Boolean(result.id) && result.error === null;
}

export function emailDeliveryFailureStatus(result: SendEmailResult): 502 | 503 {
  return result.deliveryState === "unavailable" ? 503 : 502;
}

export async function sendEmail(
  payload: SendEmailPayload,
  options: SendEmailOptions = { route: "unknown" },
): Promise<SendEmailResult> {
  // Public intake may still persist without email, but the send result itself
  // must never claim acceptance when the provider is unavailable.
  if (!process.env.RESEND_API_KEY) {
    const result: SendEmailResult = {
      id: null,
      error: "Email service not configured",
      deliveryState: "unavailable",
    };
    logError(
      { route: options.route, skipped: "RESEND_API_KEY not set" },
      new Error("sendEmail skipped: no mail backend configured"),
    );
    if (options.throwOnError) throw new Error(result.error ?? "Email service not configured");
    return result;
  }
  // Reserved demo domains (.example and friends) can never receive mail.
  // Sending there only earns a bounce against the sender's reputation.
  const recipients = Array.isArray(payload.to) ? payload.to : [payload.to];
  if (recipients.length > 0 && recipients.every(isUndeliverableAddress)) {
    const result: SendEmailResult = {
      id: null,
      error: "That address is a placeholder and can never receive email",
      deliveryState: "rejected",
    };
    if (options.throwOnError) throw new Error(result.error ?? "Undeliverable address");
    return result;
  }
  // Every address the message goes to, cc and bcc included, is one email
  // against a workspace's monthly cap (lib/billing/usage-caps.ts). Platform
  // mail counts as none, here and in the ledger row it leaves behind.
  const platform = isPlatformEmail(options);
  const counted = platform
    ? 0
    : Math.max(addressCount(payload.to) + addressCount(payload.cc) + addressCount(payload.bcc), 1);
  // Mail sent with no workspace in context has nothing to count against and
  // is not capped here.
  const capTenantId = platform ? null : getTenant()?.tenantId ?? null;
  if (capTenantId) {
    try {
      await reserveEmailRecipients(capTenantId, counted);
    } catch (err) {
      if (err instanceof UsageCapError) {
        if (options.throwOnError) throw err;
        return { id: null, error: err.message, deliveryState: "rejected" };
      }
      // The cap could not be checked, so the send waits: an unchecked send is
      // one the workspace might not have room for.
      logError({ route: options.route, cap: "email" }, err);
      if (options.throwOnError) throw err;
      return { id: null, error: "The email could not be sent right now. Try again shortly.", deliveryState: "failed" };
    }
  }
  try {
    const resend = getResend();
    // PE seam: the donor bcc'd the owner on every send (single-tenant
    // oversight). Multi-tenant: cross-tenant bcc is a privacy hole; callers
    // pass TenantConfig.bccEmail explicitly when a tenant wants copies.
    const payloadWithCopies = payload;
    // Resend's send() type accepts a wider shape than ours, the cast is to
    // pass the union-typed `from` through without weakening the call site.
    const result = await resend.emails.send(
      payloadWithCopies as unknown as Parameters<typeof resend.emails.send>[0],
    );
    const delivery = classifyResendResponse(result);
    if (!isEmailAccepted(delivery)) {
      logError(
        {
          route: options.route,
          deliveryState: delivery.deliveryState,
          resendError: result.error ?? undefined,
        },
        new Error(delivery.error ?? "Email provider did not accept the message"),
      );
      if (options.throwOnError) {
        throw new Error(`Resend: ${delivery.error}`);
      }
      return delivery;
    }
    await recordEmailSend({
      providerId: delivery.id,
      route: options.route,
      to: payload.to,
      subject: payload.subject,
      ref: options.ref,
      recipientCount: counted,
    });
    return delivery;
  } catch (err) {
    logError({ route: options.route }, err);
    if (options.throwOnError) throw err;
    const message = err instanceof Error ? err.message : "unknown send error";
    return { id: null, error: message, deliveryState: "failed" };
  }
}
