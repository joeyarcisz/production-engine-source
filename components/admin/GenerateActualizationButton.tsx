"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function GenerateActualizationButton({
  projectId,
  onActed,
}: {
  projectId: string;
  onActed?: () => void;
}) {
  const router = useRouter();
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle");

  async function generate() {
    setStatus("sending");
    const res = await fetch(`/api/finance/${projectId}/actualization`, { method: "POST" });
    if (!res.ok) {
      setStatus("error");
      return;
    }
    setStatus("idle");
    if (onActed) onActed();
    else router.refresh();
  }

  return (
    <button
      type="button"
      onClick={generate}
      disabled={status === "sending"}
      className="px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest"
    >
      {status === "sending" ? "Generating..." : "Generate from budget"}
    </button>
  );
}
