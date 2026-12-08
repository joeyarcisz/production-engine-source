"use client";
import { useState } from "react";

export function QboSyncNowButton({ invoiceId }: { invoiceId?: string }) {
  const [state, setState] = useState<"idle" | "working" | "done" | "error">("idle");
  async function run() {
    setState("working");
    const response = invoiceId
      ? await fetch("/api/admin/quickbooks/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ entityType: "client_invoice", entityId: invoiceId }) })
      : await fetch("/api/admin/quickbooks/read-sync", { method: "POST" });
    setState(response.ok ? "done" : "error");
  }
  return <button type="button" onClick={run} disabled={state === "working"} className="rounded-md border border-white/15 px-3 py-2 text-sm hover:bg-white/5 disabled:opacity-50">{state === "working" ? "Syncing..." : state === "done" ? "Synced" : state === "error" ? "Sync failed - retry" : invoiceId ? "Export to QuickBooks" : "Sync QuickBooks"}</button>;
}
