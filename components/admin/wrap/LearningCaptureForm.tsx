"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface LearningCaptureInitial {
  whatWorked?: string | null;
  whatFailed?: string | null;
  hiddenMultiplier?: string | null;
  pricingAssumptionWrong?: string | null;
  whatChangesNextTime?: string | null;
}

interface Props {
  projectId: string;
  initial?: LearningCaptureInitial;
}

export default function LearningCaptureForm({ projectId, initial }: Props) {
  const router = useRouter();
  const isEdit = Boolean(initial);

  const [whatWorked, setWhatWorked] = useState(initial?.whatWorked ?? "");
  const [whatFailed, setWhatFailed] = useState(initial?.whatFailed ?? "");
  const [hiddenMultiplier, setHiddenMultiplier] = useState(
    initial?.hiddenMultiplier ?? "",
  );
  const [pricingAssumptionWrong, setPricingAssumptionWrong] = useState(
    initial?.pricingAssumptionWrong ?? "",
  );
  const [whatChangesNextTime, setWhatChangesNextTime] = useState(
    initial?.whatChangesNextTime ?? "",
  );
  const [formStatus, setFormStatus] = useState<"idle" | "sending" | "error">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormStatus("sending");
    setError(null);

    const payload = {
      whatWorked: whatWorked.trim() || null,
      whatFailed: whatFailed.trim() || null,
      hiddenMultiplier: hiddenMultiplier.trim() || null,
      pricingAssumptionWrong: pricingAssumptionWrong.trim() || null,
      whatChangesNextTime: whatChangesNextTime.trim() || null,
    };

    const res = isEdit
      ? await fetch(`/api/wrap/learning-capture/${projectId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
      : await fetch("/api/wrap/learning-capture", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectId, ...payload }),
        });

    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not save learning capture");
      setFormStatus("error");
      return;
    }

    setFormStatus("idle");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 max-w-2xl">
      <p className="text-xs text-muted border border-card-border rounded p-3 bg-card">
        What worked unusually well, what failed or drifted, what hidden
        multiplier mattered most, what pricing assumption proved wrong, and
        what changes next time.
      </p>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          What worked
        </span>
        <textarea
          value={whatWorked}
          onChange={(e) => setWhatWorked(e.target.value)}
          rows={3}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
        />
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          What failed or drifted
        </span>
        <textarea
          value={whatFailed}
          onChange={(e) => setWhatFailed(e.target.value)}
          rows={3}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
        />
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Hidden multiplier
        </span>
        <textarea
          value={hiddenMultiplier}
          onChange={(e) => setHiddenMultiplier(e.target.value)}
          rows={3}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
        />
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Pricing assumption wrong
        </span>
        <textarea
          value={pricingAssumptionWrong}
          onChange={(e) => setPricingAssumptionWrong(e.target.value)}
          rows={3}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
        />
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          What changes next time
        </span>
        <textarea
          value={whatChangesNextTime}
          onChange={(e) => setWhatChangesNextTime(e.target.value)}
          rows={3}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
        />
      </label>

      <button
        type="submit"
        disabled={formStatus === "sending"}
        className="self-start px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest disabled:opacity-50"
      >
        {formStatus === "sending"
          ? "Saving..."
          : isEdit
            ? "Update learning capture"
            : "Save learning capture"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </form>
  );
}
