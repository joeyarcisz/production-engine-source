"use client";

import { useState } from "react";

interface Props {
  token: string;
  contactFirstName: string | null;
  estimateNumber: string;
  /** The viewer is signed in to this workspace: show, but do not answer. */
  preview?: boolean;
}

type ResponseState =
  | { type: "idle" }
  | { type: "submitting"; action: "approve" | "revise" }
  | { type: "approved" }
  | { type: "revisionRequested" }
  | { type: "error"; message: string };

export default function EstimatePortalClient({
  token,
  contactFirstName,
  estimateNumber,
  preview = false,
}: Props) {
  const [modal, setModal] = useState<"approve" | "revise" | null>(null);
  const [message, setMessage] = useState("");
  const [state, setState] = useState<ResponseState>({ type: "idle" });

  async function submit(action: "approve" | "revise") {
    if (action === "revise" && !message.trim()) return;
    setState({ type: "submitting", action });
    try {
      const res = await fetch(`/api/estimates/public/${token}/respond`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, message: message.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setState({
          type: "error",
          message: data?.error ?? "Something went wrong. Please try again.",
        });
        return;
      }
      setState({
        type: action === "approve" ? "approved" : "revisionRequested",
      });
      setModal(null);
    } catch {
      setState({
        type: "error",
        message: "Network error. Please check your connection and try again.",
      });
    }
  }

  function handlePrint() {
    window.print();
  }

  if (state.type === "approved") {
    return (
      <section className="mb-10 bg-green-500/10 border border-green-500/30 rounded p-6 text-center">
        <p className="text-base text-green-400 mb-2">
          Thank you{contactFirstName ? `, ${contactFirstName}` : ""}.
        </p>
        <p className="text-sm text-muted">
          Your project is confirmed. Our team will be in touch with next steps
          within one business day.
        </p>
      </section>
    );
  }

  if (state.type === "revisionRequested") {
    return (
      <section className="mb-10 bg-amber-500/10 border border-amber-500/30 rounded p-6 text-center">
        <p className="text-base text-amber-400 mb-2">Got it.</p>
        <p className="text-sm text-muted">
          We will review your notes and send an updated estimate soon.
        </p>
      </section>
    );
  }

  return (
    <section className="mb-10">
      {preview && (
        <p role="status" className="mb-3 rounded border border-card-border px-4 py-3 text-center text-xs text-muted">
          Preview: this is what your client sees. Approve and Request Changes
          work only for them.
        </p>
      )}
      <div className="flex flex-col sm:flex-row gap-3">
        <button
          onClick={() => setModal("approve")}
          disabled={preview}
          className="flex-1 bg-[#F5A623] hover:bg-[#ffb84d] text-black text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] font-bold px-6 py-4 rounded transition-colors disabled:cursor-not-allowed disabled:opacity-40"
        >
          Approve Estimate
        </button>
        <button
          onClick={() => setModal("revise")}
          disabled={preview}
          className="flex-1 bg-transparent border border-card-border hover:border-white text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] px-6 py-4 rounded transition-colors disabled:cursor-not-allowed disabled:opacity-40"
        >
          Request Changes
        </button>
        <button
          onClick={handlePrint}
          className="text-xs uppercase tracking-widest text-muted hover:text-white px-6 py-4 transition-colors"
        >
          Print
        </button>
      </div>

      {state.type === "error" && (
        <p className="mt-3 text-sm text-red-400">{state.message}</p>
      )}

      {/* Approve modal */}
      {modal === "approve" && (
        <Modal onClose={() => setModal(null)}>
          <h3 className="text-xl font-[family-name:var(--font-heading)] mb-3">
            Approve estimate {estimateNumber}?
          </h3>
          <p className="text-sm text-muted mb-4">
            By approving, you are confirming the project scope and budget. Our
            team will be in touch with next steps within one business day.
          </p>
          <label
            htmlFor="estimate-portal-client-anything-to-add-optional"
            className="block text-[10px] uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]"
          >
            Anything to add? (optional)
          </label>
          <textarea
            id="estimate-portal-client-anything-to-add-optional"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={3}
            className="w-full bg-black border border-card-border rounded px-3 py-2 text-sm text-white placeholder:text-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-[#F5A623]/60 resize-none mb-5"
            placeholder="Optional message for the team..."
          />
          <div className="flex gap-3 justify-end">
            <button
              onClick={() => setModal(null)}
              disabled={state.type === "submitting"}
              className="text-xs uppercase tracking-widest text-muted hover:text-white px-4 py-2 transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={() => submit("approve")}
              disabled={state.type === "submitting"}
              className="bg-[#F5A623] hover:bg-[#ffb84d] disabled:opacity-60 text-black text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] font-bold px-5 py-2 rounded transition-colors"
            >
              {state.type === "submitting"
                ? "Submitting..."
                : "Confirm Approval"}
            </button>
          </div>
        </Modal>
      )}

      {/* Revise modal */}
      {modal === "revise" && (
        <Modal onClose={() => setModal(null)}>
          <h3 className="text-xl font-[family-name:var(--font-heading)] mb-3">
            Request changes
          </h3>
          <p className="text-sm text-muted mb-4">
            Let us know what you would like adjusted. We will review and send an
            updated estimate.
          </p>
          <label
            htmlFor="estimate-portal-client-what-would-you-like-to-change"
            className="block text-[10px] uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]"
          >
            What would you like to change? *
          </label>
          <textarea
            id="estimate-portal-client-what-would-you-like-to-change"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={4}
            required
            className="w-full bg-black border border-card-border rounded px-3 py-2 text-sm text-white placeholder:text-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-[#F5A623]/60 resize-none mb-5"
            placeholder="e.g., Can we drop the second camera and use that budget on a longer post timeline?"
          />
          <div className="flex gap-3 justify-end">
            <button
              onClick={() => setModal(null)}
              disabled={state.type === "submitting"}
              className="text-xs uppercase tracking-widest text-muted hover:text-white px-4 py-2 transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={() => submit("revise")}
              disabled={state.type === "submitting" || !message.trim()}
              className="bg-[#F5A623] hover:bg-[#ffb84d] disabled:opacity-60 text-black text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] font-bold px-5 py-2 rounded transition-colors"
            >
              {state.type === "submitting" ? "Sending..." : "Send Request"}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}

function Modal({
  children,
  onClose,
}: {
  children: React.ReactNode;
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-card border border-card-border rounded p-6 max-w-md w-full"
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}
