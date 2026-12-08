import { Events } from "./analytics-events";
import type { EstimateResponseResult } from "./estimate-response";
import { logError } from "./logger";
import { prisma } from "./prisma";
import { isEmailAccepted, sendEmail } from "./resend-client";
import type { SendEmailPayload, SendEmailResult } from "./resend-client";
import { trackServerEvent } from "./server-analytics";

const PLATFORM_MAIL_FROM =
  process.env.PE_MAIL_FROM ??
  "Production Engine <no-reply@production-engine.com>";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

interface EstimateResponseNotificationContext {
  companyName: string;
  from: string;
  bcc: string | null;
  owners: Array<{ id: string; email: string }>;
}

export interface EstimateResponseNotificationDependencies {
  loadContext: () => Promise<EstimateResponseNotificationContext>;
  send: (payload: SendEmailPayload) => Promise<SendEmailResult>;
  recordFailure: (context: Record<string, unknown>, error: unknown) => void;
}

export interface EstimateResponseNotificationReport {
  recipientCount: number;
  acceptedCount: number;
  failureCount: number;
}

async function loadNotificationContext(): Promise<EstimateResponseNotificationContext> {
  const [mailConfig, owners] = await Promise.all([
    prisma.tenantConfig.findFirst({
      select: { companyName: true, resendSenderEmail: true, bccEmail: true },
    }),
    prisma.membership.findMany({
      where: { role: "OWNER", status: "ACTIVE" },
      orderBy: { createdAt: "asc" },
      select: { id: true, email: true },
    }),
  ]);
  return {
    companyName: mailConfig?.companyName ?? "Production Engine",
    from: mailConfig?.resendSenderEmail ?? PLATFORM_MAIL_FROM,
    bcc: mailConfig?.bccEmail ?? null,
    owners,
  };
}

const DEFAULT_NOTIFICATION_DEPENDENCIES: EstimateResponseNotificationDependencies = {
  loadContext: loadNotificationContext,
  send: (payload) =>
    sendEmail(payload, { route: "estimate-response notification" }),
  recordFailure: (context, error) =>
    logError({ route: "estimate-response notification", ...context }, error),
};

/**
 * Notify each active owner separately. A failure is recorded with the owner
 * membership id and provider state, never the client message or recipient
 * address. The committed decision is never thrown away for a side effect.
 */
export async function deliverEstimateResponseNotifications(
  result: EstimateResponseResult,
  dependencies: EstimateResponseNotificationDependencies =
    DEFAULT_NOTIFICATION_DEPENDENCIES,
): Promise<EstimateResponseNotificationReport> {
  let context: EstimateResponseNotificationContext;
  try {
    context = await dependencies.loadContext();
  } catch (error) {
    dependencies.recordFailure(
      { reason: "notification_context_unavailable", deliveryAccepted: false },
      error,
    );
    return { recipientCount: 0, acceptedCount: 0, failureCount: 1 };
  }

  if (context.owners.length === 0) {
    dependencies.recordFailure(
      { reason: "missing_active_owner_recipient", deliveryAccepted: false },
      new Error("Workspace has no active owner notification recipient"),
    );
    return { recipientCount: 0, acceptedCount: 0, failureCount: 1 };
  }

  const companyName = context.companyName;
  const approved = result.status === "ACCEPTED";
  const revised = result.status === "REVISION_REQUESTED";
  const responseLabel = approved
    ? "approved"
    : revised
      ? "requested changes on"
      : "commented on";
  const subject = `[${companyName}] ${result.contactName ?? "Client"} ${responseLabel} ${result.estimateNumber ?? "estimate"}`;
  const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 600px; margin: 0 auto; color: #333;">
        <p style="font-size: 11px; letter-spacing: 3px; color: #999; margin: 0 0 8px 0;">${escapeHtml(companyName.toUpperCase())}</p>
        <h2 style="margin: 0 0 16px 0;">${approved ? "Estimate approved" : revised ? "Revision requested" : "Client comment"}</h2>
        <p><strong>Estimate:</strong> ${escapeHtml(result.estimateNumber ?? "Estimate")} - ${escapeHtml(result.title)}</p>
        <p><strong>Client:</strong> ${escapeHtml(result.contactName ?? "Unknown")}${result.contactEmail ? ` (${escapeHtml(result.contactEmail)})` : ""}</p>
        ${result.message ? `<p><strong>Message:</strong></p><blockquote style="margin: 8px 0; padding: 12px 16px; border-left: 3px solid #a56a43; background: #faf6f0;">${escapeHtml(result.message)}</blockquote>` : ""}
      </div>
    `;

  let acceptedCount = 0;
  let failureCount = 0;
  for (const owner of context.owners) {
    const ownerEmail = owner.email.trim();
    if (!ownerEmail) {
      failureCount += 1;
      dependencies.recordFailure(
        {
          ownerMembershipId: owner.id,
          reason: "missing_owner_email",
          deliveryState: "missing_recipient",
          deliveryAccepted: false,
        },
        new Error("Active owner notification email is unavailable"),
      );
      continue;
    }
    try {
      const sent = await dependencies.send({
        from: context.from,
        to: ownerEmail,
        ...(context.bcc ? { bcc: context.bcc } : {}),
        subject,
        html,
      });
      if (isEmailAccepted(sent)) {
        acceptedCount += 1;
      } else {
        failureCount += 1;
        dependencies.recordFailure(
          {
            ownerMembershipId: owner.id,
            deliveryState: sent.deliveryState,
            deliveryAccepted: false,
          },
          new Error(sent.error ?? "Response notification was not accepted"),
        );
      }
    } catch (error) {
      failureCount += 1;
      dependencies.recordFailure(
        {
          ownerMembershipId: owner.id,
          deliveryState: "failed",
          deliveryAccepted: false,
        },
        error,
      );
    }
  }

  return {
    recipientCount: context.owners.length,
    acceptedCount,
    failureCount,
  };
}

/**
 * Post-commit effects shared by the JSON API and the server-rendered form.
 * Provider or analytics failures never counterfeit or roll back the decision.
 */
export async function emitEstimateResponseEffects(
  result: EstimateResponseResult,
  publicToken: string,
) {
  if (result.idempotent) return;

  if (result.status === "ACCEPTED") {
    trackServerEvent(
      Events.ESTIMATE_ACCEPTED,
      {
        distinctId: result.contactId ?? publicToken,
        tenantId: result.tenantId,
      },
      {
        estimateId: result.estimateId,
        estimateTotalCents: result.totalCents,
        projectCreated: result.projectCreated,
        hasMessage: Boolean(result.message),
      },
    );
  }

  await deliverEstimateResponseNotifications(result);
}
