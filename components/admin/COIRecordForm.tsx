"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";

/**
 * Front door for `POST /api/pre-pro/coi-records`, which writes a `COIRecord`
 * against an existing `InsuranceRequest`. Before this component the route had
 * zero UI callers, so the readiness engine's "received COI / endorsement" gap
 * was unclearable even once a request existed.
 *
 * Field set is exactly what `COIRecord` holds: namedInsureds (Json array of
 * `{name, kind}`), certificateReceivedAt, expiresAt, notes, plus the status the
 * create sets. The model has no carrier, policy-number, or coverage-limit
 * column, so those go in Notes until columns exist. There is deliberately no
 * numeric coverage field here: a coverage limit is money, and a money input has
 * to carry the shared money-input contract and land in a cents column. Neither
 * exists on this model yet.
 *
 * The route validates dates with `z.string().datetime()`, so the date-only
 * inputs are widened to UTC midnight ISO strings before they are sent. The page
 * renders them back with `toISOString().slice(0, 10)`, which round-trips the
 * exact day the producer typed.
 */

type NamedInsuredKind = "agency" | "client" | "location";

interface NamedInsuredRow {
  name: string;
  kind: NamedInsuredKind;
}

interface Props {
  insuranceRequestId: string;
  /** Label on the submit button. Differs for the first certificate vs a later one. */
  submitLabel?: string;
}

const KIND_LABELS: Record<NamedInsuredKind, string> = {
  agency: "Agency",
  client: "Client",
  location: "Location",
};

const EMPTY_ROW: NamedInsuredRow = { name: "", kind: "location" };

/** "2026-07-31" to "2026-07-31T00:00:00.000Z". Empty input stays undefined. */
function dayToIso(value: string): string | undefined {
  if (!value) return undefined;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

export default function COIRecordForm({
  insuranceRequestId,
  submitLabel = "Record certificate",
}: Props) {
  const router = useRouter();
  const closed = useProjectClosed();
  const [namedInsureds, setNamedInsureds] = useState<NamedInsuredRow[]>([{ ...EMPTY_ROW }]);
  const [certificateReceivedAt, setCertificateReceivedAt] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [expiresAt, setExpiresAt] = useState("");
  const [notes, setNotes] = useState("");
  const [formStatus, setFormStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  if (closed) return null;

  function updateRow(index: number, patch: Partial<NamedInsuredRow>) {
    setNamedInsureds((rows) =>
      rows.map((row, i) => (i === index ? { ...row, ...patch } : row))
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormStatus("sending");
    setError(null);

    const insureds = namedInsureds
      .map((row) => ({ name: row.name.trim(), kind: row.kind }))
      .filter((row) => row.name.length > 0);

    let res: Response;
    try {
      res = await fetch("/api/pre-pro/coi-records", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          insuranceRequestId,
          status: "certificate_received",
          namedInsureds: insureds.length > 0 ? insureds : undefined,
          certificateReceivedAt: dayToIso(certificateReceivedAt),
          expiresAt: dayToIso(expiresAt),
          notes: notes || undefined,
        }),
      });
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
      setFormStatus("error");
      return;
    }

    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not record certificate");
      setFormStatus("error");
      return;
    }

    setNamedInsureds([{ ...EMPTY_ROW }]);
    setCertificateReceivedAt(new Date().toISOString().slice(0, 10));
    setExpiresAt("");
    setNotes("");
    setFormStatus("idle");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 max-w-2xl">
      <div className="flex flex-col gap-2">
        <span className="text-[10px] uppercase tracking-widest text-muted">Named insureds</span>
        {namedInsureds.map((row, i) => (
          <div key={i} className="flex gap-2">
            <input
              type="text"
              aria-label={`Named insured ${i + 1}`}
              value={row.name}
              onChange={(e) => updateRow(i, { name: e.target.value })}
              className="flex-1 bg-transparent border border-card-border rounded px-3 py-2 text-steel"
              placeholder="Riverfront Studios"
            />
            <select
              aria-label={`Named insured ${i + 1} kind`}
              value={row.kind}
              onChange={(e) => updateRow(i, { kind: e.target.value as NamedInsuredKind })}
              className="bg-transparent border border-card-border rounded px-3 py-2 text-steel"
            >
              {(Object.keys(KIND_LABELS) as NamedInsuredKind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
        ))}
        <button
          type="button"
          onClick={() => setNamedInsureds((rows) => [...rows, { ...EMPTY_ROW }])}
          className="self-start text-[10px] uppercase tracking-widest text-chrome hover:text-steel"
        >
          + Add named insured
        </button>
      </div>

      <div className="flex gap-3 flex-wrap">
        <label className="block flex-1 min-w-[9rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            Certificate received
          </span>
          <input
            type="date"
            value={certificateReceivedAt}
            onChange={(e) => setCertificateReceivedAt(e.target.value)}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          />
        </label>
        <label className="block flex-1 min-w-[9rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">Expires</span>
          <input
            type="date"
            value={expiresAt}
            onChange={(e) => setExpiresAt(e.target.value)}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          />
        </label>
      </div>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Notes</span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
          placeholder="Carrier, policy number, coverage limits, where the certificate is filed"
        />
      </label>

      <button
        type="submit"
        disabled={formStatus === "sending"}
        className="self-start px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest"
      >
        {formStatus === "sending" ? "Recording..." : submitLabel}
      </button>
      {error && (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      )}
    </form>
  );
}
