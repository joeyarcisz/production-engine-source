"use client";

import { useState, useTransition, type FormEvent } from "react";
import site from "@/components/marketing/site.module.css";

export default function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const trimmed = email.trim().toLowerCase();
    if (!trimmed || !trimmed.includes("@")) {
      setError("Enter a valid email address.");
      return;
    }
    startTransition(async () => {
      try {
        const response = await fetch("/api/auth/forgot-password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: trimmed }),
        });
        if (response.status === 429) {
          setError("Too many requests. Try again in a few minutes.");
          return;
        }
        setSubmitted(true);
      } catch {
        setError(
          "We could not reach the server. Check your connection and try again.",
        );
      }
    });
  }

  if (submitted) return <SubmittedState />;

  return (
    <form onSubmit={handleSubmit} className={site.form}>
      <p className={site.formText}>
        Enter your email and we&apos;ll send you a link to set a new password.
      </p>
      <div className={site.field}>
        <label htmlFor="forgot-email" className={site.fieldLabel}>
          Email
        </label>
        <input
          id="forgot-email"
          type="email"
          name="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@company.com"
          autoComplete="email"
          autoFocus
          required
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
        disabled={isPending}
        aria-busy={isPending}
        className={`${site.button} ${site.buttonPrimary} ${site.buttonBlock}`}
      >
        {isPending ? "Sending..." : "Send reset link"}
      </button>
    </form>
  );
}

function SubmittedState() {
  return (
    <div role="status" aria-live="polite" className={site.form}>
      <p className={site.formText}>
        If that email matches an account and delivery is available, you&apos;ll receive a reset link.
      </p>
      <p className={site.formNote}>
        Reset links can only be used once. If you don&apos;t see the email in a few minutes, check spam, or contact your operator.
      </p>
    </div>
  );
}
