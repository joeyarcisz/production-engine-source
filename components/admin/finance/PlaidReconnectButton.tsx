"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { bankButtonClasses, bankErrorMessage, bankFetch } from "@/components/admin/finance/bank-fetch";

const API = "/api/admin/integrations/plaid";
const LINK_SCRIPT = "https://cdn.plaid.com/link/v2/stable/link-initialize.js";

type LinkHandler = { open: () => void; destroy: () => void };
type LinkFactory = {
  create: (config: {
    token: string;
    onSuccess: (publicToken: string) => void;
    onExit: (error: { display_message?: string | null; error_message?: string | null } | null) => void;
  }) => LinkHandler;
};

function plaidOnWindow(): LinkFactory | undefined {
  return (window as unknown as { Plaid?: LinkFactory }).Plaid;
}

function loadLink(): Promise<LinkFactory> {
  const ready = plaidOnWindow();
  if (ready) return Promise.resolve(ready);
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${LINK_SCRIPT}"]`);
    const script = existing ?? document.createElement("script");
    script.addEventListener("load", () => {
      const plaid = plaidOnWindow();
      if (plaid) resolve(plaid);
      else reject(new Error("Plaid Link did not load."));
    });
    script.addEventListener("error", () => reject(new Error("Plaid Link could not be loaded.")));
    if (!existing) {
      script.src = LINK_SCRIPT;
      script.async = true;
      document.head.appendChild(script);
    }
  });
}

/**
 * Reconnect: opens Plaid Link in update mode for a connection whose bank wants
 * the person to sign in again. Plaid keeps the same connection, so on success
 * this only asks for a fresh sync.
 */
export default function PlaidReconnectButton({ itemId, institutionName }: { itemId: string; institutionName: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function reconnect() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { linkToken } = await bankFetch<{ linkToken: string }>(`${API}/link-token`, "POST", { itemId });
      const Plaid = await loadLink();
      const handler = Plaid.create({
        token: linkToken,
        onSuccess: () => {
          void (async () => {
            try {
              await bankFetch(`${API}/${encodeURIComponent(itemId)}`, "POST");
              setNotice(`${institutionName ?? "The bank"} is reconnected and synced.`);
              router.refresh();
            } catch (e) {
              setError(bankErrorMessage(e, "The bank signed in, but the sync did not finish. Try Sync now on Integrations."));
            } finally {
              setBusy(false);
              handler.destroy();
            }
          })();
        },
        onExit: (exitError) => {
          if (exitError) setError(exitError.display_message || exitError.error_message || "The bank sign-in was closed before it finished.");
          setBusy(false);
          handler.destroy();
        },
      });
      handler.open();
    } catch (e) {
      setError(bankErrorMessage(e, "Reconnect could not be started."));
      setBusy(false);
    }
  }

  return (
    <div className="space-y-1">
      <button type="button" className={bankButtonClasses} disabled={busy} onClick={reconnect}>
        {busy ? "Reconnecting" : "Reconnect"}
      </button>
      {error ? (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      ) : null}
      {notice ? <p className="text-xs text-green-700">{notice}</p> : null}
    </div>
  );
}
