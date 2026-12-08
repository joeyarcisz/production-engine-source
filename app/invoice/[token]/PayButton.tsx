"use client";

import { useState } from "react";

/**
 * The one interactive element on the pay page.
 *
 * It navigates with `window.location` rather than submitting a form, because
 * the public CSP sets `form-action 'self'` and Chrome enforces that across
 * redirects: a form posting to the pay route and being redirected to Stripe is
 * blocked by the browser AFTER the Checkout Session has been created. See the
 * route's own header for the full account.
 *
 * The button disables itself for the whole navigation, not just the fetch. A
 * client who double-clicks while the browser is still leaving the page would
 * otherwise open a second Checkout Session against the same invoice; the
 * webhook is idempotent on the session id, so the money would still be right,
 * but the company's Stripe dashboard would show a phantom abandoned session
 * next to every real payment.
 */
export default function PayButton({
  token,
  label,
  style,
}: {
  token: string;
  label: string;
  style: { background: string; color: string; muted: string };
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pay() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/invoice/${token}/pay`, { method: "POST" });
      const body = (await response.json().catch(() => null)) as {
        url?: string;
        error?: string;
      } | null;

      if (!response.ok || !body?.url) {
        setError(
          body?.error ||
            "Payment could not be started. Contact your producer to arrange payment.",
        );
        setBusy(false);
        return;
      }
      window.location.href = body.url;
    } catch {
      setError("We could not reach the payment page. Check your connection and try again.");
      setBusy(false);
    }
  }

  return (
    <div className="mt-6">
      <button
        type="button"
        onClick={pay}
        disabled={busy}
        className="w-full px-6 py-4 text-xs font-semibold uppercase tracking-[0.2em] disabled:opacity-60"
        style={{ backgroundColor: style.background, color: style.color }}
      >
        {busy ? "Opening secure checkout..." : label}
      </button>
      {error ? (
        <p className="mt-3 text-center text-[11px]" role="alert" style={{ color: "#8c2f24" }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
