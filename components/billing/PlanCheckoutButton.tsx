"use client";

import { useEffect, useState } from "react";
import type { PlanTierKey } from "@prisma/client";
import type { BillingInterval } from "@/lib/billing/catalog";
import { checkoutDestination, type PlanIntent } from "@/lib/billing/plan-intent";

const DEFAULT_CLASS_NAME =
  "w-full border border-black bg-black px-4 py-3 text-xs font-bold uppercase text-[#dcd6c8] transition-colors hover:bg-[#2a2722] disabled:cursor-wait disabled:opacity-60";

/**
 * Asks for a Stripe Checkout session for one plan. The signup confirmation
 * calls it too, the moment the new workspace's session exists, which is how a
 * plan picked on /pricing survives creating the account.
 */
export async function requestCheckout(intent: PlanIntent) {
  const response = await fetch("/api/stripe/checkout", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "idempotency-key": crypto.randomUUID(),
    },
    body: JSON.stringify(intent),
  });
  const body = (await response.json()) as { url?: string; error?: string };
  return { ok: response.ok, status: response.status, url: body.url, error: body.error };
}

export function PlanCheckoutButton({
  planTierKey,
  interval,
  label,
  className = DEFAULT_CLASS_NAME,
}: {
  planTierKey: PlanTierKey;
  interval: BillingInterval;
  label: string;
  className?: string;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{
    message: string;
    href?: string;
    linkLabel?: string;
  } | null>(null);

  /* Safari keeps /pricing in its back-forward cache, so the Back button on
     Stripe Checkout brings this page back exactly as it was left: this button
     disabled on "Opening checkout", with nothing left to clear it. A restored
     page fires pageshow with persisted set, which is the cue to be ready
     again. */
  useEffect(() => {
    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) setPending(false);
    }
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  async function startCheckout() {
    setPending(true);
    setError(null);
    try {
      const answer = await requestCheckout({ planTierKey, interval });
      const destination = checkoutDestination({ planTierKey, interval }, answer);
      // The visitor is signed in but checkout is not theirs to open: a
      // workspace that already pays changes its plan through Manage billing
      // on Plan & Billing, and only the owner chooses a plan. Each message
      // links where the answer is.
      if (!destination && answer.status === 409) {
        setError({
          message: answer.error || "This workspace already has a subscription.",
          href: "/app/settings",
          linkLabel: "Open Plan & Billing",
        });
        setPending(false);
        return;
      }
      if (!destination && answer.status === 403) {
        setError({
          message: "Only the workspace owner can choose the plan.",
          href: "/app",
          linkLabel: "Go to your workspace",
        });
        setPending(false);
        return;
      }
      if (!destination) throw new Error(answer.error || "Checkout could not be started.");
      window.location.assign(destination);
    } catch (checkoutError) {
      setError({
        message: checkoutError instanceof Error ? checkoutError.message : "Checkout could not be started.",
      });
      setPending(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={startCheckout}
        disabled={pending}
        className={className}
      >
        {pending ? "Opening checkout" : label}
      </button>
      {error ? (
        <p className="mt-3 text-sm text-red-800" role="alert">
          {error.message}
          {error.href ? (
            <>
              {" "}
              <a href={error.href} className="underline">
                {error.linkLabel}
              </a>
            </>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
