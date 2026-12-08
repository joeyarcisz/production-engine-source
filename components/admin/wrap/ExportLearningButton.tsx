"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

interface Props {
  projectId: string;
  disabled?: boolean;
}

export default function ExportLearningButton({ projectId, disabled }: Props) {
  const router = useRouter();
  const [status, setStatus] = useState<"idle" | "sending" | "error" | "done">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);
  const [libraryUrl, setLibraryUrl] = useState<string | null>(null);

  async function exportToKb() {
    setStatus("sending");
    setError(null);
    setLibraryUrl(null);

    const res = await fetch(
      `/api/wrap/learning-capture/${projectId}/export-to-kb`,
      {
        method: "POST",
      },
    );

    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not export learning capture");
      setStatus("error");
      return;
    }

    const body: { libraryUrl?: string } = await res
      .json()
      .catch(() => ({}));
    setLibraryUrl(body.libraryUrl ?? null);
    setStatus("done");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={exportToKb}
        disabled={disabled || status === "sending"}
        className="self-start px-3 py-1.5 bg-card-border text-steel rounded text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] disabled:opacity-50"
      >
        {status === "sending" ? "Exporting..." : "Export to Library"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
      {status === "done" && libraryUrl && (
        <p className="text-xs text-[#3b654d]">
          Exported. <Link href={libraryUrl} className="underline">Open in Library</Link>
        </p>
      )}
    </div>
  );
}
