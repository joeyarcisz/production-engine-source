"use client";

import { useEffect, useState } from "react";
import { updateSummary } from "@/components/system/SaturationImport";
import { displayErrorMessage, readApiError } from "@/lib/safe-error";

type LastUpdate = Parameters<typeof updateSummary>[0] & { at: string };

/** The result line, with when it ran, so it reads the same after a reload. */
function resultText(result: LastUpdate) {
  const when = new Date(result.at).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const differ = result.estimatesDiffer > 0
    ? ` ${result.estimatesDiffer} estimate${result.estimatesDiffer === 1 ? " differs" : "s differ"} from Saturation and ${result.estimatesDiffer === 1 ? "was" : "were"} kept as edited here.`
    : "";
  return `Updated from Saturation ${when}. ${updateSummary(result)}${differ}`;
}

/**
 * Update from Saturation, where the producer works. Shows only on a project
 * imported from Saturation; refreshes actuals and adds new Saturation lines,
 * leaving estimates and edits made here alone.
 */
export function SaturationUpdateButton({
  projectId,
  buttonClassName,
  onUpdated,
}: {
  projectId: string;
  buttonClassName: string;
  onUpdated: () => void;
}) {
  const api = `/api/production/projects/${projectId}/budget/saturation`;
  const [linked, setLinked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(api)
      .then((res) => (res.ok ? res.json() : { linked: false }))
      .then((body: { linked?: boolean; lastUpdate?: LastUpdate | null }) => {
        if (cancelled) return;
        setLinked(Boolean(body.linked));
        if (body.lastUpdate) setMessage({ text: resultText(body.lastUpdate), error: false });
      })
      .catch(() => {
        // failure-honesty: silent because this only decides whether to show
        // the button. If the link check fails the button stays hidden, which
        // is the same as a project not imported from Saturation; the budget
        // itself is untouched and nothing the producer asked for was lost.
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  if (!linked) return null;

  async function update() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(api, { method: "POST" });
      if (!res.ok) {
        setMessage({ text: await readApiError(res, "Saturation could not update this budget."), error: true });
        return;
      }
      setMessage({ text: resultText((await res.json()) as LastUpdate), error: false });
      onUpdated();
    } catch (error) {
      setMessage({ text: displayErrorMessage(error, "Saturation could not update this budget."), error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-col gap-1">
      <button type="button" className={buttonClassName} onClick={update} disabled={busy}>
        {busy ? "Updating..." : "Update from Saturation"}
      </button>
      {message ? (
        <span role="status" className={`max-w-xs text-xs ${message.error ? "text-red-700" : "text-neutral-600"}`}>
          {message.text}
        </span>
      ) : null}
    </span>
  );
}
