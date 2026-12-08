"use client";

import { useState } from "react";
import { HEARD_ABOUT_US_OPTIONS } from "@/lib/signup/heard-about-us";
import { planIntentLabel, type PlanIntent } from "@/lib/billing/plan-intent";
import site from "@/components/marketing/site.module.css";
import { captureGrowthEvent } from "@/components/growth/GrowthAnalytics";

/** Best-effort browser time zone, so most people never touch the field. */
function detectTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/**
 * Self-serve signup form. Posts to /api/auth/signup, which writes ONE
 * unverified row and mails a one-time link. No workspace exists until that
 * link is opened, so the success state here is honest about what happened:
 * an email was sent, nothing was created yet.
 */
export function SignupForm({
  trialDays,
  plan,
  founding = false,
  referrerSlug = null,
}: {
  /** From /signup?ref=: the founder whose link brought this signup. */
  referrerSlug?: string | null;
  trialDays: number;
  /** Founding 100 spots remain, so the button claims one. */
  founding?: boolean;
  /** A plan picked on /pricing. The confirmation link carries it to checkout. */
  plan: PlanIntent | null;
}) {
  const [email, setEmail] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [homeMarket, setHomeMarket] = useState("");
  const [website, setWebsite] = useState("");
  const [companyWebsite, setCompanyWebsite] = useState("");
  const [heardAboutUs, setHeardAboutUs] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);

  const ready =
    email.trim() !== "" &&
    companyName.trim() !== "" &&
    homeMarket.trim() !== "" &&
    password.length >= 10;

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          companyName,
          fullName: fullName || undefined,
          password,
          homeMarket,
          ianaTimezone: detectTimezone(),
          companyWebsite: companyWebsite || undefined,
          heardAboutUs: heardAboutUs ?? undefined,
          referrerSlug: referrerSlug ?? undefined,
          website,
          planTierKey: plan?.planTierKey,
          interval: plan?.interval,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        field?: string;
      };
      const accepted = res.ok && Boolean(data.ok);
      // Outcome and field name only: nothing the person typed leaves the page.
      captureGrowthEvent("signup_form_result", {
        outcome: accepted ? "accepted" : "rejected",
        status: res.status,
        field: data.field ?? null,
        founding,
        referred: Boolean(referrerSlug),
      });
      if (accepted) {
        setSent(true);
        return;
      }
      setError(data.error ?? "We could not start your workspace. Try again.");
    } catch {
      captureGrowthEvent("signup_form_result", {
        outcome: "network_error",
        founding,
        referred: Boolean(referrerSlug),
      });
      setError("We could not reach the server. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  if (sent) {
    return (
      <div role="status" className={site.form}>
        <p className={site.formHeading}>Check your email</p>
        <p className={site.formText}>
          We sent a confirmation link to {email}. Opening it creates your
          workspace and signs you in
          {plan ? `, then checkout opens for ${planIntentLabel(plan)}` : ""}.
          Nothing exists until you do.
        </p>
        <p className={site.formText}>The link works once.</p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className={site.form}>
      <div className={site.field}>
        <label htmlFor="signup-email" className={site.fieldLabel}>
          Work email
        </label>
        <input
          id="signup-email"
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
        <label htmlFor="signup-company" className={site.fieldLabel}>
          Company or production name
        </label>
        <input
          id="signup-company"
          type="text"
          name="companyName"
          autoComplete="organization"
          required
          value={companyName}
          onChange={(e) => setCompanyName(e.target.value)}
          className={site.input}
        />
      </div>
      <div className={site.field}>
        <label htmlFor="signup-website" className={site.fieldLabel}>
          Company website <span className={site.fieldOptional}>(optional)</span>
        </label>
        <input
          id="signup-website"
          type="text"
          name="companyWebsite"
          inputMode="url"
          autoComplete="url"
          placeholder="yourcompany.com"
          aria-describedby="signup-website-hint"
          value={companyWebsite}
          onChange={(e) => setCompanyWebsite(e.target.value)}
          className={site.input}
        />
        <p id="signup-website-hint" className={site.fieldHint}>
          We pull your logo and brand color from it, so your workspace and
          documents look like you from day one.
        </p>
      </div>
      <div className={site.field}>
        <label htmlFor="signup-name" className={site.fieldLabel}>
          Your name
        </label>
        <input
          id="signup-name"
          type="text"
          name="fullName"
          autoComplete="name"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          className={site.input}
        />
      </div>
      <div className={site.field}>
        <label htmlFor="signup-market" className={site.fieldLabel}>
          Home market
        </label>
        <input
          id="signup-market"
          type="text"
          name="homeMarket"
          required
          placeholder="Dallas, Los Angeles, Atlanta"
          aria-describedby="signup-market-hint"
          value={homeMarket}
          onChange={(e) => setHomeMarket(e.target.value)}
          className={site.input}
        />
        <p id="signup-market-hint" className={site.fieldHint}>
          Where you shoot most. It sets your default rates and can be changed later.
        </p>
      </div>
      <div className={site.field}>
        <label htmlFor="signup-password" className={site.fieldLabel}>
          Password
        </label>
        <input
          id="signup-password"
          type="password"
          name="password"
          autoComplete="new-password"
          required
          minLength={10}
          aria-describedby="signup-password-hint"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={site.input}
        />
        <p id="signup-password-hint" className={site.fieldHint}>
          At least 10 characters.
        </p>
      </div>

      <fieldset className={site.fieldset}>
        <legend className={site.fieldLabel}>
          How did you hear about us? <span className={site.fieldOptional}>(optional)</span>
        </legend>
        <div className={site.choices}>
          {HEARD_ABOUT_US_OPTIONS.map((option) => {
            const selected = heardAboutUs === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={selected}
                onClick={() => setHeardAboutUs(selected ? null : option.id)}
                className={site.choice}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </fieldset>

      {/* Honeypot. Hidden from people, irresistible to bots. */}
      <div style={{ position: "absolute", left: "-9999px" }} aria-hidden="true">
        <label>
          Website
          <input
            type="text"
            name="website"
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
          />
        </label>
      </div>

      {error ? (
        <p role="alert" className={site.formError}>
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={pending || !ready}
        aria-busy={pending}
        className={`${site.button} ${site.buttonPrimary} ${site.buttonBlock}`}
      >
        {pending ? "Sending link" : plan ? "Create workspace" : founding ? "Claim my founding spot" : `Start ${trialDays} day free trial`}
      </button>

      <p className={site.formNote}>
        {plan ? "" : "No card required to start. "}Billing happens on Stripe when you subscribe,
        and card details never touch Production Engine.
      </p>
    </form>
  );
}
