"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { VendorCommitmentStatus } from "@prisma/client";
import { ActionButton, ErrorLine } from "./ProcurementKit";

/**
 * Commitment lifecycle controls. proposed -> booked -> active -> fulfilled runs
 * through the status endpoint; cancel keeps its own endpoint because it also
 * voids the commitment's ledger entry. Legality is COMMITMENT_TRANSITIONS in
 * lib/vendor-commitment-status.ts on both sides.
 *
 * Booking a proposal is the step that turns an offer into money the project
 * owes: the ledger row moves from `expected` to `committed`, so the commitment
 * starts counting against the budget only once the vendor has confirmed.
 *
 * The finished state is `fulfilled`.
 */
export default function CommitmentActions({
  commitmentId,
  status,
}: {
  commitmentId: string;
  status: VendorCommitmentStatus;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function patchStatus(next: VendorCommitmentStatus) {
    await call(`/api/vendor-commitments/${commitmentId}/status`, "POST", {
      status: next,
    });
  }

  async function call(
    url: string,
    method: "PATCH" | "POST",
    body?: Record<string, unknown>,
  ) {
    setPending(true);
    setError(null);
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    setPending(false);
    if (!res.ok) {
      const payload: { error?: string } = await res.json().catch(() => ({}));
      setError(payload.error ?? "Could not update the commitment");
      return;
    }
    router.refresh();
  }

  const controls: React.ReactNode[] = [];
  if (status === "proposed") {
    controls.push(
      <ActionButton
        key="booked"
        onClick={() => patchStatus("booked")}
        pending={pending}
        label="Mark booked"
      />,
    );
  }
  if (status === "booked") {
    controls.push(
      <ActionButton
        key="active"
        onClick={() => patchStatus("active")}
        pending={pending}
        label="Mark working"
      />,
    );
  }
  if (status === "active") {
    controls.push(
      <ActionButton
        key="fulfilled"
        onClick={() => patchStatus("fulfilled")}
        pending={pending}
        label="Mark finished"
      />,
    );
  }
  if (status === "proposed" || status === "booked" || status === "active") {
    controls.push(
      <ActionButton
        key="cancel"
        onClick={() =>
          call(`/api/vendor-commitments/${commitmentId}/cancel`, "POST")
        }
        pending={pending}
        label="Cancel"
        tone="danger"
      />,
    );
  }

  if (controls.length === 0) return null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">{controls}</div>
      <ErrorLine message={error} />
    </div>
  );
}
