"use client";

import { useRef, useState, useTransition, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { copyText as copyToClipboard } from "@/lib/clipboard";
import type { CallSheetAffiliateInvitation, CallSheetAffiliateProgram } from "@/lib/callsheet-affiliate-admin";
import {
  createAffiliateInvitationAction,
  createAffiliatePayoutPreviewAction,
  refreshAffiliateStripeReadinessAction,
  reissueAffiliateInvitationAction,
  retryAffiliateTransferAction,
  revokeAffiliateInvitationAction,
  rotateAffiliatePortalAccessAction,
  submitAffiliateTransferAction,
  updateAffiliateTaxReviewAction,
} from "./actions";
import { Card, Stat, StatusBadge } from "../ui";

const AFFILIATE_TAX_CONFIRMATION =
  "I CONFIRM THE CURRENT STRIPE TAX RECORD WAS REVIEWED" as const;

type Props = { initialProgram: CallSheetAffiliateProgram | null; loadError: string | null };
type NoticeState = { tone: "success" | "error" | "info"; text: string };
type ActionFailure = { ok: false; code: string; message: string };
type ActionResponse<T> = { ok: true; result: T } | ActionFailure;
type OneTimeCapability =
  | { kind: "invite"; url: string; invitationId: string; ownerLabel: string }
  | { kind: "portal"; url: string; invitationId: string; ownerLabel: string };

const primaryButton: CSSProperties = {
  minHeight: 42,
  border: "1px solid #40382f",
  borderRadius: 7,
  background: "#2f2922",
  color: "#fffaf2",
  padding: "9px 15px",
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
};
const secondaryButton: CSSProperties = {
  ...primaryButton,
  borderColor: "#cbbda8",
  background: "#fffaf2",
  color: "#2f2922",
};
const dangerButton: CSSProperties = {
  ...secondaryButton,
  borderColor: "#d1a19c",
  color: "#7d302b",
};
const field: CSSProperties = {
  width: "100%",
  minHeight: 42,
  border: "1px solid #bfb29a",
  borderRadius: 7,
  background: "#fff",
  padding: "9px 11px",
  color: "#2f2922",
  fontSize: 13,
};
const muted: CSSProperties = { margin: 0, color: "#746b5f", fontSize: 12, lineHeight: 1.5 };

export default function AffiliateControlClient({ initialProgram, loadError }: Props) {
  const router = useRouter();
  return (
    <AffiliateControlView
      initialProgram={initialProgram}
      loadError={loadError}
      refreshPage={() => router.refresh()}
    />
  );
}

export function AffiliateControlView({
  initialProgram,
  loadError,
  refreshPage,
}: Props & { refreshPage: () => void }) {
  const [ownerLabel, setOwnerLabel] = useState("");
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [capability, setCapability] = useState<OneTimeCapability | null>(null);
  const [copyState, setCopyState] = useState("idle");
  const [isRefreshing, startRefresh] = useTransition();
  const operationKeys = useRef(new Map<string, string>());

  const program = initialProgram;
  const canCreate = Boolean(
    program?.activation.invitationsActive
    && program.activation.invitationBlockerCode === null
    && program.slots.available > 0,
  );

  function refresh() {
    startRefresh(refreshPage);
  }

  function operationKey(operation: string): string {
    const existing = operationKeys.current.get(operation);
    if (existing) return existing;
    const key = crypto.randomUUID();
    operationKeys.current.set(operation, key);
    return key;
  }

  async function perform<T>(
    operation: string,
    request: () => Promise<ActionResponse<T>>,
    onSuccess: (result: T) => void,
  ) {
    setPendingAction(operation);
    setNotice(null);
    try {
      const response = await request();
      if (!response.ok) {
        setNotice({ tone: "error", text: response.message });
        if (isDefinitiveFailure(response.code)) operationKeys.current.delete(operation);
        return;
      }
      operationKeys.current.delete(operation);
      onSuccess(response.result);
      refresh();
    } catch {
      setNotice({
        tone: "error",
        text: "The result could not be confirmed. Retry this exact action safely. A reload will use any recorded transfer ID for recovery.",
      });
    } finally {
      setPendingAction(null);
    }
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const label = ownerLabel.trim();
    if (!label || !canCreate) return;
    const operation = `create:${label}`;
    setCapability(null);
    setCopyState("idle");
    await perform(
      operation,
      () => createAffiliateInvitationAction({ ownerLabel: label, idempotencyKey: operationKey(operation) }),
      (result) => {
        if (result.kind === "created") {
          setCapability({ kind: "invite", url: result.inviteUrl, invitationId: result.invitation.id, ownerLabel: result.invitation.ownerLabel });
          setOwnerLabel("");
          setNotice({ tone: "success", text: "Invitation created. Copy the one-time setup link now; CallSheet will not show it again." });
        } else {
          setNotice({ tone: "info", text: "This request already created an invitation. Replace its unused link to issue a new one-time capability." });
        }
      },
    );
  }

  async function handleReissue(invitation: CallSheetAffiliateInvitation) {
    const operation = `reissue:${invitation.id}`;
    setCapability(null);
    await perform(
      operation,
      () => reissueAffiliateInvitationAction({ invitationId: invitation.id, idempotencyKey: operationKey(operation) }),
      (result) => {
        if (result.kind === "reissued") {
          setCapability({ kind: "invite", url: result.inviteUrl, invitationId: invitation.id, ownerLabel: invitation.ownerLabel });
          setNotice({ tone: "success", text: "Unused link replaced. The old link no longer works. Copy the replacement now." });
        } else {
          setNotice({ tone: "info", text: "That replacement already completed. Replace it again only if the one-time result was lost." });
        }
      },
    );
  }

  async function handleRevoke(invitation: CallSheetAffiliateInvitation) {
    if (!window.confirm(`Revoke the unused invitation for ${invitation.ownerLabel}? Its link will stop working and its Apple slot will return to inventory.`)) return;
    const operation = `revoke:${invitation.id}`;
    await perform(
      operation,
      () => revokeAffiliateInvitationAction({ invitationId: invitation.id, idempotencyKey: operationKey(operation) }),
      () => {
        if (capability?.invitationId === invitation.id) setCapability(null);
        setNotice({ tone: "success", text: "Unused invitation revoked. No message or transfer was sent." });
      },
    );
  }

  async function handleRotatePortal(invitation: CallSheetAffiliateInvitation) {
    if (!window.confirm(`Rotate private portal access for ${displayName(invitation)}? The current portal link will stop working immediately.`)) return;
    const operation = `portal:${invitation.id}`;
    setCapability(null);
    await perform(
      operation,
      () => rotateAffiliatePortalAccessAction({ invitationId: invitation.id, idempotencyKey: operationKey(operation) }),
      (result) => {
        if (result.kind === "rotated") {
          setCapability({ kind: "portal", url: result.portalUrl, invitationId: invitation.id, ownerLabel: invitation.ownerLabel });
          setNotice({ tone: "success", text: "Private portal access rotated. Copy the replacement now; CallSheet will not show it again." });
        } else {
          setNotice({ tone: "info", text: "That rotation already completed. Rotate again only if the one-time portal result was lost." });
        }
      },
    );
  }

  async function handleStripeRefresh(invitation: CallSheetAffiliateInvitation) {
    const operation = `stripe:${invitation.id}`;
    await perform(
      operation,
      () => refreshAffiliateStripeReadinessAction({ invitationId: invitation.id, idempotencyKey: operationKey(operation) }),
      () => setNotice({ tone: "success", text: `Stripe readiness refreshed for ${displayName(invitation)}.` }),
    );
  }

  async function handleTaxReview(
    invitation: CallSheetAffiliateInvitation,
    status: "READY" | "BLOCKED",
    taxYear: number,
  ) {
    const operation = `tax:${invitation.id}:${taxYear}:${status}`;
    await perform(
      operation,
      () => updateAffiliateTaxReviewAction({
        invitationId: invitation.id,
        idempotencyKey: operationKey(operation),
        taxYear,
        status,
        confirmation: AFFILIATE_TAX_CONFIRMATION,
      }),
      () => setNotice({
        tone: "success",
        text: status === "READY"
          ? `Current Stripe tax record marked reviewed for ${taxYear}. This does not choose or file a tax form.`
          : `Transfers blocked for ${taxYear} pending tax review.`,
      }),
    );
  }

  async function handlePayoutPreview(invitation: CallSheetAffiliateInvitation) {
    const operation = `preview:${invitation.id}`;
    await perform(
      operation,
      () => createAffiliatePayoutPreviewAction({ invitationId: invitation.id, idempotencyKey: operationKey(operation) }),
      (result) => setNotice({
        tone: "success",
        text: `Exact transfer preview created for ${formatUsd(result.payoutPreview.amountCents)}. No funds moved.`,
      }),
    );
  }

  async function handleSubmitTransfer(invitation: CallSheetAffiliateInvitation, confirmation: string) {
    const preview = invitation.creator?.payout.preview;
    if (!preview) return;
    const operation = `submit:${invitation.id}:${preview.id}`;
    await perform(
      operation,
      () => submitAffiliateTransferAction({
        invitationId: invitation.id,
        idempotencyKey: operationKey(operation),
        payoutPreviewId: preview.id,
        expectedAmountCents: preview.amountCents,
        confirmation,
      }),
      (result) => setNotice(transferNotice(result.transfer.status, result.transfer.amountCents, false)),
    );
  }

  async function handleRetryTransfer(invitation: CallSheetAffiliateInvitation, confirmation: string) {
    const transfer = invitation.creator?.payout.latestTransfer;
    if (!transfer || !isRetryableTransfer(transfer.status)) return;
    const operation = `retry:${invitation.id}:${transfer.id}`;
    await perform(
      operation,
      () => retryAffiliateTransferAction({
        invitationId: invitation.id,
        idempotencyKey: operationKey(operation),
        transferId: transfer.id,
        expectedAmountCents: transfer.amountCents,
        confirmation,
      }),
      (result) => setNotice(transferNotice(result.transfer.status, result.transfer.amountCents, true)),
    );
  }

  async function copyText(value: string, stateKey: string, successMessage: string) {
    if (await copyToClipboard(value)) {
      setCopyState(stateKey);
      setNotice({ tone: "success", text: successMessage });
    } else {
      setCopyState("failed");
      setNotice({ tone: "error", text: "Copy was blocked by the browser. Select the visible field and copy it manually." });
    }
  }

  const preparedInvitation = capability?.kind === "invite"
    ? `I would like to invite you to the CallSheet Founding Partner Program. You earn $21 when a customer attributed to your creator-specific Apple offer completes the first paid annual charge. Trials, monthly plans, renewals, and generic links earn $0. Review and accept here: ${capability.url}`
    : "";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {loadError ? <Notice tone="error">{loadError} No owner action was taken.</Notice> : null}
      {program && !program.activation.invitationsActive ? (
        <Notice tone="info"><strong>Invitations are paused.</strong> {activationMessage(program.activation.invitationBlockerCode)}</Notice>
      ) : null}
      {program && !program.activation.payoutsActive ? (
        <Notice tone="info"><strong>Transfers are paused.</strong> {payoutActivationMessage(program.activation.payoutBlockerCode)}</Notice>
      ) : null}
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}

      <Card title="Create creator invitation">
        <p style={{ margin: "0 0 16px", color: "#5d5348", fontSize: 14, lineHeight: 1.55 }}>
          Reserve one Apple offer slot and issue a private setup link. Nothing is emailed automatically.
        </p>
        <form onSubmit={handleCreate} style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "end" }}>
          <label style={{ display: "flex", flex: "1 1 260px", minWidth: 0, flexDirection: "column", gap: 6, fontSize: 13, fontWeight: 650 }}>
            Owner-only creator label
            <input
              value={ownerLabel}
              onChange={(event) => setOwnerLabel(event.target.value)}
              maxLength={120}
              autoComplete="off"
              placeholder="Example: How To Film Weddings"
              disabled={pendingAction?.startsWith("create:")}
              style={field}
            />
          </label>
          <button type="submit" disabled={!ownerLabel.trim() || !canCreate || Boolean(pendingAction)} style={disabledStyle(primaryButton, !ownerLabel.trim() || !canCreate || Boolean(pendingAction))}>
            {pendingAction?.startsWith("create:") ? "Creating invitation…" : "Create creator invitation"}
          </button>
        </form>
        <p style={{ ...muted, marginTop: 8 }}>The creator enters their public name, email, and channel on the CallSheet form.</p>
      </Card>

      {capability ? (
        <Card title={capability.kind === "invite" ? `Copy the one-time setup link for ${capability.ownerLabel}` : `Copy the replacement private portal for ${capability.ownerLabel}`}>
          <Notice tone="info">
            This capability is visible only in this result. Copy it now and send it directly to the intended creator. Do not put a private portal link in public posts.
          </Notice>
          <div style={{ height: 12 }} />
          <CopyField
            label={capability.kind === "invite" ? "Private creator setup link" : "Private creator earnings portal"}
            value={capability.url}
            buttonLabel={copyState === "capability" ? "Copied" : "Copy one-time result"}
            onCopy={() => copyText(capability.url, "capability", "Private capability copied.")}
          />
          {capability.kind === "invite" ? (
            <>
              <div style={{ height: 12 }} />
              <CopyField
                label="Prepared invitation"
                value={preparedInvitation}
                buttonLabel={copyState === "message" ? "Message copied" : "Copy prepared invitation"}
                onCopy={() => copyText(preparedInvitation, "message", "Prepared invitation copied.")}
                multiline
              />
            </>
          ) : null}
        </Card>
      ) : null}

      {program ? (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 250px), 1fr))", gap: 16 }}>
            <Card title="Paid-only rule">
              <ul style={{ margin: 0, paddingLeft: 19, color: "#423a32", fontSize: 13, lineHeight: 1.65 }}>
                <li><strong>$21</strong> for the first verified paid annual charge.</li>
                <li>Trials, generic links, monthly plans, and renewals earn <strong>$0</strong>.</li>
                <li>A refund of that paid charge reverses its commission.</li>
                <li>Every Stripe transfer requires an exact owner confirmation.</li>
              </ul>
            </Card>
            <Card title="Apple offer slots">
              <p style={{ ...muted, marginBottom: 10 }}>{program.slots.available} available of {program.slots.limit} maximum</p>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
                <Stat label="Available" value={program.slots.available} />
                <Stat label="Reserved" value={program.slots.reserved} />
                <Stat label="Assigned" value={program.slots.assigned} />
                <Stat label="Disabled" value={program.slots.disabled} />
              </div>
            </Card>
          </div>

          <Card title={`Creator records (${program.invitations.length})`}>
            {program.invitations.length === 0 ? (
              <p style={{ margin: 0, color: "#5d5348", fontSize: 14 }}>No creator invitations exist. Create one when a verified Apple offer slot is available.</p>
            ) : (
              <div aria-label="Creator affiliate records" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                {program.invitations.map((invitation) => (
                  <CreatorRecord
                    key={invitation.id}
                    invitation={invitation}
                    pendingAction={pendingAction}
                    copiedKey={copyState}
                    payoutsActive={program.activation.payoutsActive}
                    onReissue={handleReissue}
                    onRevoke={handleRevoke}
                    onRotatePortal={handleRotatePortal}
                    onStripeRefresh={handleStripeRefresh}
                    onTaxReview={handleTaxReview}
                    onPayoutPreview={handlePayoutPreview}
                    onSubmitTransfer={handleSubmitTransfer}
                    onRetryTransfer={handleRetryTransfer}
                    onCopyShare={(row) => copyText(row.creator!.shareUrl, `share:${row.id}`, `Public creator link for ${row.creator!.name} copied.`)}
                  />
                ))}
              </div>
            )}
          </Card>
        </>
      ) : null}

      <span role="status" aria-live="polite" style={visuallyHidden}>
        {pendingAction ? "Affiliate owner action in progress." : isRefreshing ? "Refreshing creator affiliate status." : notice?.text ?? ""}
      </span>
    </div>
  );
}

