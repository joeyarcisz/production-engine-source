"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface AdvisoryCheck {
  name: string;
  details?: string;
  category?: string;
  passed?: boolean;
  blocking?: boolean;
}

interface Props {
  projectId: string;
  disabled?: boolean;
  disabledReason?: string;
  advisoryItems?: string[];
}

export default function CloseProjectButton({
  projectId,
  disabled = false,
  disabledReason,
  advisoryItems = [],
}: Props) {
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [advisories, setAdvisories] = useState<AdvisoryCheck[] | null>(null);

  async function close() {
    if (disabled) return;
    const ok = window.confirm(
      "This will close the project and archive it. Continue?",
    );
    if (!ok) return;

    setSending(true);
    setError(null);
    setAdvisories(null);

    const res = await fetch(`/api/wrap/projects/${projectId}/close`, {
      method: "POST",
    });

    if (!res.ok) {
      const body: { error?: string; checks?: AdvisoryCheck[] } = await res
        .json()
        .catch(() => ({}));
      if (res.status === 409 && Array.isArray(body.checks)) {
        setAdvisories(body.checks);
        const lines = body.checks
          .map((c) => `- ${c.name}${c.details ? `: ${c.details}` : ""}`)
          .join("\n");
        window.alert(
          `${body.error ?? "Could not close project"}\n\n${lines || "No specific guidance returned."}`,
        );
      } else {
        setError(body.error ?? "Could not close project");
        window.alert(body.error ?? "Could not close project");
      }
      setSending(false);
      return;
    }

    setSending(false);
    window.alert("Project closed");
    router.refresh();
  }

  if (disabled) {
    return (
      <div className="flex flex-col gap-1">
        <button
          type="button"
          disabled
          title={disabledReason}
          className="self-start px-4 py-2 bg-card-border text-chrome rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest opacity-60 cursor-not-allowed"
        >
          Close project
        </button>
        {disabledReason && (
          <p className="text-xs text-muted">{disabledReason}</p>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={close}
        disabled={sending}
        className="self-start px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest disabled:opacity-50"
      >
        {sending ? "Closing..." : "Close project"}
      </button>
      {advisoryItems.length > 0 ? (
        <ul className="mt-1 flex flex-col gap-0.5">
          {advisoryItems.map((item) => (
            <li key={item} className="text-xs text-amber-200">
              {item}
            </li>
          ))}
        </ul>
      ) : null}
      {error && <p className="text-xs text-red-400">{error}</p>}
      {advisories && advisories.length > 0 && (
        <ul className="mt-1 flex flex-col gap-0.5">
          {advisories.map((b) => (
            <li key={b.name} className="text-xs text-amber-200">
              - {b.name}
              {b.details ? `: ${b.details}` : ""}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
