"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";

export default function PortalAccessPage() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      const res = await fetch("/api/portal/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });

      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            "That code did not work. Check it and try again.",
          ),
        );
      }

      const body = await res.json().catch(() => ({}));
      router.push(`/portal/${body.projectId}`);
    } catch (err) {
      setError(displayErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-black flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="border border-card-border bg-card p-8">
          {/* No tenant is known before a code is submitted, so this stays a
              neutral wordmark rather than guessing a workspace. */}
          <p className="text-white text-[11px] font-bold tracking-[0.12em] uppercase text-center mb-8 font-[family-name:var(--font-heading)]">
            Client Portal
          </p>

          <p className="text-muted text-[10px] uppercase tracking-widest text-center mb-6 font-[family-name:var(--font-heading)]">
            Enter Access Code
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="portal-access-code" className="sr-only">
                Access code
              </label>
              <input
                id="portal-access-code"
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                className="w-full bg-black/60 border border-card-border text-white text-center text-lg tracking-[0.3em] px-4 py-4 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted/30 uppercase font-[family-name:var(--font-heading)]"
                placeholder="ENTER CODE"
                maxLength={8}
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
              disabled={submitting || code.length < 8}
              className="w-full bg-steel text-black px-4 py-3 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
            >
              {submitting ? "Verifying..." : "Enter"}
            </button>
          </form>

          <div className="mt-6 text-center">
            <Link
              href="/portal/login"
              className="text-muted text-[10px] uppercase tracking-widest hover:text-white transition-colors font-[family-name:var(--font-heading)]"
            >
              Have an account? Sign in
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
