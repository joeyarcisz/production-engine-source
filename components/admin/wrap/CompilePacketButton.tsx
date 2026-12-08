"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  projectId: string;
  label?: string;
}

export default function CompilePacketButton({ projectId, label }: Props) {
  const router = useRouter();
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  async function compile() {
    setStatus("sending");
    setError(null);

    const res = await fetch("/api/wrap/packets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId }),
    });

    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not compile wrap packet");
      setStatus("error");
      return;
    }

    setStatus("idle");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={compile}
        disabled={status === "sending"}
        className="self-start px-3 py-1.5 bg-steel text-black rounded text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] disabled:opacity-50"
      >
        {status === "sending" ? "Compiling..." : (label ?? "Compile new version")}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
