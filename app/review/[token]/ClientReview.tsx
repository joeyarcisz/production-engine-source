"use client";

/**
 * The no-account reviewer's side of a review link. Probes the public route
 * once on mount to learn whether the link is open, passphrase-locked, or
 * dead, then hosts ReviewRoom with a memoized publicTransport once it is
 * open. No app chrome, no account, no tracking beyond what the API already
 * does when it records the link view.
 */
import { AppToaster } from "@/components/app/AppToaster";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ReviewRoom } from "@/components/review/ReviewRoom";
import { publicTransport, type PublicReviewMeta } from "@/components/review/transports";
import type { WorkspaceBrand } from "@/lib/tenant-branding";
import styles from "./client-review.module.css";

const NAME_STORAGE_KEY = "pe_review_name";
const OFFLINE_MESSAGE = "The connection dropped. Check it and try again.";
const DEAD_LINK_HINT = "Ask whoever sent this link for a new one.";

type ViewState =
  | { kind: "loading" }
  | { kind: "locked"; label: string | null }
  | { kind: "error"; message: string }
  | { kind: "offline" }
  | { kind: "ready"; meta: PublicReviewMeta };

function readStoredName(): string {
  try {
    return window.localStorage.getItem(NAME_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function storeName(name: string): void {
  try {
    window.localStorage.setItem(NAME_STORAGE_KEY, name);
  } catch {
    // Best effort. A reviewer who blocks storage still gets to comment.
  }
}

function formatExpiry(expiresAt: string | null): string | null {
  if (!expiresAt) return null;
  const date = new Date(expiresAt);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

// The reviewer's name as last typed. It lives outside React because the
// transport reads it at call time and must not be rebuilt per keystroke;
// storage can be blocked, so this is the source and storage is the memory.
const liveName: { value: string | null } = { value: null };

export default function ClientReview({
  token,
  brand,
}: {
  token: string;
  /** Resolved server-side from the token's tenant; null for a dead/expired
   *  link, where the room's own error state already speaks for it. */
  brand: WorkspaceBrand | null;
}) {
  const [view, setViewStatus] = useState<ViewState>({ kind: "loading" });
  const [passphrase, setPassphrase] = useState("");
  const [passphraseError, setPassphraseError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [authorName, setAuthorName] = useState(() => readStoredName());
  // A plain mutable box, not a ref: the transport reads the name at call time,
  // and it must not be rebuilt on every keystroke.

  const probe = useCallback(async () => {
    let res: Response;
    try {
      res = await fetch(`/api/review/public/${token}`, { headers: { "x-review-open": "1" } });
    } catch {
      setViewStatus({ kind: "offline" });
      return;
    }
    const json: unknown = await res.json().catch(() => null);
    if (res.ok) {
      const meta = json as PublicReviewMeta;
      setViewStatus({ kind: "ready", meta });
    } else {
      const body = (json ?? {}) as { error?: string; label?: string | null };
      if (res.status === 401 && body.error === "passphrase_required") {
        setViewStatus({ kind: "locked", label: body.label ?? null });
      } else {
        setViewStatus({
          kind: "error",
          message: body.error ?? "This review link could not be opened.",
        });
      }
    }
  }, [token]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the probe is the mount-time load; every setState in it runs after the fetch resolves
    void probe();
  }, [probe]);

  async function submitPassphrase(e: React.FormEvent) {
    e.preventDefault();
    setUnlocking(true);
    setPassphraseError(null);
    let res: Response;
    try {
      res = await fetch(`/api/review/public/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passphrase }),
      });
    } catch {
      setUnlocking(false);
      setPassphraseError(OFFLINE_MESSAGE);
      return;
    }
    if (res.ok) {
      setUnlocking(false);
      setPassphrase("");
      await probe();
    } else {
      const json: unknown = await res.json().catch(() => null);
      const body = (json ?? {}) as { error?: string };
      setUnlocking(false);
      setPassphraseError(body.error ?? "That passphrase is not right.");
    }
  }

  const handleAuthorName = useCallback((name: string) => {
    setAuthorName(name);
    liveName.value = name;
    storeName(name);
  }, []);

  const meta = view.kind === "ready" ? view.meta : null;
  const allowDownload = meta?.allowDownload ?? false;

  const transport = useMemo(
    () => publicTransport(token, { allowDownload, authorName: () => liveName.value ?? readStoredName() }),
    [token, allowDownload],
  );

  const can = useMemo(
    () => ({
      comment: meta?.allowComments ?? false,
      decide: meta?.allowComments ?? false,
      internalNotes: false,
    }),
    [meta?.allowComments],
  );

  if (view.kind === "loading") {
    return (
      <div className={styles.center}>
        <p className={styles.body}>Loading the review...</p>
      </div>
    );
  }

  if (view.kind === "offline") {
    return (
      <div className={styles.center}>
        <div className={styles.card}>
          <p className={styles.body}>{OFFLINE_MESSAGE}</p>
          <button type="button" className={styles.retry} onClick={() => { setViewStatus({ kind: "loading" }); void probe(); }}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (view.kind === "error") {
    return (
      <div className={styles.center}>
        <div className={styles.card}>
          <p className={styles.body}>{view.message}</p>
          <p className={styles.body}>{DEAD_LINK_HINT}</p>
        </div>
      </div>
    );
  }

  if (view.kind === "locked") {
    return (
      <div className={styles.center}>
        <div className={styles.card}>
          <p className={styles.eyebrow}>Review</p>
          <h1 className={styles.heading}>{view.label ?? "This review is locked"}</h1>
          <p className={styles.body}>Enter the passphrase to open it.</p>
          <form className={styles.form} onSubmit={submitPassphrase}>
            <label htmlFor="review-passphrase" className={styles.label}>
              Passphrase
            </label>
            <input
              id="review-passphrase"
              type="password"
              className={styles.input}
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              autoFocus
            />
            <button type="submit" className={styles.submit} disabled={unlocking}>
              {unlocking ? "Opening..." : "Open the review"}
            </button>
            {passphraseError ? <p className={styles.errorText}>{passphraseError}</p> : null}
          </form>
        </div>
      </div>
    );
  }

  const expiry = formatExpiry(view.meta.expiresAt);

  return (
    <div className={styles.shell}>
      <AppToaster />
      <ReviewRoom
        transport={transport}
        can={can}
        authorName={authorName}
        onAuthorName={handleAuthorName}
        headerSlot={
          <div className={styles.header}>
            {view.meta.label ? <span className={styles.headerLabel}>{view.meta.label}</span> : null}
            {expiry ? <span className={styles.headerExpiry}>Open until {expiry}</span> : null}
          </div>
        }
      />
      {brand?.showPoweredByOnPublicPages ? (
        <p className={styles.footer}>Shared through {brand.companyName}</p>
      ) : null}
    </div>
  );
}
