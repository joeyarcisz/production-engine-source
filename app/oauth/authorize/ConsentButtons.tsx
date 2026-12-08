"use client";

import { useState } from "react";
import site from "@/components/marketing/site.module.css";

/**
 * Allow / Don't allow. The server answers with the URL to go to, and the
 * browser goes there with a full navigation (a form post that redirected to
 * Claude would be blocked by the CSP's form-action 'self').
 */
export function ConsentButtons({ query, clientName, expectedTenantId, expectedUserId }: { query: string; clientName: string; expectedTenantId: string; expectedUserId: string }) {
  const [pending, setPending] = useState<"allow" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(decision: "allow" | "deny") {
    setPending(decision);
    setError(null);
    try {
      const res = await fetch("/api/admin/integrations/oauth/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, decision, expectedTenantId, expectedUserId }),
      });
      const data = (await res.json().catch(() => ({}))) as { redirect?: string; error?: string };
      if (res.ok && data.redirect) {
        window.location.assign(data.redirect);
        return;
      }
      setError(data.error ?? "That did not work. Start the connection again from your assistant.");
    } catch {
      setError("That did not work. Check your connection and try again.");
    }
    setPending(null);
  }

  return (
    <div className={site.form}>
      {error ? (
        <p role="alert" className={site.formError}>
          {error}
        </p>
      ) : null}
      <button
        type="button"
        onClick={() => decide("allow")}
        disabled={pending !== null}
        aria-busy={pending === "allow"}
        className={`${site.button} ${site.buttonPrimary} ${site.buttonBlock}`}
      >
        {pending === "allow" ? "Connecting" : `Allow ${clientName}`}
      </button>
      <button type="button" onClick={() => decide("deny")} disabled={pending !== null} className={site.quietButton}>
        Don&apos;t allow
      </button>
    </div>
  );
}
