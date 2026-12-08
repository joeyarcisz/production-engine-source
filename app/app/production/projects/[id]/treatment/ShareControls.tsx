"use client";

/**
 * Share controls for the treatment.
 *
 * Three derived states:
 *   - "not_sent": status is DRAFT and no viewToken. Email the client.
 *   - "live":      viewToken set and expiry in the future. Render copy URL,
 *                  revoke (confirm() then DELETE view-token), and expiry.
 *   - "stale":     viewToken null or expired. Email the client a new link.
 *
 * Status transitions via the send route: POST flips DRAFT to SUBMITTED and
 * mints (or rotates) the 90-day token; supersedes any other open versions.
 * Revoke nulls viewToken + viewTokenExpiresAt, mirroring the cluster-I
 * audit pattern for estimate shares.
 */

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { copyText } from "@/lib/clipboard";
import { adminJson, adminErrorMessage } from "@/lib/admin-fetch";
import type { TreatmentWithSlides } from "./TreatmentBuilderClient";

interface Props {
  projectId: string;
  treatment: TreatmentWithSlides;
  onTreatmentUpdated: (treatment: TreatmentWithSlides) => void;
}

type ShareState = "not_sent" | "live" | "stale";

function deriveState(t: TreatmentWithSlides): ShareState {
  if (!t.viewToken) return t.status === "DRAFT" ? "not_sent" : "stale";
  if (t.viewTokenExpiresAt && new Date(t.viewTokenExpiresAt).getTime() < Date.now()) {
    return "stale";
  }
  return "live";
}

function buildPublicUrl(token: string) {
  if (typeof window !== "undefined") {
    return `${window.location.origin}/treatment/${token}`;
  }
  return `/treatment/${token}`;
}

export default function ShareControls({ projectId, treatment, onTreatmentUpdated }: Props) {
  const [busy, setBusy] = useState(false);
  const state = useMemo(() => deriveState(treatment), [treatment]);
  const publicUrl = treatment.viewToken ? buildPublicUrl(treatment.viewToken) : null;

  const mint = async (label: string) => {
    setBusy(true);
    try {
      const result = await adminJson<{ treatment: TreatmentWithSlides }>(
        `/api/production/projects/${projectId}/treatment/${treatment.id}/send`,
        { method: "POST" },
        "Could not email treatment",
      );
      // The send route returns a partial treatment payload (no slides), so
      // merge it on top of the current treatment to keep slides intact.
      onTreatmentUpdated({
        ...treatment,
        status: result.treatment.status,
        viewToken: result.treatment.viewToken,
        viewTokenExpiresAt: result.treatment.viewTokenExpiresAt,
      });
      toast.success(label);
    } catch (err) {
      toast.error(adminErrorMessage(err, "The treatment could not be emailed. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    if (!confirm("Revoke the client link? The public URL will stop working immediately.")) {
      return;
    }
    setBusy(true);
    try {
      await adminJson(
        `/api/production/projects/${projectId}/treatment/${treatment.id}/view-token`,
        { method: "DELETE" },
        "Could not revoke link",
      );
      onTreatmentUpdated({
        ...treatment,
        viewToken: null,
        viewTokenExpiresAt: null,
      });
      toast.success("Client link revoked");
    } catch (err) {
      toast.error(adminErrorMessage(err, "The share link could not be revoked. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!publicUrl) return;
    if (await copyText(publicUrl)) {
      toast.success("Link copied");
    } else {
      toast.error("Could not copy to clipboard");
    }
  };

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/40">
      <header className="border-b border-zinc-800 px-4 py-3">
        <h2 className="text-sm font-semibold text-zinc-100">Client share link</h2>
        <p className="mt-1 text-xs text-zinc-500">
          Emails a read-only treatment link to the project client. Links expire
          after 90 days. Revoke access at any time.
        </p>
      </header>

      <div className="space-y-3 px-4 py-4 text-sm">
        {state === "not_sent" ? (
          <button
            type="button"
            onClick={() => mint("Treatment emailed to client")}
            disabled={busy}
            className="rounded bg-amber-500 px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? "Emailing..." : "Email treatment to client"}
          </button>
        ) : null}

        {state === "live" && publicUrl ? (
          <div className="space-y-2">
            <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
              <input
                type="text"
                readOnly
                value={publicUrl}
                className="w-full rounded border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-200 lg:flex-1"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={copy}
                  className="rounded bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-700"
                >
                  Copy URL
                </button>
                <button
                  type="button"
                  onClick={revoke}
                  disabled={busy}
                  className="rounded border border-rose-900 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-900/30 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busy ? "Revoking..." : "Revoke"}
                </button>
              </div>
            </div>
            {treatment.viewTokenExpiresAt ? (
              <p className="text-xs text-zinc-500">
                Expires {new Date(treatment.viewTokenExpiresAt).toLocaleString()}
              </p>
            ) : null}
          </div>
        ) : null}

        {state === "stale" ? (
          <div className="space-y-2">
            <p className="text-xs text-zinc-400">
              {treatment.viewToken
                ? "The current link has expired."
                : "There is no live link for this treatment."}
            </p>
            <button
              type="button"
              onClick={() => mint("Treatment emailed to client")}
              disabled={busy}
              className="rounded bg-amber-500 px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy ? "Emailing..." : "Email new link to client"}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