function CreatorRecord({
  invitation,
  pendingAction,
  copiedKey,
  payoutsActive,
  onReissue,
  onRevoke,
  onRotatePortal,
  onStripeRefresh,
  onTaxReview,
  onPayoutPreview,
  onSubmitTransfer,
  onRetryTransfer,
  onCopyShare,
}: {
  invitation: CallSheetAffiliateInvitation;
  pendingAction: string | null;
  copiedKey: string;
  payoutsActive: boolean;
  onReissue: (row: CallSheetAffiliateInvitation) => Promise<void>;
  onRevoke: (row: CallSheetAffiliateInvitation) => Promise<void>;
  onRotatePortal: (row: CallSheetAffiliateInvitation) => Promise<void>;
  onStripeRefresh: (row: CallSheetAffiliateInvitation) => Promise<void>;
  onTaxReview: (row: CallSheetAffiliateInvitation, status: "READY" | "BLOCKED", year: number) => Promise<void>;
  onPayoutPreview: (row: CallSheetAffiliateInvitation) => Promise<void>;
  onSubmitTransfer: (row: CallSheetAffiliateInvitation, confirmation: string) => Promise<void>;
  onRetryTransfer: (row: CallSheetAffiliateInvitation, confirmation: string) => Promise<void>;
  onCopyShare: (row: CallSheetAffiliateInvitation) => Promise<void>;
}) {
  const creator = invitation.creator;
  const busy = Boolean(pendingAction);
  return (
    <article style={{ minWidth: 0, border: "1px solid #d8cdbb", borderRadius: 9, background: "#fffdf9", padding: "16px clamp(12px, 3vw, 18px)" }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 10, alignItems: "start" }}>
        <div style={{ minWidth: 0 }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>{displayName(invitation)}</h3>
          <p style={{ ...muted, marginTop: 4, overflowWrap: "anywhere" }}>
            {creator?.channelUrl ?? invitation.applicant?.channelUrl ?? `Unused invitation expires ${formatDateTime(invitation.expiresAt)}`}
          </p>
        </div>
        <StatusBadge status={invitation.status} />
      </div>

      {invitation.status === "PENDING" && !invitation.applicant ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
          <button type="button" onClick={() => onReissue(invitation)} disabled={busy} style={disabledStyle(secondaryButton, busy)}>
            {pendingAction === `reissue:${invitation.id}` ? "Replacing…" : "Replace unused link"}
          </button>
          <button type="button" onClick={() => onRevoke(invitation)} disabled={busy} style={disabledStyle(dangerButton, busy)}>
            {pendingAction === `revoke:${invitation.id}` ? "Revoking…" : "Revoke unused link"}
          </button>
        </div>
      ) : null}

      {creator ? (
        <>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
            <a href={creator.shareUrl} target="_blank" rel="noreferrer" style={linkButton}>Open public creator page</a>
            <button type="button" onClick={() => onCopyShare(invitation)} style={secondaryButton}>
              {copiedKey === `share:${invitation.id}` ? "Public link copied" : "Copy public creator link"}
            </button>
            <a href={creator.redemptionUrl} target="_blank" rel="noreferrer" style={linkButton}>Open Apple code {creator.redemptionCode}</a>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: 12, marginTop: 16 }}>
            <StatePanel title="Apple verification" status={creator.apple.status} body={appleStateCopy(creator.apple)} />
            <StatePanel title="Stripe recipient" status={creator.stripe.status} body={stripeStateCopy(creator.stripe)} />
            <StatePanel
              title="Owner tax review"
              status={creator.taxReview.status}
              body={creator.taxReview.reviewedAt
                ? `${creator.taxReview.year ?? "No year"} reviewed ${formatDateTime(creator.taxReview.reviewedAt)}.`
                : "Current-year owner review has not been recorded."}
            />
          </div>

          <section aria-label={`Earnings for ${creator.name}`} style={{ marginTop: 16 }}>
            <h4 style={sectionHeading}>Sanitized earnings</h4>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(135px, 1fr))", gap: "8px 14px" }}>
              <Money label="Pending verification" cents={creator.earnings.pendingVerificationCents} />
              <Money label="Earned" cents={creator.earnings.earnedCents} />
              <Money label="Reversed" cents={creator.earnings.reversedCents} />
              <Money label="Pending NET-30" cents={creator.earnings.pendingNet30Cents} />
              <Money label="Available" cents={creator.earnings.availableCents} />
              <Money label="Reserved" cents={creator.earnings.reservedCents} />
              <Money label="Transferred to Stripe" cents={creator.earnings.transferredToStripeCents} />
              <Money label="Negative carry-forward" cents={creator.earnings.negativeCarryForwardCents} />
            </div>
          </section>

          {invitation.actionBlockers.length > 0 ? (
            <section style={{ marginTop: 16 }}>
              <h4 style={sectionHeading}>Current blockers</h4>
              <ul style={{ margin: "7px 0 0", paddingLeft: 18, color: "#6c4c1f", fontSize: 12, lineHeight: 1.55 }}>
                {invitation.actionBlockers.map((blocker) => <li key={blocker}>{actionBlockerCopy(blocker)}</li>)}
              </ul>
            </section>
          ) : null}

          <section style={{ marginTop: 16 }}>
            <h4 style={sectionHeading}>Access and readiness</h4>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
              <button type="button" onClick={() => onRotatePortal(invitation)} disabled={busy} style={disabledStyle(secondaryButton, busy)}>
                {pendingAction === `portal:${invitation.id}` ? "Rotating…" : "Rotate private portal"}
              </button>
              {creator.stripe.status !== "NOT_STARTED" ? (
                <button type="button" onClick={() => onStripeRefresh(invitation)} disabled={busy} style={disabledStyle(secondaryButton, busy)}>
                  {pendingAction === `stripe:${invitation.id}` ? "Refreshing…" : "Refresh Stripe status"}
                </button>
              ) : null}
            </div>
          </section>

          <TaxReviewControl invitation={invitation} pendingAction={pendingAction} payoutsActive={payoutsActive} onTaxReview={onTaxReview} />
          <PayoutControl
            invitation={invitation}
            pendingAction={pendingAction}
            payoutsActive={payoutsActive}
            onPayoutPreview={onPayoutPreview}
            onSubmitTransfer={onSubmitTransfer}
            onRetryTransfer={onRetryTransfer}
          />
        </>
      ) : invitation.status !== "PENDING" ? (
        <p style={{ ...muted, marginTop: 12 }}>No active creator statement is available for this record.</p>
      ) : null}
    </article>
  );
}

