"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function ContactFocusMembershipButton({
  personId,
  included,
}: {
  personId: string;
  included: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggleMembership() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/people/${personId}/focus-membership`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ included: !included }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(body?.error || "Focus membership update failed.");
      }
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Focus membership update failed.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-1.5">
      <button
        type="button"
        aria-pressed={included}
        disabled={busy}
        onClick={toggleMembership}
        className="text-[9px] uppercase tracking-widest text-muted hover:text-steel disabled:opacity-50 font-[family-name:var(--font-heading)]"
      >
        {busy ? "Saving..." : included ? "Remove from Focus" : "Add to Focus"}
      </button>
      {error ? <p className="mt-1 text-[10px] text-red-300">{error}</p> : null}
    </div>
  );
}
