"use client";

import { useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";

export default function PortalSetupPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const invalidToken = !token;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");

    if (password.length < 8) {
      setError("Password must be at least 8 characters");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match");
      return;
    }

    setSubmitting(true);

    try {
      const res = await fetch("/api/portal/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });

      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            "We could not finish setting up your account. Please try again.",
          ),
        );
      }

      router.push("/portal");
    } catch (err) {
      setError(displayErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  const inputClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";
  const labelClasses =
    "block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]";

  if (invalidToken) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center px-4">
        <div className="w-full max-w-sm text-center">
          <p className="text-white text-sm mb-2">Invalid Setup Link</p>
          <p className="text-muted text-xs">This link is invalid or has expired. Contact your producer for a new invitation.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="border border-card-border bg-card p-8">
          {/* The setup token proves an invite, not a session: keep a neutral
              wordmark rather than resolving a tenant from an unauthenticated
              request before the password is even set. */}
          <p className="text-white text-[11px] font-bold tracking-[0.12em] uppercase text-center mb-8 font-[family-name:var(--font-heading)]">
            Client Portal
          </p>

          <p className="text-muted text-[10px] uppercase tracking-widest text-center mb-6 font-[family-name:var(--font-heading)]">
            Set Your Password
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="password" className={labelClasses}>Password</label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputClasses}
                placeholder="At least 8 characters"
                required
                minLength={8}
              />
            </div>
            <div>
              <label htmlFor="confirm" className={labelClasses}>Confirm Password</label>
              <input
                id="confirm"
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className={inputClasses}
                placeholder="Confirm password"
                required
              />
            </div>

            {error && (
              <p className="text-red-400 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)]">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full bg-steel text-black px-4 py-3 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
            >
              {submitting ? "Setting up..." : "Set Password & Enter"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
