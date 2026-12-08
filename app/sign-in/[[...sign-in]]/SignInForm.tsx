"use client";

import { useState } from "react";
import Link from "next/link";
import site from "@/components/marketing/site.module.css";
import { requestCheckout } from "@/components/billing/PlanCheckoutButton";
import { planIntentLabel, type PlanIntent } from "@/lib/billing/plan-intent";

/**
 * Native email + password form posting to /api/auth/login.
 *
 * With a plan picked on /pricing, a successful sign-in continues to Stripe
 * Checkout for it, the same way the signup confirmation does. The plan comes
 * in parsed, never as a URL, so the only places this form sends the browser
 * are the Checkout URL the checkout route returns and the workspace the login
 * route names.
 *
 * signedInEmail is set by the server when the visitor already has a session
 * and a plan is present (Back from Checkout on the no-store /sign-in page).
 * It opens the form straight on the "You are signed in" panel.
 */
export function SignInForm({
  plan,
  signedInEmail = null,
  continueTo = null,
}: {
  plan: PlanIntent | null;
  signedInEmail?: string | null;
  /** A fixed path set by the server page (only "/oauth/continue"), never read from the URL. */
  continueTo?: "/oauth/continue" | null;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // Set when the password was right and the account has two-step sign-in on.
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState("");
  // Set once sign-in worked but checkout did not open. The session exists by
  // then, so the way on is checkout again or the workspace, never the form.
  const [checkoutFailedHref, setCheckoutFailedHref] = useState<string | null>(null);
  // Set when the signed-in visitor asks to sign in as someone else instead.
  const [differentAccount, setDifferentAccount] = useState(false);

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

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    let leaving = false;
    try {
      const res = challenge
        ? await fetch("/api/auth/login/verify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ challenge, code }),
          })
        : await fetch("/api/auth/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email, password }),
          });
      const data = (await res.json().catch(() => ({}))) as {
        href?: string;
        error?: string;
        mfaRequired?: boolean;
        challenge?: string;
        restart?: boolean;
      };
      if (res.ok && data.mfaRequired && data.challenge) {
        setChallenge(data.challenge);
        setCode("");
        return;
      }
      if (data.restart) {
        setChallenge(null);
        setCode("");
      }
      if (res.ok && data.href) {
        if (plan) {
          leaving = await openCheckout(plan);
          if (!leaving) setCheckoutFailedHref(data.href);
          return;
        }
        // Full document navigation, not router.push: sign-in is a deployment
        // boundary as much as a privilege boundary. A long-lived sign-in tab
        // holds the client runtime of whatever build served it; a soft RSC
        // navigation against a newer deploy can graft /app in without its
        // layout segment (observed 2026-07-13: dashboard rendered with no
        // shell). A hard load pins client + payload to one deployment.
        window.location.assign(continueTo ?? data.href);
        return;
      }
      setError(data.error ?? "Sign-in failed. Try again.");
    } catch {
      setError("Sign-in failed. Check your connection and try again.");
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

  const fromSession = !checkoutFailedHref && Boolean(signedInEmail) && !differentAccount;
  // "/app" is where the login route sends every sign-in (lib/session-login.ts).
  const workspaceHref = checkoutFailedHref ?? (fromSession ? "/app" : null);

  // Ahead of the code step: a two-step sign-in leaves `challenge` set after it
  // succeeds, and the code form must not come back once the session exists.
  if (plan && workspaceHref) {
    return (
      <div className={site.form}>
        <p className={site.formHeading}>You are signed in</p>
        <p className={site.formText}>
          {fromSession ? (
            <>
              Signed in as {signedInEmail}. Go on to checkout for {planIntentLabel(plan)}, or go to your workspace
              and choose a plan later from Plan &amp; Billing.
            </>
          ) : (
            <>
              Checkout did not open for {planIntentLabel(plan)}. Try again, or go to your workspace and choose a
              plan later from Plan &amp; Billing.
            </>
          )}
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
          {pending ? "Opening checkout" : fromSession ? "Go to checkout" : "Try checkout again"}
        </button>
        {/* A hard load for the same deployment-boundary reason as sign-in. */}
        <button
          type="button"
          onClick={() => window.location.assign(workspaceHref)}
          className={site.quietButton}
        >
          Go to your workspace
        </button>
        {fromSession ? (
          <button
            type="button"
            className={site.quietButton}
            onClick={() => {
              setDifferentAccount(true);
              setError(null);
            }}
          >
            Sign in with a different account
          </button>
        ) : null}
      </div>
    );
  }

  if (challenge) {
    return (
      <form onSubmit={onSubmit} className={site.form}>
        <p className={site.formText}>
          Enter the 6-digit code from your authenticator app. Lost your phone? Use one of your recovery codes
          instead.
        </p>
        <div className={site.field}>
          <label htmlFor="sign-in-code" className={site.fieldLabel}>
            Code
          </label>
          <input
            id="sign-in-code"
            name="code"
            autoComplete="one-time-code"
            autoFocus
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className={site.input}
            style={{ letterSpacing: "0.1em" }}
          />
        </div>
        {error ? (
          <p role="alert" className={site.formError}>
            {error}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={pending || !code.trim()}
          aria-busy={pending}
          className={`${site.button} ${site.buttonPrimary} ${site.buttonBlock}`}
        >
          {pending ? "Checking" : "Continue"}
        </button>
        <button
          type="button"
          onClick={() => {
            setChallenge(null);
            setCode("");
            setError(null);
          }}
          className={site.quietButton}
        >
          Start over
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={onSubmit} className={site.form}>
      <div className={site.field}>
        <label htmlFor="sign-in-email" className={site.fieldLabel}>
          Email
        </label>
        <input
          id="sign-in-email"
          type="email"
          name="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={site.input}
        />
      </div>
      <div className={site.field}>
        <label htmlFor="sign-in-password" className={site.fieldLabel}>
          Password
        </label>
        <input
          id="sign-in-password"
          type="password"
          name="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={site.input}
        />
      </div>
      {error ? (
        <p role="alert" className={site.formError}>
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending || !email || !password}
        aria-busy={pending}
        className={`${site.button} ${site.buttonPrimary} ${site.buttonBlock}`}
      >
        {pending ? "Signing in" : plan ? "Sign in and go to checkout" : "Sign in"}
      </button>
      <Link href="/app/forgot-password" className={site.quietButton}>
        Forgot password?
      </Link>
    </form>
  );
}
