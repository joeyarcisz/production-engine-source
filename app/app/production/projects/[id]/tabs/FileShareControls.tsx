"use client";

/**
 * Share one project file with someone who has no login.
 *
 * The donor's version of this is a URL a producer copies out of the address
 * bar, so there is nothing to build and nothing to take back. PE mints a real
 * token instead, which means there is a thing to manage: what is open, who it
 * was for, whether it was opened, and a way to close it. That is what this
 * panel is.
 */
import { useCallback, useState } from "react";
import { copyText } from "@/lib/clipboard";
import { formatAdminDate } from "@/lib/dates";

export type FileShare = {
  id: string;
  url: string;
  label: string | null;
  recipientName: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  state: "open" | "closed";
  viewCount: number;
  lastViewedAt: string | null;
  createdAt: string;
};

const EXPIRY_CHOICES = [
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
  { value: "never", label: "No expiry" },
] as const;

function describe(share: FileShare): string {
  const parts: string[] = [];
  parts.push(
    `${share.viewCount} ${share.viewCount === 1 ? "open" : "opens"}`,
  );
  if (share.lastViewedAt) parts.push(`last ${formatAdminDate(share.lastViewedAt)}`);
  if (share.revokedAt) parts.push(`revoked ${formatAdminDate(share.revokedAt)}`);
  else if (share.expiresAt) parts.push(`expires ${formatAdminDate(share.expiresAt)}`);
  else parts.push("no expiry");
  return parts.join(" · ");
}

