"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CLIENT_COMMUNICATION_TEMPLATES } from "@/lib/client-communication-templates";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";

interface DraftMessage {
  id: string;
  subject: string;
  bodyText: string;
  toAddresses: string[];
  fromAddress: string;
}

interface Props {
  opportunityId: string;
  open: boolean;
  onClose: () => void;
}

export default function OpportunityFollowUpModal({
  opportunityId,
  open,
  onClose,
}: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<DraftMessage | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [originalSubject, setOriginalSubject] = useState("");
  const [originalBody, setOriginalBody] = useState("");
  const [originalRecipient, setOriginalRecipient] = useState("");
  const [subject, setSubject] = useState("");
  const [bodyText, setBodyText] = useState("");
  const [recipient, setRecipient] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [appliedTemplateTitle, setAppliedTemplateTitle] = useState<string | null>(null);
  const [templating, setTemplating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function syncDraftMessage(message: DraftMessage, fallbackRecipient = "") {
    const nextRecipient = message.toAddresses[0] ?? fallbackRecipient;
    setDraft(message);
    setSubject(message.subject);
    setBodyText(message.bodyText);
    setOriginalSubject(message.subject);
    setOriginalBody(message.bodyText);
    setRecipient(nextRecipient);
    setOriginalRecipient(nextRecipient);
  }

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    async function loadDraft() {
      setLoading(true);
      setError(null);
      setSelectedTemplateId("");
      setAppliedTemplateTitle(null);
      setDraft(null);
      setRunId(null);
      setSubject("");
      setBodyText("");
      setRecipient("");
      setOriginalSubject("");
      setOriginalBody("");
      setOriginalRecipient("");
      try {
        const res = await fetch(
          `/api/people/opportunities/${opportunityId}/draft-followup`,
          { method: "POST", headers: { "Content-Type": "application/json" } }
        );
        if (!res.ok) {
          throw new ApiMessageError(
            await readApiError(
              res,
              "The follow-up draft could not be generated. Try again."
            )
          );
        }
        const data = await res.json();
        if (cancelled) return;
        syncDraftMessage(
          data.message,
          data.message.toAddresses[0] ?? data.recipient?.email ?? "",
        );
        setRunId(data.runId);
      } catch (err) {
        if (!cancelled) {
          setError(
            displayErrorMessage(
              err,
              "The follow-up draft could not be generated. Try again."
            )
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadDraft();
    return () => {
      cancelled = true;
    };
  }, [open, opportunityId]);

  const edited =
    subject !== originalSubject ||
    bodyText !== originalBody ||
    recipient !== originalRecipient;

  async function recordFeedback(action: "accepted" | "edited" | "rejected") {
    if (!runId) return;
    fetch(
      `/api/people/opportunities/${opportunityId}/assistant-runs/${runId}/feedback`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      }
    ).catch(() => {
      // failure-honesty: silent because this only tells the draft model whether
      // its output was kept. The producer never sees the result, it changes
      // nothing about the message they just sent, saved, or discarded, and
      // there is no action they would take differently knowing it missed.
    });
  }

  async function patchDraft(): Promise<boolean> {
    if (!draft) return false;
    setSaving(true);
    try {
      const res = await fetch(
        `/api/people/opportunities/${opportunityId}/messages/${draft.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            subject,
            bodyText,
            toAddresses: recipient ? [recipient] : [],
          }),
        }
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The draft could not be saved. Try again.")
        );
      }
      setOriginalSubject(subject);
      setOriginalBody(bodyText);
      setOriginalRecipient(recipient);
      return true;
    } catch (err) {
      setError(
        displayErrorMessage(err, "The draft could not be saved. Try again.")
      );
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleSave() {
    if (!draft) return;
    const ok = await patchDraft();
    if (ok && edited && runId) {
      recordFeedback("edited");
    }
  }

  async function handleSend() {
    if (!draft) return;
    setError(null);
    const ok = edited ? await patchDraft() : true;
    if (!ok) return;
    setSending(true);
    try {
      const res = await fetch(
        `/api/people/opportunities/${opportunityId}/messages/${draft.id}/send`,
        { method: "POST" }
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The follow-up could not be sent. Try again.")
        );
      }
      if (runId) {
        recordFeedback(edited ? "edited" : "accepted");
      }
      router.refresh();
      onClose();
    } catch (err) {
      setError(
        displayErrorMessage(err, "The follow-up could not be sent. Try again.")
      );
    } finally {
      setSending(false);
    }
  }

  async function handleDiscard() {
    if (!draft) {
      onClose();
      return;
    }
    setError(null);
    try {
      const res = await fetch(
        `/api/people/opportunities/${opportunityId}/messages/${draft.id}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The draft could not be discarded. Try again.")
        );
      }
      recordFeedback("rejected");
    } catch (err) {
      // Closing here was the lie: the modal went away, so the draft looked
      // discarded, while the record was still on the opportunity. A non-ok
      // response never even reached this catch, since fetch does not throw
      // on a 500. Stay open and say so.
      setError(
        displayErrorMessage(err, "The draft could not be discarded. Try again.")
      );
      return;
    }
    router.refresh();
    onClose();
  }

  async function handleUseTemplate() {
    if (!selectedTemplateId) return;
    setTemplating(true);
    setError(null);
    try {
      if (draft) {
        const deleteRes = await fetch(
          `/api/people/opportunities/${opportunityId}/messages/${draft.id}`,
          { method: "DELETE" },
        );
        if (!deleteRes.ok) {
          throw new ApiMessageError(
            await readApiError(
              deleteRes,
              "The current draft could not be replaced. Try again.",
            ),
          );
        }
        setDraft(null);
        setRunId(null);
        setSubject("");
        setBodyText("");
        setRecipient("");
        setOriginalSubject("");
        setOriginalBody("");
        setOriginalRecipient("");
      }

      const res = await fetch(
        `/api/people/opportunities/${opportunityId}/message-template-draft`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ templateId: selectedTemplateId }),
        },
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The template draft could not be created. Try again."),
        );
      }
      const data = await res.json();
      syncDraftMessage(data.message);
      setRunId(null);
      setAppliedTemplateTitle(data.template?.title ?? null);
      router.refresh();
    } catch (err) {
      setError(
        displayErrorMessage(err, "The template draft could not be created. Try again."),
      );
    } finally {
      setTemplating(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="dashboard-card w-full max-w-2xl max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dashboard-card-header flex items-center justify-between">
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Draft Follow-Up
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-muted hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)]"
          >
            Close
          </button>
        </div>

        <div className="dashboard-card-body space-y-4">
          {loading && (
            <p className="text-sm text-muted">Drafting with AI...</p>
          )}

          {!loading && (
            <div className="rounded border border-card-border bg-black/25 p-3 space-y-3">
              <label
                htmlFor="client-template"
                className="block text-xs uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]"
              >
                Client Template
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <select
                  id="client-template"
                  value={selectedTemplateId}
                  onChange={(e) => setSelectedTemplateId(e.target.value)}
                  className="min-w-0 flex-1 bg-black/60 border border-card-border text-white text-sm px-3 py-2.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors"
                >
                  <option value="">Choose a client comms template...</option>
                  {CLIENT_COMMUNICATION_TEMPLATES.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.title}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleUseTemplate}
                  disabled={
                    templating || saving || sending || !selectedTemplateId
                  }
                  className="bg-steel text-black px-4 py-2.5 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
                >
                  {templating ? "Creating..." : "Use Template"}
                </button>
              </div>
            </div>
          )}

          {!loading && draft && (
            <>
              <div>
                <label
                  htmlFor="recipient"
                  className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]"
                >
                  To
                </label>
                <input
                  id="recipient"
                  type="email"
                  value={recipient}
                  onChange={(e) => setRecipient(e.target.value)}
                  className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors"
                  placeholder="recipient@example.com"
                />
              </div>

              <div>
                <label
                  htmlFor="subject"
                  className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]"
                >
                  Subject
                </label>
                <input
                  id="subject"
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors"
                />
              </div>

              <div>
                <label
                  htmlFor="body"
                  className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]"
                >
                  Body
                </label>
                <textarea
                  id="body"
                  value={bodyText}
                  onChange={(e) => setBodyText(e.target.value)}
                  rows={14}
                  className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors font-mono leading-relaxed"
                />
              </div>

              <p className="text-xs text-chrome">
                Sending from {draft.fromAddress}. Replies thread back to this
                opportunity automatically.
              </p>
              {appliedTemplateTitle ? (
                <p className="text-xs text-amber-300 uppercase tracking-widest font-[family-name:var(--font-heading)]">
                  Template: {appliedTemplateTitle}
                </p>
              ) : edited && runId ? (
                <p className="text-xs text-amber-300 uppercase tracking-widest font-[family-name:var(--font-heading)]">
                  Edited from AI draft
                </p>
              ) : null}
            </>
          )}

          {error && (
            <p className="text-rose-400 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)]">
              {error}
            </p>
          )}

          {!loading && draft && (
            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={handleSend}
                disabled={sending || saving || !recipient.trim()}
                className="bg-steel text-black px-6 py-3 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
              >
                {sending ? "Sending..." : "Send"}
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={sending || saving || !edited}
                className="text-muted hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50 px-4 py-3"
              >
                {saving ? "Saving..." : "Save Draft"}
              </button>
              <button
                type="button"
                onClick={handleDiscard}
                disabled={sending || saving}
                className="ml-auto text-rose-400 hover:text-rose-300 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50"
              >
                Discard
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