function TaxReviewControl({
  invitation,
  pendingAction,
  payoutsActive,
  onTaxReview,
}: {
  invitation: CallSheetAffiliateInvitation;
  pendingAction: string | null;
  payoutsActive: boolean;
  onTaxReview: (row: CallSheetAffiliateInvitation, status: "READY" | "BLOCKED", year: number) => Promise<void>;
}) {
  const taxYear = new Date().getUTCFullYear();
  const [status, setStatus] = useState<"READY" | "BLOCKED">("READY");
  const [confirmation, setConfirmation] = useState("");
  const exact = confirmation === AFFILIATE_TAX_CONFIRMATION;
  const busy = Boolean(pendingAction);
  return (
    <section style={{ marginTop: 16, borderTop: "1px solid #e7dfd2", paddingTop: 16 }}>
      <h4 style={sectionHeading}>Record {taxYear} tax review</h4>
      <p style={{ ...muted, marginTop: 6 }}>
        Review the current authoritative Stripe tax record first. This acknowledgement is not tax advice and does not file or choose a tax form.
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))", gap: 8, marginTop: 10 }}>
        <label style={fieldLabel}>
          Review result
          <select value={status} onChange={(event) => setStatus(event.target.value as "READY" | "BLOCKED")} disabled={busy || !payoutsActive} style={field}>
            <option value="READY">Ready</option>
            <option value="BLOCKED">Blocked</option>
          </select>
        </label>
        <label style={fieldLabel}>
          Type the exact acknowledgement
          <input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="off" spellCheck={false} disabled={busy || !payoutsActive} placeholder={AFFILIATE_TAX_CONFIRMATION} style={{ ...field, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 11 }} />
        </label>
      </div>
      <button
        type="button"
        onClick={() => onTaxReview(invitation, status, taxYear)}
        disabled={!exact || busy || !payoutsActive}
        style={{ ...disabledStyle(secondaryButton, !exact || busy || !payoutsActive), marginTop: 9 }}
      >
        {pendingAction?.startsWith(`tax:${invitation.id}:`) ? "Recording review…" : status === "READY" ? "Record tax review ready" : "Block transfers for tax review"}
      </button>
    </section>
  );
}

