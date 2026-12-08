"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import InlineStageDropdown from "@/components/admin/InlineStageDropdown";
import StageTag from "@/components/admin/StageTag";
import { displayErrorMessage, readApiError } from "@/lib/safe-error";
import type { ClientRelationship } from "@/lib/people/detail-loader";

type PatchField =
  | "lastContact"
  | "nextAction"
  | "notes"
  | "billingStreet"
  | "billingCity"
  | "billingState"
  | "billingZip";

/**
 * CRM relationship surface for Client-projecting Persons.
 *
 * Inline-edits stage / lastContact / nextAction / notes against the
 * Person's primary Contact via the existing /api/people/contacts/[id] PATCH
 * route. No new API surface; the Contact row is the source of truth, the
 * Person detail page is just the producer-facing UI.
 */
export default function ClientRelationshipSection({
  relationship,
}: {
  relationship: ClientRelationship;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [stage, setStage] = useState(relationship.stage);
  const [lastContact, setLastContact] = useState<string>(
    relationship.lastContact ? relationship.lastContact.slice(0, 10) : "",
  );
  const [nextAction, setNextAction] = useState(relationship.nextAction ?? "");
  const [notes, setNotes] = useState(relationship.notes ?? "");
  const [billingStreet, setBillingStreet] = useState(relationship.billingStreet ?? "");
  const [billingCity, setBillingCity] = useState(relationship.billingCity ?? "");
  const [billingState, setBillingState] = useState(relationship.billingState ?? "");
  const [billingZip, setBillingZip] = useState(relationship.billingZip ?? "");
  const [saving, setSaving] = useState<PatchField | null>(null);
  const [savedAt, setSavedAt] = useState<PatchField | null>(null);
  const [failed, setFailed] = useState<{ field: PatchField; message: string } | null>(
    null,
  );
  const [open, setOpen] = useState(true);
  const contentId = "client-relationship-panel";

  /**
   * Every field here saves on blur, which is what made the silence expensive.
   * The input keeps whatever the producer typed either way, so a refused save
   * looks exactly like a successful one: the value is on screen, the "saving"
   * chip has gone, and the only difference is a "saved" tick that never
   * appeared and was going to disappear after 1.4 seconds anyway.
   *
   * They move on. Next time they open the card the old value is back, and on
   * a billing address that is the version an invoice was addressed from.
   *
   * The failure is per-field because the eight fields patch independently,
   * and it stays until that field is tried again rather than timing out like
   * the success chip. "Saved" going away claims nothing; "not saved" going
   * away claims the problem is over.
   */
  async function patchContact(field: PatchField, value: string | null) {
    setSaving(field);
    setSavedAt(null);
    setFailed((prev) => (prev?.field === field ? null : prev));
    try {
      const res = await fetch(`/api/people/contacts/${relationship.contactId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: value }),
      });
      if (!res.ok) {
        setFailed({
          field,
          message: await readApiError(
            res,
            "This did not save. What you typed is still here, but the card still holds the old value.",
          ),
        });
        return;
      }
      setSavedAt(field);
      startTransition(() => router.refresh());
      setTimeout(() => setSavedAt(null), 1400);
    } catch (err) {
      setFailed({
        field,
        message: displayErrorMessage(
          err,
          "This did not save. What you typed is still here, but the card still holds the old value.",
        ),
      });
    } finally {
      setSaving(null);
    }
  }

  /** The message for whichever of these fields last failed, if any. */
  function failureFor(...fields: PatchField[]): string | null {
    return failed && fields.includes(failed.field) ? failed.message : null;
  }

  function handleStageUpdated(newStage: string) {
    setStage(newStage);
    startTransition(() => router.refresh());
  }

  return (
    <section className="rounded border border-card-border bg-card/30 overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls={contentId}
            className="flex items-center gap-3 text-left focus:outline-none focus:ring-1 focus:ring-steel/40"
          >
            <span className="text-[11px] uppercase tracking-[0.22em] text-white font-[family-name:var(--font-heading)]">
              Client Relationship
            </span>
            <span className="flex items-center gap-2">
              <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                {open ? "Collapse" : "Expand"}
              </span>
              <Chevron open={open} />
            </span>
          </button>
          <InlineStageDropdown
            stage={stage}
            type="contact"
            entityId={relationship.contactId}
            onUpdated={handleStageUpdated}
          />
        </div>
        <Link
          href={`/app/pipeline/new?contactId=${relationship.contactId}`}
          className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-3 py-1.5 rounded hover:bg-white transition-colors font-[family-name:var(--font-heading)]"
        >
          + New Opportunity
        </Link>
      </header>

      {open ? (
        <div
          id={contentId}
          className="space-y-4 border-t border-card-border/60 px-5 pb-4 pt-4"
        >
          <div className="grid gap-4 sm:grid-cols-3">
            <FieldBlock
              label="Last contact"
              saved={savedAt === "lastContact"}
              saving={saving === "lastContact"}
              failure={failureFor("lastContact")}
            >
              <input
                type="date"
                value={lastContact}
                onChange={(e) => setLastContact(e.target.value)}
                onBlur={() => {
                  const stored = relationship.lastContact?.slice(0, 10) ?? "";
                  if (lastContact !== stored) {
                    patchContact("lastContact", lastContact || null);
                  }
                }}
                className="w-full bg-black/60 border border-card-border text-white text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors"
              />
            </FieldBlock>

            <FieldBlock
              label="Next action"
              saved={savedAt === "nextAction"}
              saving={saving === "nextAction"}
              failure={failureFor("nextAction")}
              className="sm:col-span-2"
            >
              <input
                type="text"
                value={nextAction}
                onChange={(e) => setNextAction(e.target.value)}
                onBlur={() => {
                  if ((nextAction || null) !== (relationship.nextAction ?? null)) {
                    patchContact("nextAction", nextAction.trim() || null);
                  }
                }}
                placeholder="What's the next move?"
                className="w-full bg-black/60 border border-card-border text-white text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted"
              />
            </FieldBlock>
          </div>

          <FieldBlock
            label="Notes"
            saved={savedAt === "notes"}
            saving={saving === "notes"}
            failure={failureFor("notes")}
          >
            <textarea aria-label="Relationship history, hints, anything worth remembering."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={() => {
                if ((notes || null) !== (relationship.notes ?? null)) {
                  patchContact("notes", notes.trim() || null);
                }
              }}
              placeholder="Relationship history, hints, anything worth remembering."
              rows={4}
              className="w-full bg-black/60 border border-card-border text-white text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted resize-y"
            />
          </FieldBlock>

          <FieldBlock
            label="Billing address"
            saved={["billingStreet", "billingCity", "billingState", "billingZip"].includes(savedAt ?? "")}
            saving={["billingStreet", "billingCity", "billingState", "billingZip"].includes(saving ?? "")}
            failure={failureFor("billingStreet", "billingCity", "billingState", "billingZip")}
          >
            <div className="space-y-2">
              <input
                type="text"
                aria-label="Billing street address"
                value={billingStreet}
                onChange={(e) => setBillingStreet(e.target.value)}
                onBlur={() => {
                  if ((billingStreet || null) !== (relationship.billingStreet ?? null)) {
                    patchContact("billingStreet", billingStreet.trim() || null);
                  }
                }}
                placeholder="Street address"
                className="w-full bg-black/60 border border-card-border text-white text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted"
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  aria-label="Billing city"
                  value={billingCity}
                  onChange={(e) => setBillingCity(e.target.value)}
                  onBlur={() => {
                    if ((billingCity || null) !== (relationship.billingCity ?? null)) {
                      patchContact("billingCity", billingCity.trim() || null);
                    }
                  }}
                  placeholder="City"
                  className="w-full bg-black/60 border border-card-border text-white text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted"
                />
                <input
                  type="text"
                  aria-label="Billing state"
                  value={billingState}
                  onChange={(e) => setBillingState(e.target.value)}
                  onBlur={() => {
                    if ((billingState || null) !== (relationship.billingState ?? null)) {
                      patchContact("billingState", billingState.trim() || null);
                    }
                  }}
                  placeholder="State"
                  className="w-full bg-black/60 border border-card-border text-white text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted"
                />
                <input
                  type="text"
                  aria-label="Billing ZIP"
                  value={billingZip}
                  onChange={(e) => setBillingZip(e.target.value)}
                  onBlur={() => {
                    if ((billingZip || null) !== (relationship.billingZip ?? null)) {
                      patchContact("billingZip", billingZip.trim() || null);
                    }
                  }}
                  placeholder="ZIP"
                  className="w-full bg-black/60 border border-card-border text-white text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted"
                />
              </div>
            </div>
          </FieldBlock>

          {relationship.opportunities.length > 0 ? (
            <div className="space-y-2">
              <p className="text-[10px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">
                Active opportunities ({relationship.opportunities.length})
              </p>
              <ul className="divide-y divide-card-border rounded border border-card-border bg-black/40">
                {relationship.opportunities.map((o) => (
                  <li key={o.id}>
                    <Link
                      href={`/app/pipeline/${o.id}`}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-card/40 transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-white text-sm truncate">{o.title}</span>
                          <StageTag stage={o.stage} type="opportunity" />
                        </div>
                        {o.nextAction ? (
                          <p className="mt-1 text-[12px] text-chrome truncate">
                            Next: {o.nextAction}
                          </p>
                        ) : null}
                      </div>
                      <span className="text-[11px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] shrink-0">
                        {formatValueRange(o.estimatedValueLow, o.estimatedValueHigh)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-[12px] text-muted">
              No active opportunities. Use <span className="text-chrome">+ New Opportunity</span> to start one.
            </p>
          )}
        </div>
      ) : null}
    </section>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      className={`w-3 h-3 text-muted transition-transform duration-150 ${
        open ? "rotate-90" : ""
      }`}
      aria-hidden="true"
    >
      <path d="M7 5l6 5-6 5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function FieldBlock({
  label,
  saving,
  saved,
  failure,
  className,
  children,
}: {
  label: string;
  saving: boolean;
  saved: boolean;
  failure?: string | null;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`space-y-1.5 ${className ?? ""}`}>
      <div className="flex items-center justify-between">
        <p className="text-[10px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">
          {label}
        </p>
        {saving ? (
          <span className="text-[9px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
            saving...
          </span>
        ) : failure ? (
          // Sits where "saved" would have gone, so the producer looking for
          // the tick finds this instead of finding nothing.
          <span className="text-[9px] uppercase tracking-widest text-red-400 font-[family-name:var(--font-heading)]">
            not saved
          </span>
        ) : saved ? (
          <span className="text-[9px] uppercase tracking-widest text-emerald-400 font-[family-name:var(--font-heading)]">
            saved
          </span>
        ) : null}
      </div>
      {children}
      {failure ? (
        <p role="alert" className="text-[11px] leading-relaxed text-red-400">
          {failure}
        </p>
      ) : null}
    </div>
  );
}

function formatValueRange(low: number | null, high: number | null): string {
  if (low == null && high == null) return "";
  // PE seam (C2): values arrive as integer CENTS (donor fed Float dollars).
  const fmt = (cents: number) => {
    const n = Math.round(cents / 100);
    return n >= 1000 ? `$${Math.round(n / 1000)}K` : `$${n}`;
  };
  if (low != null && high != null) {
    if (low === high) return fmt(low);
    return `${fmt(low)} to ${fmt(high)}`;
  }
  return fmt((low ?? high) as number);
}
