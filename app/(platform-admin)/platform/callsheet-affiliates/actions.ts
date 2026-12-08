"use server";

import { revalidatePath } from "next/cache";
import {
  CallSheetAffiliateAdminError,
  createCallSheetAffiliateAdminClient,
  type CallSheetAffiliateCreateResult,
  type CallSheetAffiliatePayoutPreviewResult,
  type CallSheetAffiliatePortalRotationResult,
  type CallSheetAffiliateReissueResult,
  type CallSheetAffiliateRevokeResult,
  type CallSheetAffiliateStripeRefreshResult,
  type CallSheetAffiliateTaxReviewResult,
  type CallSheetAffiliateTransferResult,
} from "@/lib/callsheet-affiliate-admin";
import { requirePlatformOwner } from "@/lib/platform/guard";

const PAGE_PATH = "/platform/callsheet-affiliates";

type ActionFailure = { ok: false; code: string; message: string };
type ActionSuccess<T> = { ok: true; result: T };

export async function createAffiliateInvitationAction(input: {
  ownerLabel: string;
  idempotencyKey: string;
}): Promise<ActionSuccess<CallSheetAffiliateCreateResult> | ActionFailure> {
  await requirePlatformOwner();
  return runMutation(() => createCallSheetAffiliateAdminClient().createInvitation(input));
}

export async function reissueAffiliateInvitationAction(input: {
  invitationId: string;
  idempotencyKey: string;
}): Promise<ActionSuccess<CallSheetAffiliateReissueResult> | ActionFailure> {
  await requirePlatformOwner();
  return runMutation(() => createCallSheetAffiliateAdminClient().reissueInvitation(input));
}

export async function revokeAffiliateInvitationAction(input: {
  invitationId: string;
  idempotencyKey: string;
}): Promise<ActionSuccess<CallSheetAffiliateRevokeResult> | ActionFailure> {
  await requirePlatformOwner();
  return runMutation(() => createCallSheetAffiliateAdminClient().revokeInvitation(input));
}

export async function rotateAffiliatePortalAccessAction(input: {
  invitationId: string;
  idempotencyKey: string;
}): Promise<ActionSuccess<CallSheetAffiliatePortalRotationResult> | ActionFailure> {
  await requirePlatformOwner();
  return runMutation(() => createCallSheetAffiliateAdminClient().rotatePortalAccess(input));
}

export async function refreshAffiliateStripeReadinessAction(input: {
  invitationId: string;
  idempotencyKey: string;
}): Promise<ActionSuccess<CallSheetAffiliateStripeRefreshResult> | ActionFailure> {
  await requirePlatformOwner();
  return runMutation(() => createCallSheetAffiliateAdminClient().refreshStripeReadiness(input));
}

export async function updateAffiliateTaxReviewAction(input: {
  invitationId: string;
  idempotencyKey: string;
  taxYear: number;
  status: "READY" | "BLOCKED";
  confirmation: "I CONFIRM THE CURRENT STRIPE TAX RECORD WAS REVIEWED";
}): Promise<ActionSuccess<CallSheetAffiliateTaxReviewResult> | ActionFailure> {
  await requirePlatformOwner();
  return runMutation(() => createCallSheetAffiliateAdminClient().updateTaxReview(input));
}

export async function createAffiliatePayoutPreviewAction(input: {
  invitationId: string;
  idempotencyKey: string;
}): Promise<ActionSuccess<CallSheetAffiliatePayoutPreviewResult> | ActionFailure> {
  await requirePlatformOwner();
  return runMutation(() => createCallSheetAffiliateAdminClient().createPayoutPreview(input));
}

export async function submitAffiliateTransferAction(input: {
  invitationId: string;
  idempotencyKey: string;
  payoutPreviewId: string;
  expectedAmountCents: number;
  confirmation: string;
}): Promise<ActionSuccess<CallSheetAffiliateTransferResult> | ActionFailure> {
  await requirePlatformOwner();
  return runMutation(() => createCallSheetAffiliateAdminClient().submitTransfer(input));
}

export async function retryAffiliateTransferAction(input: {
  invitationId: string;
  idempotencyKey: string;
  transferId: string;
  expectedAmountCents: number;
  confirmation: string;
}): Promise<ActionSuccess<CallSheetAffiliateTransferResult> | ActionFailure> {
  await requirePlatformOwner();
  return runMutation(() => createCallSheetAffiliateAdminClient().retryTransfer(input));
}

async function runMutation<T>(operation: () => Promise<T>): Promise<ActionSuccess<T> | ActionFailure> {
  try {
    const result = await operation();
    revalidatePath(PAGE_PATH);
    return { ok: true, result };
  } catch (error) {
    return safeFailure(error);
  }
}

function safeFailure(error: unknown): ActionFailure {
  const code = error instanceof CallSheetAffiliateAdminError ? error.code : "INTERNAL_ERROR";
  return { ok: false, code, message: actionErrorMessage(code) };
}

function actionErrorMessage(code: string): string {
  const messages: Record<string, string> = {
    INVITATIONS_INACTIVE: "Creator invitations are paused.",
    PAYOUTS_INACTIVE: "Affiliate transfers are paused.",
    CONFIGURATION_INCOMPLETE: "CallSheet affiliate administration is not fully configured.",
    NO_SLOT_AVAILABLE: "No Apple offer slot is available for another creator.",
    INVITATION_UNAVAILABLE: "That invitation no longer exists or is unavailable.",
    INVITATION_ALREADY_USED: "That invitation is already active or can no longer be changed.",
    ALREADY_ENROLLED: "That creator is already enrolled.",
    TERMS_VERSION_MISMATCH: "The creator must accept the current partner terms.",
    VALIDATION_FAILED: "The request did not match the required confirmation or record.",
    RATE_LIMITED: "Wait a moment, then retry the same request.",
    HISTORY_INCOMPLETE: "Apple purchase history is not completely verified.",
    PAYOUT_NOT_AVAILABLE: "No exact payout is currently available.",
    STRIPE_NOT_READY: "Stripe payout setup is not ready.",
    TAX_REVIEW_REQUIRED: "Complete the current-year tax review before approving a transfer.",
    FUNDING_REQUIRED: "The Stripe platform balance needs funding before this transfer can complete.",
    TRANSFER_REVIEW_REQUIRED: "The Stripe transfer result is uncertain. Review and explicitly retry the same transfer.",
    UPSTREAM_CONTRACT_INVALID: "CallSheet returned an unexpected response. No result was accepted.",
    UPSTREAM_UNAVAILABLE: "CallSheet could not be reached. Retry this exact request safely.",
    INTERNAL_ERROR: "The request could not be completed. No automatic transfer or email was sent.",
  };
  return messages[code] ?? messages.INTERNAL_ERROR;
}
