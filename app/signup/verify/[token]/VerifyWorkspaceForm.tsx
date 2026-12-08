"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import site from "@/components/marketing/site.module.css";
import { requestCheckout } from "@/components/billing/PlanCheckoutButton";
import { planIntentLabel, withPlanIntent, type PlanIntent } from "@/lib/billing/plan-intent";

/**
 * Confirmation step.
 *
 * The workspace is created by an explicit POST behind a button, NOT by loading
 * this page. Corporate mail scanners fetch links (some with headless browsers),
 * and the token is single use: an auto-firing verification would be burned by
 * the scanner and the real customer would meet "link already used". One click
 * costs nothing and removes that whole failure class.
 *
 * With a plan picked on /pricing, the same click continues to Stripe Checkout
 * for it. The verify response sets the new owner's session cookie, so the
 * ordinary checkout route answers from that moment on.
 */
function confirmedRedirectKey(token: string): string {
  return `pe.signup.confirmed.${token}`;
}

/** A redirect is only ever a same-site path, never an absolute URL. */
function isStoredRedirect(value: string | null): value is string {
  return value != null && value.startsWith("/") && !value.startsWith("//");
}

function subscribeToConfirmedRedirect() {
  // Nothing to subscribe to: the value is read once per render and never
  // changes out from under this component in the same tab.
  return () => {};
}

function readConfirmedRedirect(token: string): string | null {
  try {
    const stored = window.sessionStorage.getItem(confirmedRedirectKey(token));
    return isStoredRedirect(stored) ? stored : null;
  } catch {
    return null;
  }
}

function writeConfirmedRedirect(token: string, redirect: string): void {
  try {
    window.sessionStorage.setItem(confirmedRedirectKey(token), redirect);
  } catch {
    // Safari private mode or blocked storage: the record just won't survive
    // a Back press, which is the same behavior as before this change.
  }
}

export function VerifyWorkspaceForm({
  token,
  plan,
}: {
  token: string;
  plan: PlanIntent | null;
}) {
  const [error, setError] = useState<string | null>(null);
  const [signIn, setSignIn] = useState(false);
  const [pending, setPending] = useState(false);
  // Set once the workspace exists but checkout did not open. The token is
  // spent by then, so the way on is checkout again or the workspace, never
  // the confirm button.
  const [workspaceHref, setWorkspaceHref] = useState<string | null>(null);
  // Back from Stripe (or from the workspace) reloads this no-store page with
  // a token that verify already spent. useSyncExternalStore, not an effect
  // with setState, reads that record without tripping the no-set-state-in-
  // effect lint rule.
  const confirmedRedirect = useSyncExternalStore(
    subscribeToConfirmedRedirect,
    () => readConfirmedRedirect(token),
    () => null
  );

  const action = plan
    ? { idle: "Confirm and go to checkout", busy: "Opening checkout" }
    : { idle: "Confirm and open workspace", busy: "Opening workspace" };

  /** True when the browser is on its way to Stripe. */
  async function openCheckout(intent: PlanIntent): Promise<boolean> {
    try {
      const checkout = await requestCheckout(intent);
      if (checkout.ok && checkout.url) {
        window.location.assign(checkout.url);
        return true;
      }
      setError(checkout.error ?? "Checkout could not be started.");
    } catch {
      setError("Checkout could not be started. Check your connection and try again.");
    }
    return false;
  }

  async function confirm() {
    setPending(true);
    setError(null);
    setSignIn(false);
    let leaving = false;
    try {
      const res = await fetch("/api/auth/signup/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        redirect?: string;
        error?: string;
      };
      if (res.ok && data.ok && data.redirect) {
        writeConfirmedRedirect(token, data.redirect);
        if (plan) {
          leaving = await openCheckout(plan);
          if (!leaving) setWorkspaceHref(data.redirect);
          return;
        }
        // Hard navigation, same reason as SignInForm: a session boundary must
        // pin the client runtime and the RSC payload to one deployment.
        window.location.assign(data.redirect);
        return;
      }
      if (data.redirect === "/sign-in") setSignIn(true);
      setError(data.error ?? "This confirmation link is invalid, used, or expired. If we sent you a newer email, use the link in that one.");
    } catch {
      setError("We could not reach the server. Check your connection and try again.");
    } finally {
      if (!leaving) setPending(false);
    }
  }

  async function retryCheckout() {
    if (!plan) return;
    setPending(true);
    setError(null);
    if (!(await openCheckout(plan))) setPending(false);
  }

  const knownRedirect = workspaceHref ?? confirmedRedirect;

  if (plan && knownRedirect) {
    // A record from a previous click in this tab means the customer came
    // back from checkout or the workspace, not that checkout failed here.
    // It says nothing about payment: someone who paid and then pressed Back
    // twice lands here too, and checkout itself answers them that the
    // workspace already has a subscription.
    const fromStoredRecord = !workspaceHref;
    return (
      <div className={site.form}>
        <p className={site.formHeading}>Your workspace is open</p>
        <p className={site.formText}>
          {fromStoredRecord
            ? `This link has already created your workspace and signed you in. Go on to checkout for ${planIntentLabel(plan)}. The workspace opens for editing once its first payment goes through.`
            : `Checkout did not open for ${planIntentLabel(plan)}. Try again. The workspace opens for editing once its first payment goes through.`}
        </p>

        {error ? (
          <p role="alert" className={site.formError}>
            {error}
          </p>
        ) : null}

        <button
          type="button"
          onClick={retryCheckout}
          disabled={pending}
          aria-busy={pending}
          className={`${site.button} ${site.buttonPrimary} ${site.buttonBlock}`}
        >
          {pending
            ? "Opening checkout"
            : fromStoredRecord
              ? "Go to checkout"
              : "Try checkout again"}
        </button>
        {/* A hard load for the same session-boundary reason as above. */}
        <button
          type="button"
          onClick={() => window.location.assign(knownRedirect)}
          className={site.quietButton}
        >
          Go to your workspace
        </button>
      </div>
    );
  }

  if (!plan && confirmedRedirect) {
    return (
      <div className={site.form}>
        <p className={site.formHeading}>Your workspace is open</p>
        <p className={site.formText}>
          This link has already created your workspace and signed you in.
        </p>
        {/* A hard load for the same session-boundary reason as above. */}
        <button
          type="button"
          onClick={() => window.location.assign(confirmedRedirect)}
          className={`${site.button} ${site.buttonPrimary} ${site.buttonBlock}`}
        >
          Go to your workspace
        </button>
      </div>
    );
  }

  return (
    <div className={site.form}>
      <p className={site.formText}>
        {plan
          ? `Confirm this address to create your workspace and go to checkout for ${planIntentLabel(plan)}.`
          : "Confirm this address to create your workspace and sign in."}
      </p>

      {error ? (
        <p role="alert" className={site.formError}>
          {error}
        </p>
      ) : null}

      {/* "Start over" sits under the sheet on the page. This one only
          appears when the address already has an account. */}
      {signIn ? (
        <p className={site.formNote}>
          <Link href={withPlanIntent("/sign-in", plan)} className={site.inlineLink}>
            Go to sign in
          </Link>
        </p>
      ) : null}

      <button
        type="button"
        onClick={confirm}
        disabled={pending}
        aria-busy={pending}
        className={`${site.button} ${site.buttonPrimary} ${site.buttonBlock}`}
      >
        {pending ? action.busy : action.idle}
      </button>
    </div>
  );
}
