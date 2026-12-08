"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { captureBrowserEvent } from "@/lib/analytics-client";
import type { MarketingBookingIntent } from "@/lib/marketing-booking";
import site from "@/components/marketing/site.module.css";

type OnboardingPlan = "studio" | "company";

type OnboardingDelivery = "emailed" | "follow_up";

interface SubmissionResult {
  bookingIntent: MarketingBookingIntent;
  bookingUrl: string | null;
  onboardingDelivery: OnboardingDelivery | null;
}

export default function RequestAccessForm() {
  const searchParams = useSearchParams();
  const from = searchParams.get("from") ?? "";
  const topic = searchParams.get("topic") ?? "";
  const requestedIntent = searchParams.get("intent");

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [bookingIntent, setBookingIntent] = useState<
    MarketingBookingIntent | ""
  >(
    requestedIntent === "demo" || requestedIntent === "onboarding"
      ? requestedIntent
      : "",
  );
  const [onboardingPlan, setOnboardingPlan] = useState<
    OnboardingPlan | ""
  >("");
  const [workKind, setWorkKind] = useState("");
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<SubmissionResult | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/marketing/request-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          company,
          bookingIntent,
          onboardingPlan:
            bookingIntent === "onboarding" ? onboardingPlan : undefined,
          workKind,
          message,
          website,
          from,
          topic,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        bookingIntent?: MarketingBookingIntent;
        bookingUrl?: string | null;
        onboardingDelivery?: OnboardingDelivery | null;
      };
      if (res.ok && data.ok && data.bookingIntent) {
        setResult({
          bookingIntent: data.bookingIntent,
          bookingUrl: data.bookingUrl ?? null,
          onboardingDelivery: data.onboardingDelivery ?? null,
        });
        return;
      }
      if (res.status === 429) {
        setError(data.error ?? "Too many requests. Please try again later.");
        return;
      }
      setError(data.error ?? "Something went wrong. Try again.");
    } catch {
      setError("Something went wrong. Try again.");
    } finally {
      setPending(false);
    }
  }

  if (result) {
    const isDemo = result.bookingIntent === "demo";
    const onboardingEmailed = result.onboardingDelivery === "emailed";
    return (
      <section role="status" aria-live="polite" className={site.form}>
        <h2 className={site.formHeading}>
          {isDemo ? "Demo request received" : "Onboarding request received"}
        </h2>
        <p className={site.formText}>
          {isDemo && result.bookingUrl
            ? "Your details are saved. Choose a demo time."
            : onboardingEmailed
              ? "Your details are saved. We emailed the private onboarding calendar to your active workspace email."
              : "Your details are saved. The Production Engine team will verify the paid workspace and send the scheduling link to your email."}
        </p>
        {result.bookingUrl ? (
          <a
            href={result.bookingUrl}
            // The demo link is our own /demo page, so it opens in place. The
            // onboarding link is cal.com's, so it still opens in a new tab.
            target={isDemo ? undefined : "_blank"}
            rel={isDemo ? undefined : "noreferrer"}
            onClick={() =>
              captureBrowserEvent("booking_cta_clicked", {
                source: "request_access_success",
                booking_intent: result.bookingIntent,
              })
            }
            className={`${site.button} ${site.buttonPrimary} ${site.buttonBlock}`}
          >
            {isDemo ? "Choose a demo time" : "Choose an onboarding time"}
          </a>
        ) : null}
        <p className={site.formNote}>
          {onboardingEmailed
            ? "Open the email to choose a time. No Production Engine or Cal.com password is required."
            : isDemo && result.bookingUrl
              ? "The calendar opens on production-engine.com, so you stay here through the booking. Cal.com sends the calendar invitation, meeting link, and reschedule options after you book."
              : "Cal.com sends the calendar invitation, meeting link, and reschedule options after you book."}
        </p>
      </section>
    );
  }

  return (
    <form onSubmit={onSubmit} className={site.form}>
      <input type="hidden" name="from" value={from} />
      <input type="hidden" name="topic" value={topic} />
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          left: -9999,
          width: 1,
          height: 1,
          overflow: "hidden",
        }}
      >
        <label>
          Website
          <input
            type="text"
            name="website"
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(event) => setWebsite(event.target.value)}
          />
        </label>
      </div>

      <div className={site.field}>
        <label htmlFor="access-intent" className={site.fieldLabel}>
          What do you need?
        </label>
        <span className={site.select}>
          <select
            id="access-intent"
            name="bookingIntent"
            required
            value={bookingIntent}
            onChange={(event) => {
              const value = event.target.value as MarketingBookingIntent | "";
              setBookingIntent(value);
              if (value !== "onboarding") setOnboardingPlan("");
            }}
            className={site.input}
          >
            <option value="">Choose one</option>
            <option value="demo">See a Production Engine demo</option>
            <option value="onboarding">
              Schedule paid Studio or Company onboarding
            </option>
          </select>
        </span>
      </div>

      {bookingIntent === "onboarding" ? (
        <div className={site.field}>
          <label htmlFor="access-plan" className={site.fieldLabel}>
            Paid plan
          </label>
          <span className={site.select}>
            <select
              id="access-plan"
              name="onboardingPlan"
              required
              aria-describedby="access-plan-hint"
              value={onboardingPlan}
              onChange={(event) =>
                setOnboardingPlan(event.target.value as OnboardingPlan | "")
              }
              className={site.input}
            >
              <option value="">Choose the plan you purchased</option>
              <option value="studio">Studio · 5 team seats</option>
              <option value="company">Company · 15 team seats</option>
            </select>
          </span>
          <p id="access-plan-hint" className={site.fieldHint}>
            Paid onboarding is reserved for active Studio and Company
            workspaces. Use the email on that workspace; no sign-in is
            required.
          </p>
        </div>
      ) : null}

      <div className={site.field}>
        <label htmlFor="access-name" className={site.fieldLabel}>
          Name
        </label>
        <input
          id="access-name"
          type="text"
          name="name"
          required
          autoComplete="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          className={site.input}
        />
      </div>

      <div className={site.field}>
        <label htmlFor="access-email" className={site.fieldLabel}>
          Email
        </label>
        <input
          id="access-email"
          type="email"
          name="email"
          required
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className={site.input}
        />
      </div>

      <div className={site.field}>
        <label htmlFor="access-company" className={site.fieldLabel}>
          Company
          {bookingIntent === "onboarding" ? null : (
            <>
              {" "}
              <span className={site.fieldOptional}>(optional)</span>
            </>
          )}
        </label>
        <input
          id="access-company"
          type="text"
          name="company"
          autoComplete="organization"
          required={bookingIntent === "onboarding"}
          value={company}
          onChange={(event) => setCompany(event.target.value)}
          className={site.input}
        />
      </div>

      <div className={site.field}>
        <label htmlFor="access-work" className={site.fieldLabel}>
          What do you shoot? <span className={site.fieldOptional}>(optional)</span>
        </label>
        <input
          id="access-work"
          type="text"
          name="workKind"
          value={workKind}
          onChange={(event) => setWorkKind(event.target.value)}
          className={site.input}
          placeholder="Commercial, brand, music video..."
        />
      </div>

      <div className={site.field}>
        <label htmlFor="access-message" className={site.fieldLabel}>
          Anything else? <span className={site.fieldOptional}>(optional)</span>
        </label>
        <textarea
          id="access-message"
          name="message"
          rows={4}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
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
        disabled={
          pending ||
          !name ||
          !email ||
          !bookingIntent ||
          (bookingIntent === "onboarding" && !company) ||
          (bookingIntent === "onboarding" && !onboardingPlan)
        }
        aria-busy={pending}
        className={`${site.button} ${site.buttonPrimary} ${site.buttonBlock}`}
      >
        {pending
          ? "Saving..."
          : bookingIntent === "demo"
            ? "Continue to demo times"
            : bookingIntent === "onboarding"
              ? "Continue to onboarding times"
              : "Continue"}
      </button>
    </form>
  );
}
