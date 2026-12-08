"use client";

import { copyText } from "@/lib/clipboard";
import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";

type CrewInvoice = {
  id: string;
  status: string;
  crewMember: { id: string; name: string };
};
type CrewDoc = {
  id: string;
  token: string;
  status: string;
  createdAt: string;
  template: { name: string };
  project: { title: string } | null;
  crewInvoices: CrewInvoice[];
};

export default function CrewDocumentsSection({
  crewMemberId,
  crewMemberName,
}: {
  crewMemberId: string;
  crewMemberName: string;
}) {
  const [documents, setDocuments] = useState<CrewDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  async function reload() {
    const response = await fetch(
      `/api/documents?search=${encodeURIComponent(crewMemberName)}`,
    );
    if (!response.ok) {
      // Without this the list empties and the component returns null, so the
      // whole Documents and Invoices card disappears from the crew page. That
      // reads as "this person has no paperwork", which is the opposite of
      // what happened.
      setLoadFailed(true);
      setLoading(false);
      return;
    }
    setLoadFailed(false);
    const body = (await response.json()) as { documents?: CrewDoc[] };
    setDocuments(
      (body.documents ?? []).filter(
        (document) =>
          document.crewInvoices.length === 0 ||
          document.crewInvoices.some(
            (invoice) => invoice.crewMember.id === crewMemberId,
          ),
      ),
    );
    setLoading(false);
  }
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
    // reload is intentionally keyed only to the crew identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crewMemberId, crewMemberName]);
  async function copyLink(document: CrewDoc) {
    if (!(await copyText(`${window.location.origin}/d/${document.token}`))) return;
    setCopied(document.token);
    setTimeout(() => setCopied(null), 2_000);
  }
  async function markPaid(invoiceId: string) {
    if (
      !window.confirm(
        "Mark this crew invoice paid? This records a payment already made; it does not send money.",
      )
    )
      return;
    // The response was thrown away. This route refuses with a reason a
    // producer can act on, for instance a 409 saying the invoice needs a
    // project and a positive total before it can be marked paid, and all of
    // that was dropped on the floor: the list reloaded still reading unpaid
    // and nothing explained why.
    const response = await fetch(`/api/crew-invoices/${invoiceId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "PAID" }),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      toast.error(body.error ?? "This invoice could not be marked paid. Try again.");
      return;
    }
    await reload();
  }
  // A failed read must not take the card with it. Returning null here is
  // correct for a crew member who genuinely has no paperwork, and wrong for
  // one whose paperwork could not be fetched, and those were the same render.
  if (loadFailed) {
    return (
      <div className="dashboard-card">
        <div className="dashboard-card-header">
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Documents &amp; Invoices
          </h2>
        </div>
        <div className="dashboard-card-body">
          <LoadFailureNotice what="this paperwork" onRetry={() => void reload()} />
        </div>
      </div>
    );
  }
  if (loading || documents.length === 0) return null;
  return (
    <div className="dashboard-card">
      <div className="dashboard-card-header">
        <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          Documents & Invoices
        </h2>
      </div>
      <div className="dashboard-card-body space-y-2">
        {documents.map((document) => {
          const invoice = document.crewInvoices[0];
          return (
            <div
              key={document.id}
              className="flex items-center justify-between p-3 border border-card-border/50"
            >
              <div>
                <Link
                  href={`/app/documents/${document.id}`}
                  className="text-sm text-white hover:text-steel"
                >
                  {document.template.name}
                </Link>
                {document.project ? (
                  <span className="text-muted text-xs ml-2">
                    {document.project.title}
                  </span>
                ) : null}
                <p className="text-muted text-[10px] mt-0.5">
                  {new Date(document.createdAt).toLocaleDateString()}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] px-2 py-0.5 bg-zinc-700 text-zinc-300">
                  {invoice?.status ?? document.status}
                </span>
                {invoice && invoice.status !== "PAID" ? (
                  <button
                    onClick={() => markPaid(invoice.id)}
                    className="text-[10px] text-green-300"
                  >
                    Mark Paid
                  </button>
                ) : null}
                <button
                  onClick={() => copyLink(document)}
                  className="text-[10px] text-muted hover:text-steel"
                >
                  {copied === document.token ? "Copied!" : "Copy Link"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
