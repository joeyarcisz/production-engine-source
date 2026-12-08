"use client";

import { copyText } from "@/lib/clipboard";
import { useState } from "react";
import { EmptyState } from "@/components/app/EmptyState";

export type LibraryShareStatus = "active" | "revoked" | "expired";

export interface LibraryShare {
  id: string;
  token: string;
  label: string | null;
  recipientName: string | null;
  recipientEmail: string | null;
  status: LibraryShareStatus;
  viewCount: number;
  lastViewedAt: string | null;
  lastEmailSentAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

type Expiry = "7d" | "30d" | "90d" | "never";

function shareHref(token: string) {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return `${origin}/library/${token}`;
}

function formatDate(value: string | null) {
  if (!value) return null;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(value));
}

async function responseError(response: Response, fallback: string) {
  try {
    const body = (await response.json()) as {
      error?: string;
      message?: string;
    };
    return body.error || body.message || fallback;
  } catch {
    return fallback;
  }
}

const statusStyle: Record<LibraryShareStatus, string> = {
  active: "border-emerald-800/70 bg-emerald-950/40 text-emerald-300",
  expired: "border-amber-800/70 bg-amber-950/40 text-amber-300",
  revoked: "border-zinc-700 bg-zinc-900 text-zinc-500",
};

export default function LibraryDocumentManager({
  documentId,
  initialShares,
}: {
  documentId: string;
  initialShares: LibraryShare[];
}) {
  const [shares, setShares] = useState(initialShares);
  const [recipientName, setRecipientName] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [label, setLabel] = useState("");
  const [expiry, setExpiry] = useState<Expiry>("never");
  const [alsoEmail, setAlsoEmail] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  async function copy(token: string, explicitUrl?: string) {
    if (await copyText(explicitUrl || shareHref(token))) {
      setCopiedToken(token);
      window.setTimeout(() => setCopiedToken(null), 1800);
    } else {
      setError(
        "The link was created, but your browser blocked clipboard access.",
      );
    }
  }

  async function createLink(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setWorking(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(
        `/api/library/documents/${documentId}/share`,
        {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            recipientName: recipientName.trim() || undefined,
            recipientEmail: recipientEmail.trim() || undefined,
            label: label.trim() || undefined,
            expiry,
            sendEmail: alsoEmail,
          }),
        },
      );
      if (!response.ok)
        throw new Error(
          await responseError(
            response,
            "The secure link could not be created.",
          ),
        );

      const data = (await response.json()) as {
        share: Omit<LibraryShare, "status" | "viewCount" | "lastViewedAt"> &
          Partial<Pick<LibraryShare, "status" | "viewCount" | "lastViewedAt">>;
        shareUrl?: string;
        delivery?: {
          requested: boolean;
          sent: boolean;
          message: string | null;
        };
      };
      const created: LibraryShare = {
        ...data.share,
        status: data.share.status ?? "active",
        viewCount: data.share.viewCount ?? 0,
        lastViewedAt: data.share.lastViewedAt ?? null,
      };
      setShares((current) => [created, ...current]);
      setRecipientName("");
      setRecipientEmail("");
      setLabel("");
      setExpiry("never");
      setAlsoEmail(false);
      if (data.delivery?.sent) {
        setNotice(`Link created and emailed to ${created.recipientEmail}.`);
      } else if (data.delivery?.requested && data.delivery.message) {
        setError(data.delivery.message);
      } else {
        setNotice("Secure link created. Copy it below.");
      }
      await copy(created.token, data.shareUrl);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The secure link could not be created.",
      );
    } finally {
      setWorking(false);
    }
  }

  async function revoke(shareId: string) {
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/library/shares/${shareId}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!response.ok)
        throw new Error(
          await responseError(response, "The link could not be revoked."),
        );
      setShares((current) =>
        current.map((share) =>
          share.id === shareId ? { ...share, status: "revoked" } : share,
        ),
      );
      setNotice("Link revoked.");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The link could not be revoked.",
      );
    }
  }

  const inputClass =
    "w-full rounded-md border border-white/10 bg-black px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-white/30 focus:outline-none";
  const labelClass =
    "space-y-1 text-xs font-medium uppercase tracking-[.16em] text-zinc-500";

  return (
    <section className="space-y-5">
      <form
        onSubmit={createLink}
        className="space-y-4 rounded-lg border border-white/10 bg-white/[.025] p-5"
      >
        <h2 className="font-[family-name:var(--font-heading)] text-[11px] uppercase tracking-widest text-muted">
          Send to a client
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>
            Recipient name
            <input
              className={inputClass}
              value={recipientName}
              onChange={(event) => setRecipientName(event.target.value)}
              placeholder="Optional"
            />
          </label>
          <label className={labelClass}>
            Recipient email
            <input
              className={inputClass}
              type="email"
              value={recipientEmail}
              onChange={(event) => setRecipientEmail(event.target.value)}
              placeholder="Optional, required to email"
            />
          </label>
          <label className={labelClass}>
            Internal label
            <input
              className={inputClass}
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              placeholder="e.g. Acme Corp pitch"
            />
          </label>
          <label className={labelClass}>
            Link expires
            <select
              className={inputClass}
              value={expiry}
              onChange={(event) => setExpiry(event.target.value as Expiry)}
            >
              <option value="never">Never</option>
              <option value="7d">In 7 days</option>
              <option value="30d">In 30 days</option>
              <option value="90d">In 90 days</option>
            </select>
          </label>
        </div>
        <label className="flex items-center gap-2 text-sm text-chrome">
          <input
            type="checkbox"
            checked={alsoEmail}
            onChange={(event) => setAlsoEmail(event.target.checked)}
            className="h-4 w-4 accent-steel"
          />
          Email the link to the recipient now
        </label>
        <button
          type="submit"
          disabled={working}
          className="rounded-md bg-white px-4 py-2 text-sm font-semibold text-black transition hover:bg-zinc-200 disabled:cursor-wait disabled:opacity-50"
        >
          {working
            ? "Working…"
            : alsoEmail
              ? "Create link and email"
              : "Create secure link"}
        </button>
        {notice ? (
          <p role="status" className="text-xs text-emerald-300">
            {notice}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-xs text-amber-300">
            {error}
          </p>
        ) : null}
      </form>

      {shares.length > 0 ? (
        <div className="space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-[.18em] text-zinc-500">
            Sent links
          </h2>
          <ul className="divide-y divide-white/10 overflow-hidden rounded-lg border border-white/10">
            {shares.map((share) => (
              <li
                key={share.id}
                className="flex flex-wrap items-center justify-between gap-3 bg-black/20 px-4 py-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium text-white">
                      {share.label ||
                        share.recipientName ||
                        share.recipientEmail ||
                        "Untitled link"}
                    </span>
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider ${statusStyle[share.status]}`}
                    >
                      {share.status}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-zinc-500">
                    {share.recipientEmail ? `${share.recipientEmail} · ` : ""}
                    {share.viewCount} {share.viewCount === 1 ? "view" : "views"}
                    {share.lastViewedAt
                      ? ` · opened ${formatDate(share.lastViewedAt)}`
                      : ""}
                    {share.expiresAt
                      ? ` · expires ${formatDate(share.expiresAt)}`
                      : ""}
                  </p>
                </div>
                {share.status === "active" ? (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => copy(share.token)}
                      className="rounded border border-white/15 px-3 py-1.5 text-xs text-zinc-200 hover:border-white/30"
                    >
                      {copiedToken === share.token ? "Copied" : "Copy link"}
                    </button>
                    <button
                      type="button"
                      onClick={() => revoke(share.id)}
                      className="rounded border border-white/10 px-3 py-1.5 text-xs text-zinc-500 hover:border-amber-800/70 hover:text-amber-300"
                    >
                      Revoke
                    </button>
                  </div>
                ) : (
                  <span className="text-xs text-zinc-600">Inactive</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-white/10 p-6">
          <EmptyState
            title="No client links yet."
            detail="A client link is one revocable URL to this document, cut for one recipient. Use the form above to make one, and every open it gets is counted on the row here so you can see who actually read it. Revoke a link and the URL stops working."
          />
        </div>
      )}
    </section>
  );
}
