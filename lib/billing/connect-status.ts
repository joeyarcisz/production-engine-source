/**
 * What a workspace's connected Stripe account can actually DO, decided in one
 * place from the fields Stripe reports.
 *
 * This module deliberately has NO imports. The question "may this workspace
 * take a card right now" is asked by the producer's settings card, by the
 * route that mints a pay link, and by the public page that renders the Pay
 * button, and those three answering differently is how a client reaches a
 * button that 400s at Stripe. One pure function, three callers.
 *
 * The distinction that matters and is easy to get wrong: finishing onboarding
 * is NOT the same as being able to charge. Stripe returns `details_submitted:
 * true` the moment the forms are done, then verifies in the background, and
 * `charges_enabled` can stay false for minutes or days, or flip back to false
 * later when a requirement expires. Treating "they clicked through the
 * onboarding" as "they can be paid" is exactly the bug that shows a client a
 * Pay button their production company cannot honour, so `ready` reads
 * `chargesEnabled` and nothing else.
 *
 * Payouts are reported but never gate a charge. A workspace whose bank detail
 * is still pending can legitimately take the money into its Stripe balance
 * and have it paid out later; refusing the deposit over that would block a
 * job for a reason the client cannot see and the producer did not choose.
 */

/** The account fields this product mirrors from Stripe. */
export interface PaymentAccountFacts {
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  disabledReason: string | null;
}

export type PaymentAccountState =
  /** No Stripe account connected to this workspace at all. */
  | "not_connected"
  /** An account exists but the owner has not finished Stripe's forms. */
  | "onboarding_incomplete"
  /** Forms done, Stripe still verifying. Nothing for the owner to do but wait. */
  | "pending_verification"
  /** Stripe is blocking charges and has said why. The owner must act. */
  | "restricted"
  /** Charges work. The only state in which a client may be shown a Pay button. */
  | "ready";

export interface PaymentAccountStatus {
  state: PaymentAccountState;
  /** True only when a charge would succeed today. */
  ready: boolean;
  /** True when money can also reach the workspace's bank without further steps. */
  payoutsReady: boolean;
  /** One sentence for the owner's settings card. Never shown to a client. */
  summary: string;
  /** What the owner does next, or null when there is nothing to do. */
  nextStep: string | null;
}

const NOT_CONNECTED: PaymentAccountStatus = {
  state: "not_connected",
  ready: false,
  payoutsReady: false,
  summary: "No Stripe account is connected, so clients cannot pay a deposit online.",
  nextStep: "Connect a Stripe account to collect deposits by card.",
};

/**
 * Decide the state from the mirrored facts. `null` means no row, which is not
 * an error: a workspace that bills by check never connects an account and
 * should read as a deliberate "not connected", not as something broken.
 */
export function paymentAccountStatus(
  facts: PaymentAccountFacts | null,
): PaymentAccountStatus {
  if (!facts) return NOT_CONNECTED;

  if (facts.chargesEnabled) {
    return {
      state: "ready",
      ready: true,
      payoutsReady: facts.payoutsEnabled,
      summary: facts.payoutsEnabled
        ? "Connected. Clients can pay deposits by card and the money pays out to your bank."
        : "Connected. Clients can pay deposits by card; payouts to your bank are still pending Stripe review.",
      nextStep: facts.payoutsEnabled
        ? null
        : "Nothing is blocking payment. Finish any remaining bank details in Stripe to release payouts.",
    };
  }

  // Stripe naming a reason outranks how far through the forms they are: an
  // account can be fully submitted and still blocked, and the reason is the
  // only thing that tells the owner what to fix.
  if (facts.disabledReason) {
    return {
      state: "restricted",
      ready: false,
      payoutsReady: false,
      summary: `Stripe has paused charges on this account (${facts.disabledReason}).`,
      nextStep: "Open Stripe and clear the outstanding requirements.",
    };
  }

  if (facts.detailsSubmitted) {
    return {
      state: "pending_verification",
      ready: false,
      payoutsReady: false,
      summary: "Stripe is still verifying this account, so card deposits are not live yet.",
      nextStep: null,
    };
  }

  return {
    state: "onboarding_incomplete",
    ready: false,
    payoutsReady: false,
    summary: "Stripe onboarding was started but not finished, so card deposits are not live yet.",
    nextStep: "Finish Stripe onboarding to start collecting deposits.",
  };
}

/**
 * Narrow a Stripe account object to the fields stored.
 *
 * Written against a structural shape rather than `Stripe.Account` so the pure
 * module stays import-free and the webhook, the status refresh and the tests
 * all normalize identically. Unknown or absent flags read as false, which is
 * the safe direction: a missing flag must never be the reason a client is
 * offered a Pay button.
 */
export function readStripeAccountFacts(account: {
  charges_enabled?: unknown;
  payouts_enabled?: unknown;
  details_submitted?: unknown;
  requirements?: { disabled_reason?: unknown } | null;
}): PaymentAccountFacts {
  const reason = account.requirements?.disabled_reason;
  return {
    chargesEnabled: account.charges_enabled === true,
    payoutsEnabled: account.payouts_enabled === true,
    detailsSubmitted: account.details_submitted === true,
    disabledReason: typeof reason === "string" && reason.length > 0 ? reason : null,
  };
}
