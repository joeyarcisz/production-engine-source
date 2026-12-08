"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { VersionStatus } from "@prisma/client";
import { nextVersionStatus, isTerminal } from "@/lib/version-status";
import { VERSION_STATUS_LABELS } from "@/components/admin/traffic/VersionStatusChip";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";

interface Props {
  versionId: string;
  currentStatus: VersionStatus;
}

export default function AdvanceVersionButton({
  versionId,
  currentStatus,
}: Props) {
  const router = useRouter();
  const closed = useProjectClosed();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [releaseItems, setReleaseItems] = useState<string[] | null>(null);

  if (closed) return null;

  const next = nextVersionStatus(currentStatus);
  const disabled = isTerminal(currentStatus) || next === null;

  async function handleClick() {
    if (disabled) return;
    setSending(true);
    setError(null);
    setReleaseItems(null);

    const res = await fetch(`/api/traffic/versions/${versionId}/advance`, {
      method: "POST",
    });

    if (!res.ok) {
      const body: { error?: string; blockers?: string[]; releaseItems?: string[] } = await res
        .json()
        .catch(() => ({}));
      const guidance = body.releaseItems ?? body.blockers;
      if (res.status === 409 && Array.isArray(guidance)) {
        setReleaseItems(guidance);
        setError(body.error ?? "Release needs approval before advancing");
      } else {
        setError(body.error ?? "Could not advance version");
      }
      setSending(false);
      return;
    }

    setSending(false);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={handleClick}
        disabled={sending || disabled}
        className="self-start px-3 py-1.5 bg-steel text-black rounded text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] disabled:opacity-50"
      >
        {disabled
          ? "Delivered"
          : sending
            ? "Advancing..."
            : `Mark as ${VERSION_STATUS_LABELS[next as VersionStatus]}`}
      </button>
      {error && <p className="text-xs text-amber-300">{error}</p>}
      {releaseItems && releaseItems.length > 0 && (
        <ul className="mt-1 flex flex-col gap-0.5">
          {releaseItems.map((b) => (
            <li key={b} className="text-xs text-amber-200">
              - {b}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
