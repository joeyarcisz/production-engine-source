"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
export default function AckExpirationButton({ eventId }: { eventId: string }) {
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  async function ack() {
    setSending(true);
    setError("");
    const res = await fetch(
      `/api/traffic/expiration-events/${eventId}/acknowledge`,
      { method: "POST" },
    );
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not acknowledge");
      setSending(false);
      return;
    }
    router.refresh();
  }
  return (
    <div>
      <button
        type="button"
        onClick={ack}
        disabled={sending}
        className="rounded bg-steel px-2 py-1 text-[10px] uppercase tracking-widest text-black disabled:opacity-50"
      >
        {sending ? "Saving..." : "Mark seen"}
      </button>
      {error && <p className="mt-1 text-xs text-red-400">{error}</p>}
    </div>
  );
}