function PayoutControl({
  invitation,
  pendingAction,
  payoutsActive,
  onPayoutPreview,
  onSubmitTransfer,
  onRetryTransfer,
}: {
  invitation: CallSheetAffiliateInvitation;
  pendingAction: string | null;
  payoutsActive: boolean;
  onPayoutPreview: (row: CallSheetAffiliateInvitation) => Promise<void>;
  onSubmitTransfer: (row: CallSheetAffiliateInvitation, confirmation: string) => Promise<void>;
  onRetryTransfer: (row: CallSheetAffiliateInvitation, confirmation: string) => Promise<void>;
}) {
  const creator = invitation.creator!;
  const transfer = creator.payout.latestTransfer;
  const retry = transfer && isRetryableTransfer(transfer.status) ? transfer : null;
  const preview = creator.payout.preview;
  const amount = retry?.amountCents ?? preview?.amountCents ?? 0;
  const exactConfirmation = amount > 0 ? `TRANSFER ${amount} USD TO STRIPE` : "";
  const [confirmation, setConfirmation] = useState("");
  const busy = Boolean(pendingAction);
  const previewBlocked = !payoutsActive || invitation.actionBlockers.length > 0 || Boolean(retry);

  return (
    <section style={{ marginTop: 16, borderTop: "1px solid #e7dfd2", paddingTop: 16 }}>
      <h4 style={sectionHeading}>Owner-approved Stripe transfer</h4>
      <p style={{ ...muted, marginTop: 6 }}>
        A transfer moves the exact server-calculated available balance to the creator&apos;s Stripe balance. It does not prove delivery to their bank.
      </p>
      {transfer ? <TransferSummary transfer={transfer} /> : <p style={{ ...muted, marginTop: 8 }}>No transfer has been recorded.</p>}

      {!retry ? (
        <button type="button" onClick={() => onPayoutPreview(invitation)} disabled={previewBlocked || busy} style={{ ...disabledStyle(secondaryButton, previewBlocked || busy), marginTop: 10 }}>
          {pendingAction === `preview:${invitation.id}` ? "Calculating exact preview…" : "Create exact payout preview"}
        </button>
      ) : (
        <Notice tone="info">Reload/crash recovery uses this recorded transfer and its fixed amount. Retry never creates a new destination, currency, or amount.</Notice>
      )}

      {(retry || preview) && amount > 0 ? (
        <div style={{ marginTop: 12 }}>
          <p style={{ margin: "0 0 7px", color: "#423a32", fontSize: 13 }}>
            {retry ? `Explicitly retry the same ${formatUsd(amount)} transfer.` : `Approve the exact ${formatUsd(amount)} preview before ${formatDateTime(preview!.expiresAt)}.`}
          </p>
          <label style={fieldLabel}>
            Type the exact transfer confirmation
            <input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="off" spellCheck={false} placeholder={exactConfirmation} style={{ ...field, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 12 }} />
          </label>
          <button
            type="button"
            onClick={() => retry ? onRetryTransfer(invitation, confirmation) : onSubmitTransfer(invitation, confirmation)}
            disabled={confirmation !== exactConfirmation || busy || !payoutsActive}
            style={{ ...disabledStyle(primaryButton, confirmation !== exactConfirmation || busy || !payoutsActive), marginTop: 9 }}
          >
            {pendingAction?.startsWith(retry ? `retry:${invitation.id}:` : `submit:${invitation.id}:`)
              ? retry ? "Retrying same transfer…" : "Submitting exact transfer…"
              : retry ? "Retry same transfer" : "Transfer exact balance to Stripe"}
          </button>
        </div>
      ) : null}
    </section>
  );
}