export default function FileShareControls({
  projectId,
  fileId,
  fileName,
}: {
  projectId: string;
  fileId: string;
  fileName: string;
}) {
  const [open, setOpen] = useState(false);
  const [shares, setShares] = useState<FileShare[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [recipientName, setRecipientName] = useState("");
  const [expiry, setExpiry] = useState<string>("30d");

  const endpoint = `/api/production/projects/${projectId}/files/${fileId}/share`;

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch(endpoint, { credentials: "include" });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "Links could not be loaded.");
      setShares(data.shares ?? []);
    } catch (loadError) {
      setShares([]);
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Links could not be loaded.",
      );
    }
  }, [endpoint]);

  // Opening the panel is what fetches. An effect keyed on `open` would be the
  // same call one render later, and every file in the list mounts one of these.
  const reveal = useCallback(() => {
    setOpen(true);
    if (shares === null) void load();
  }, [shares, load]);

  const copy = useCallback(async (share: FileShare) => {
    if (await copyText(share.url)) {
      setCopiedId(share.id);
      setTimeout(() => setCopiedId((current) => (current === share.id ? null : current)), 2000);
    } else {
      // failure-honesty: silent because the URL is on screen and selectable,
      // so a blocked clipboard costs the producer one manual copy, not the task.
      setError("The link could not be copied. Select the address below instead.");
    }
  }, []);

  const create = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipientName: recipientName.trim() || undefined,
          expiry,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "The link could not be created.");
      setShares((current) => [data.share as FileShare, ...(current ?? [])]);
      setRecipientName("");
      await copy(data.share as FileShare);
    } catch (createError) {
      setError(
        createError instanceof Error
          ? createError.message
          : "The link could not be created.",
      );
    } finally {
      setBusy(false);
    }
  }, [endpoint, recipientName, expiry, copy]);

  const revoke = useCallback(
    async (shareId: string) => {
      setBusy(true);
      setError(null);
      try {
        const res = await fetch(`${endpoint}?shareId=${encodeURIComponent(shareId)}`, {
          method: "DELETE",
          credentials: "include",
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error || "The link could not be revoked.");
        await load();
      } catch (revokeError) {
        setError(
          revokeError instanceof Error
            ? revokeError.message
            : "The link could not be revoked.",
        );
      } finally {
        setBusy(false);
      }
    },
    [endpoint, load],
  );

  const openCount = shares?.filter((share) => share.state === "open").length ?? 0;

  if (!open) {
    return (
      <div className="mt-2">
        <button
          type="button"
          onClick={reveal}
          className="text-[9px] uppercase tracking-widest text-muted hover:text-white transition-colors font-[family-name:var(--font-heading)]"
        >
          Share link
        </button>
      </div>
    );
  }

  return (
    <div className="mt-2 border border-card-border/60 bg-black/30 p-3 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="text-[10px] uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Share without a login
          </h4>
          <p className="text-[10px] text-muted mt-1 leading-relaxed max-w-md">
            Anyone with the link can open {fileName}. There is no password, so
            treat it like the file itself. Revoke a link the moment it goes
            somewhere it should not.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="text-[9px] uppercase tracking-widest text-muted hover:text-white transition-colors font-[family-name:var(--font-heading)]"
        >
          Close
        </button>
      </div>

      {error && (
        <p className="text-[10px] text-amber-300 border border-amber-500/40 bg-amber-500/10 px-2 py-1.5">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[180px] flex-1">
          <label
            htmlFor={`share-who-${fileId}`}
            className="block text-[9px] uppercase tracking-widest text-muted mb-1 font-[family-name:var(--font-heading)]"
          >
            Who is this for (optional)
          </label>
          <input
            id={`share-who-${fileId}`}
            type="text"
            value={recipientName}
            onChange={(event) => setRecipientName(event.target.value)}
            placeholder="Agency producer, camera house..."
            className="w-full bg-black/60 border border-card-border text-white text-xs px-2 py-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted"
          />
        </div>
        <div>
          <label
            htmlFor={`share-expiry-${fileId}`}
            className="block text-[9px] uppercase tracking-widest text-muted mb-1 font-[family-name:var(--font-heading)]"
          >
            Expires
          </label>
          <select
            id={`share-expiry-${fileId}`}
            value={expiry}
            onChange={(event) => setExpiry(event.target.value)}
            className="bg-black/60 border border-card-border text-white text-xs px-2 py-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer"
          >
            {EXPIRY_CHOICES.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          onClick={create}
          disabled={busy}
          className="bg-white text-black text-[10px] uppercase tracking-widest px-3 py-2 hover:bg-steel transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
        >
          {busy ? "Working..." : "Create link"}
        </button>
      </div>

      {shares === null ? (
        <p className="text-[10px] text-muted">Loading links...</p>
      ) : shares.length === 0 ? (
        <p className="text-[10px] text-muted">
          No links yet. A new link copies itself to your clipboard.
        </p>
      ) : (
        <ul className="space-y-1">
          {shares.map((share) => (
            <li
              key={share.id}
              className="flex flex-wrap items-center justify-between gap-2 border border-card-border/40 px-2 py-1.5"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-white truncate">
                    {share.recipientName || share.label || "Untitled link"}
                  </span>
                  <span
                    className={`text-[9px] uppercase tracking-widest px-1.5 py-0.5 border font-[family-name:var(--font-heading)] ${
                      share.state === "open"
                        ? "border-steel/40 text-steel"
                        : "border-card-border text-muted"
                    }`}
                  >
                    {share.state === "open" ? "Open" : "Closed"}
                  </span>
                </div>
                <p className="text-[9px] text-muted mt-0.5">{describe(share)}</p>
              </div>
              {share.state === "open" ? (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => copy(share)}
                    className="text-[9px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
                  >
                    {copiedId === share.id ? "Copied" : "Copy link"}
                  </button>
                  <button
                    type="button"
                    onClick={() => revoke(share.id)}
                    disabled={busy}
                    className="text-[9px] uppercase tracking-widest text-muted hover:text-red-400 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
                  >
                    Revoke
                  </button>
                </div>
              ) : (
                <span className="text-[9px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  No longer opens
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {openCount > 0 && (
        <p className="text-[9px] text-muted">
          {openCount} {openCount === 1 ? "link is" : "links are"} live for this
          file right now.
        </p>
      )}
    </div>
  );
}
