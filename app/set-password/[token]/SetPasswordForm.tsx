"use client";
import { useState, useTransition } from "react";
import site from "@/components/marketing/site.module.css";

export default function SetPasswordForm({ token }: { token: string }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        if (password.length < 8) {
          setError("Password must be at least 8 characters.");
          return;
        }
        if (password !== confirm) {
          setError("Passwords don't match.");
          return;
        }
        startTransition(async () => {
          try {
            const response = await fetch("/api/auth/set-password", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ token, password }),
            });
            const json = (await response.json().catch(() => ({}))) as {
              error?: string;
              redirect?: string;
            };
            if (!response.ok) {
              setError(json.error ?? "Could not set password.");
              return;
            }
            window.location.href = json.redirect ?? "/app";
          } catch {
            setError(
              "We could not reach the server. Check your connection and try again.",
            );
          }
        });
      }}
      className={site.form}
    >
      <div className={site.field}>
        <label htmlFor="set-password-new" className={site.fieldLabel}>
          New password
        </label>
        <input
          id="set-password-new"
          type="password"
          name="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoFocus
          autoComplete="new-password"
          required
          minLength={8}
          aria-describedby="set-password-hint"
          className={site.input}
        />
        <p id="set-password-hint" className={site.fieldHint}>
          At least 8 characters.
        </p>
      </div>
      <div className={site.field}>
        <label htmlFor="set-password-confirm" className={site.fieldLabel}>
          Confirm password
        </label>
        <input
          id="set-password-confirm"
          type="password"
          name="confirm"
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          autoComplete="new-password"
          required
          minLength={8}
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
        {isPending ? "Setting password..." : "Set password and sign in"}
      </button>
    </form>
  );
}
