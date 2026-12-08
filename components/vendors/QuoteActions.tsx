"use client";

import type { VendorQuoteStatus } from "@prisma/client";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { ActionButton, ErrorLine } from "./ProcurementKit";

export default function QuoteActions({
  quoteId,
  status,
  hasProject,
}: {
  quoteId: string;
  status: VendorQuoteStatus;
  hasProject: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function call(url: string, body?: Record<string, unknown>) {
    setPending(true);
    setError(null);
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const payload: { error?: string } = await res.json().catch(() => ({}));
      setError(payload.error ?? "Could not update the quote");
      setPending(false);
      return null;
    }
    const data = await res.json().catch(() => null);
    setPending(false);
    return data as { id?: string } | null;
  }

  async function setStatus(next: "open" | "accepted" | "rejected") {
    const result = await call(`/api/vendor-quotes/${quoteId}/status`, {
      status: next,
    });
    if (result) router.refresh();
  }

  async function expire() {
    const result = await call(`/api/vendor-quotes/${quoteId}/expire`);
    if (result) router.refresh();
  }

  async function convert() {
    const result = await call(`/api/vendor-quotes/${quoteId}/convert`);
    if (result?.id) {
      router.push(`/app/vendors/commitments/${result.id}`);
      router.refresh();
    }
  }

  const controls: React.ReactNode[] = [];
  if (status === "draft") {
    controls.push(
      <ActionButton
        key="open"
        onClick={() => setStatus("open")}
        pending={pending}
        label="Mark as received"
        tone="primary"
      />,
      <ActionButton
        key="reject-draft"
        onClick={() => setStatus("rejected")}
        pending={pending}
        label="Reject"
        tone="danger"
      />,
    );
  }
  if (status === "open") {
    controls.push(
      <ActionButton
        key="accept"
        onClick={() => setStatus("accepted")}
        pending={pending}
        label="Accept this bid"
        tone="primary"
      />,
      <ActionButton
        key="reject-open"
        onClick={() => setStatus("rejected")}
        pending={pending}
        label="Reject"
        tone="danger"
      />,
      <ActionButton
        key="expire"
        onClick={expire}
        pending={pending}
        label="Mark expired"
      />,
    );
  }
  if (status === "accepted") {
    controls.push(
      <ActionButton
        key="convert"
        onClick={convert}
        pending={pending}
        label="Book this vendor"
        tone="primary"
      />,
    );
  }

  if (controls.length === 0) return null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">{controls}</div>
      {status === "accepted" && !hasProject && (
        <p className="text-xs text-amber-300">
          Tie this quote to a project before booking. A commitment always
          belongs to a project.
        </p>
      )}
      <ErrorLine message={error} />
    </div>
  );
}