function TransferSummary({ transfer }: { transfer: NonNullable<NonNullable<CallSheetAffiliateInvitation["creator"]>["payout"]["latestTransfer"]> }) {
  return (
    <div style={{ marginTop: 9, borderLeft: "3px solid #bfa97e", padding: "6px 0 6px 10px", color: "#423a32", fontSize: 12, lineHeight: 1.5 }}>
      <strong>{transferStatusCopy(transfer.status)}</strong> · {formatUsd(transfer.amountCents)} approved {formatDateTime(transfer.approvedAt)}.
      {transfer.transferredAt ? ` Transferred to Stripe ${formatDateTime(transfer.transferredAt)}.` : ""}
      {transfer.failureCode ? ` ${transferFailureCopy(transfer.failureCode)}` : ""}
    </div>
  );
}

function StatePanel({ title, status, body }: { title: string; status: string; body: string }) {
  return (
    <section style={{ borderLeft: "3px solid #cbbda8", padding: "2px 0 2px 10px" }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 7, alignItems: "center" }}>
        <h4 style={{ margin: 0, fontSize: 12 }}>{title}</h4>
        <StatusBadge status={status} />
      </div>
      <p style={{ ...muted, marginTop: 6 }}>{body}</p>
    </section>
  );
}

function Money({ label, cents }: { label: string; cents: number }) {
  return (
    <div style={{ borderTop: "1px solid #e7dfd2", paddingTop: 7 }}>
      <div style={{ color: "#746b5f", fontSize: 10, fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase" }}>{label}</div>
      <div style={{ marginTop: 3, fontSize: 16, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{formatUsd(cents)}</div>
    </div>
  );
}

function CopyField({ label, value, buttonLabel, onCopy, multiline = false }: {
  label: string;
  value: string;
  buttonLabel: string;
  onCopy: () => void;
  multiline?: boolean;
}) {
  const copyField = { ...field, minHeight: multiline ? 88 : 42, resize: multiline ? "vertical" as const : undefined, overflowWrap: "anywhere" as const };
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 9, alignItems: "end" }}>
      <label style={{ ...fieldLabel, flex: "1 1 220px", minWidth: 0 }}>
        {label}
        {multiline
          ? <textarea readOnly value={value} onFocus={(event) => event.currentTarget.select()} style={copyField} />
          : <input readOnly value={value} onFocus={(event) => event.currentTarget.select()} style={{ ...copyField, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 11 }} />}
      </label>
      <button type="button" onClick={onCopy} style={secondaryButton}>{buttonLabel}</button>
    </div>
  );
}

function Notice({ tone, children }: { tone: NoticeState["tone"]; children: ReactNode }) {
  const colors = tone === "error"
    ? { border: "#c88b86", background: "#fff3f1", color: "#7d302b" }
    : tone === "success"
      ? { border: "#91b69d", background: "#f3faf5", color: "#28503a" }
      : { border: "#c9ad72", background: "#fff8e8", color: "#6c4c1f" };
  return (
    <div role={tone === "error" ? "alert" : "status"} style={{ border: `1px solid ${colors.border}`, borderRadius: 8, background: colors.background, color: colors.color, padding: "11px 13px", fontSize: 12, lineHeight: 1.5 }}>
      {children}
    </div>
  );
}

function appleStateCopy(apple: NonNullable<CallSheetAffiliateInvitation["creator"]>["apple"]): string {
  if (apple.blocker === "PAID_TRANSACTION_NOT_FOUND") return "No creator-attributed paid annual conversion yet.";
  if (apple.blocker === "HISTORY_NOT_RECONCILED") return "A creator-attributed subscription exists, but complete Apple history is not reconciled yet.";
  if (apple.blocker === "HISTORY_UNAVAILABLE") return "Complete Apple purchase history is unavailable. No balance can become payable.";
  if (apple.blocker === "HISTORY_CONTRADICTION") return "Apple history contradicts the recorded source transaction. Owner review is required.";
  return "The creator-attributed first paid annual conversion is verified.";
}

function stripeStateCopy(stripe: NonNullable<CallSheetAffiliateInvitation["creator"]>["stripe"]): string {
  if (stripe.blocker === "SETUP_REQUIRED") return "The creator has not started Stripe payout setup.";
  if (stripe.blocker === "REQUIREMENTS_DUE") return "The creator must finish requirements in Stripe.";
  if (stripe.blocker === "VERIFICATION_PENDING") return "Stripe is verifying the creator account.";
  if (stripe.blocker === "CAPABILITY_RESTRICTED") return "The required Stripe recipient capability is restricted.";
  if (stripe.blocker === "PROVIDER_UNAVAILABLE") return "Stripe status could not be refreshed. The last sanitized state is shown.";
  if (stripe.blocker === "MODE_MISMATCH") return "Stripe account mode does not match the CallSheet payout environment.";
  return "Stripe recipient and payout capabilities are ready.";
}

function actionBlockerCopy(blocker: CallSheetAffiliateInvitation["actionBlockers"][number]): string {
  const copy: Record<typeof blocker, string> = {
    INVITATIONS_INACTIVE: "Creator invitation access is paused.",
    PAYOUTS_INACTIVE: "Owner-approved transfers are paused.",
    INVITATION_NOT_ACTIVE: "The creator invitation is not active.",
    APPLE_HISTORY_PENDING: "Complete Apple history is not verified.",
    APPLE_REVIEW_REQUIRED: "Apple history requires owner review.",
    STRIPE_SETUP_REQUIRED: "The creator must start Stripe payout setup.",
    STRIPE_ACTION_REQUIRED: "The creator must finish Stripe requirements.",
    STRIPE_VERIFYING: "Stripe verification is pending.",
    STRIPE_RESTRICTED: "A required Stripe capability is restricted.",
    TAX_REVIEW_REQUIRED: "Current-year owner tax review is required.",
    TAX_REVIEW_BLOCKED: "Owner tax review currently blocks transfers.",
    NO_MATURED_BALANCE: "No commission has completed NET-30.",
    MINIMUM_NOT_MET: "Available balance is below the $10 minimum.",
    TRANSFER_RESERVED: "This balance is reserved for an existing transfer.",
    FUNDING_REQUIRED: "The Stripe platform balance needs funding.",
    TRANSFER_REVIEW_REQUIRED: "The latest transfer result requires explicit owner recovery.",
  };
  return copy[blocker];
}

function transferStatusCopy(status: NonNullable<NonNullable<CallSheetAffiliateInvitation["creator"]>["payout"]["latestTransfer"]>["status"]): string {
  const copy = {
    APPROVED: "Approved and reserved",
    SUBMITTING: "Submission result pending",
    TRANSFERRED_TO_STRIPE: "Transferred to Stripe",
    FUNDING_REQUIRED: "Funding required",
    REVIEW_REQUIRED: "Owner review required",
    CANCELLED: "Cancelled before transfer after the eligible balance changed",
  } as const;
  return copy[status];
}

function transferFailureCopy(code: NonNullable<NonNullable<NonNullable<CallSheetAffiliateInvitation["creator"]>["payout"]["latestTransfer"]>["failureCode"]>): string {
  const copy = {
    INSUFFICIENT_STRIPE_BALANCE: "The Stripe platform balance was insufficient.",
    STRIPE_RESULT_UNKNOWN: "Stripe did not return a definitive result.",
    STRIPE_REJECTED: "Stripe definitively rejected the transfer.",
    MODE_MISMATCH: "Stripe account modes did not match.",
  } as const;
  return copy[code];
}

function transferNotice(status: string, amountCents: number, retry: boolean): NoticeState {
  if (status === "TRANSFERRED_TO_STRIPE") {
    return { tone: "success", text: `${formatUsd(amountCents)} transferred to the creator's Stripe balance. Bank delivery is controlled by Stripe and is not confirmed here.` };
  }
  if (status === "FUNDING_REQUIRED") return { tone: "error", text: "The same transfer is recorded, but the Stripe platform balance needs funding. No automatic retry will occur." };
  if (status === "REVIEW_REQUIRED") return { tone: "error", text: "The transfer result is uncertain or rejected. The amount remains reserved until an explicit owner retry." };
  if (status === "CANCELLED") return { tone: "info", text: "The transfer was cancelled before submission because the eligible balance changed. No funds moved." };
  return { tone: "info", text: retry ? "The same transfer retry was submitted. Refresh before any further action." : "The exact transfer was approved and reserved. Refresh before any further action." };
}

function activationMessage(code: CallSheetAffiliateProgram["activation"]["invitationBlockerCode"]): string {
  if (code === "NO_SLOT_AVAILABLE") return "No Apple offer slot is available for another invitation.";
  if (code === "CONFIGURATION_INCOMPLETE") return "The private CallSheet connection is incomplete.";
  return "The invitation activation flag is off.";
}

function payoutActivationMessage(code: CallSheetAffiliateProgram["activation"]["payoutBlockerCode"]): string {
  return code === "CONFIGURATION_INCOMPLETE" ? "Stripe payout configuration is incomplete." : "The payout activation flag is off.";
}

function isRetryableTransfer(status: string): boolean {
  return ["APPROVED", "SUBMITTING", "FUNDING_REQUIRED", "REVIEW_REQUIRED"].includes(status);
}

function isDefinitiveFailure(code: string): boolean {
  return !["UPSTREAM_UNAVAILABLE", "UPSTREAM_CONTRACT_INVALID", "INTERNAL_ERROR", "TRANSFER_REVIEW_REQUIRED"].includes(code);
}

function displayName(invitation: CallSheetAffiliateInvitation): string {
  return invitation.creator?.name ?? invitation.applicant?.name ?? invitation.ownerLabel;
}

function formatUsd(cents: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

function formatDateTime(value: string): string {
  return `${new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(value))} UTC`;
}

function disabledStyle(style: CSSProperties, disabled: boolean): CSSProperties {
  return { ...style, opacity: disabled ? 0.5 : 1, cursor: disabled ? "not-allowed" : "pointer" };
}

const fieldLabel: CSSProperties = { display: "flex", minWidth: 0, flexDirection: "column", gap: 6, fontSize: 12, fontWeight: 700 };
const sectionHeading: CSSProperties = { margin: 0, color: "#423a32", fontSize: 12, fontWeight: 750, letterSpacing: "0.025em" };
const linkButton: CSSProperties = { ...secondaryButton, display: "inline-flex", alignItems: "center", textDecoration: "none" };
const visuallyHidden: CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: "hidden",
  clip: "rect(0, 0, 0, 0)",
  whiteSpace: "nowrap",
  border: 0,
};
