"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   GLM Admin clone (module 3): the donor's init-from-props / fetch-into-state
   effects are kept VERBATIM; PE's stricter compiler rule flags the pattern.
   Revisit per-component when the clone stabilizes. */


import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { AdminDateInput } from "@/components/admin/AdminDateInput";
import DialogShell from "@/components/admin/DialogShell";
import { SourceRow, sheetActionClasses, sheetPrimaryClasses } from "@/components/admin/AddSheetParts";
import { readApiError } from "@/lib/safe-error";
import {
  TRAVEL_MODES,
  MODE_LABELS,
  TRAVELER_TYPE_LABELS,
  lodgingCostCents,
  lodgingNights,
  parseCostCents,
  type TravelResponse,
  type TravelerRow,
  type TravelerStatus,
  type TravelerType,
  type ProjectPerson,
  type ScheduleDayOption,
  type TransportRecord,
  type LodgingRecord,
} from "@/lib/travel";
import { formatCents, mulCents } from "@/lib/money";

// ---------------------------------------------------------------------------
// Shared styling (matches the donor admin: square corners, teal #2f6b7a primary,
// uppercase Rajdhani labels). dashboard-card classes come from globals.css.
// ---------------------------------------------------------------------------

const CYAN = "#2f6b7a";
const inputCls =
  "w-full bg-card border border-card-border rounded-sm px-2.5 py-1.5 text-sm text-steel placeholder:text-muted/50 focus:border-chrome outline-none";
const labelCls =
  "block text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-1";
const ghostBtn =
  "text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50";
const primaryBtn =
  "bg-[#2f6b7a] text-black border border-[#2f6b7a] hover:bg-white px-3.5 py-2 text-[10px] uppercase tracking-[0.2em] font-semibold font-[family-name:var(--font-heading)] disabled:opacity-50 transition-colors rounded-sm";
const subtleBtn =
  "border border-card-border text-[10px] uppercase tracking-widest text-steel hover:border-chrome hover:text-white px-2.5 py-1.5 font-[family-name:var(--font-heading)] rounded-sm transition-colors disabled:opacity-50";

// ---------------------------------------------------------------------------
// Formatters. Everything stored as UTC wall-clock, so render in UTC.
// ---------------------------------------------------------------------------

function fmtDate(iso: string | null) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}
function fmtDateTime(iso: string | null) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  });
}
function fmtTime(iso: string | null) {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
}
function fmtDayLabel(date: string, label: string | null) {
  const d = new Date(date).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
  return label ? `${label} · ${d}` : d;
}
// Stored UTC ISO -> the value a <input type="date"> / <input type="datetime-local">
// expects. Slicing the UTC ISO round-trips because the server re-parses these
// inputs as UTC wall-clock (see lib/travel.ts).
function isoToDateInput(iso: string | null) {
  return iso ? new Date(iso).toISOString().slice(0, 10) : "";
}
function isoToDateTimeInput(iso: string | null) {
  return iso ? new Date(iso).toISOString().slice(0, 16) : "";
}
/** Stored cents back into the plain dollars the form field holds. */
function centsToInput(cents: number | null) {
  return cents === null ? "" : (cents / 100).toFixed(2);
}

/**
 * What a stay cost. A total the producer typed reads plainly; a total worked
 * out from the nightly rate says so, because the folio usually differs and the
 * producer should know which number they are looking at.
 */
function LodgingCost({ lodging }: { lodging: LodgingRecord }) {
  const { cents, derived } = lodgingCostCents(lodging);
  if (cents === null) return null;
  return (
    <span
      className="text-[11px] text-steel shrink-0 pt-0.5 tabular-nums"
      title={derived ? "Nightly rate times nights. No total entered." : undefined}
    >
      {formatCents(cents, { currency: lodging.currency })}
      {derived ? <span className="text-muted"> est</span> : null}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Chips
// ---------------------------------------------------------------------------

const STATUS_META: Record<TravelerStatus, { label: string; color: string }> = {
  complete: { label: "Complete", color: "#3b654d" },
  partial: { label: "Booked", color: "#4a5560" },
  needs_flight: { label: "Needs Flight", color: "#8a6228" },
  needs_hotel: { label: "Needs Hotel", color: "#8a6228" },
  none: { label: "Needs Travel", color: "#8a6228" },
};

const TYPE_COLOR: Record<TravelerType, string> = {
  crew: "#2f6b7a",
  cast: "#5b4a6b",
  client: "#8a6228",
  other: "#4a5560",
};

function Chip({ label, color }: { label: string; color: string }) {
  return (
    <span
      className="inline-flex items-center px-2 py-0.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] rounded-sm"
      style={{ backgroundColor: `${color}22`, color }}
    >
      {label}
    </span>
  );
}

function Dot({ gap }: { gap?: boolean }) {
  return (
    <span
      className="inline-block w-1.5 h-1.5 rounded-full shrink-0"
      style={{ backgroundColor: gap ? "#8a6228" : CYAN }}
    />
  );
}

// ---------------------------------------------------------------------------
// Record form: add OR edit a transport / lodging record.
//  - `fixed` locks the traveler (adding to an existing traveler).
//  - `edit` switches to edit mode: traveler + record-type are locked, fields
//    pre-fill, and submit PATCHes instead of POSTing.
//  - neither: full add form with the traveler picker.
// ---------------------------------------------------------------------------

type FixedTraveler = { kind: TravelerType; refId: string | null; name: string };
type EditTarget = { id: string; recordType: "transport" | "lodging"; initial: Record<string, string> };

function RecordForm({
  projectId,
  people,
  fixed,
  defaultRecordType,
  edit,
  onDone,
  onCancel,
}: {
  projectId: string;
  people: ProjectPerson[];
  fixed?: FixedTraveler;
  defaultRecordType?: "transport" | "lodging";
  edit?: EditTarget;
  onDone: () => void;
  onCancel: () => void;
}) {
  const isEdit = !!edit;
  const [recordType, setRecordType] = useState<"transport" | "lodging">(
    edit?.recordType ?? defaultRecordType ?? "transport",
  );
  const [travelerType, setTravelerType] = useState<TravelerType>(fixed?.kind ?? "crew");
  const [refId, setRefId] = useState<string>(fixed?.refId ?? "");
  const [otherName, setOtherName] = useState<string>(fixed?.kind === "other" ? fixed.name : "");
  const [fields, setFields] = useState<Record<string, string>>(edit?.initial ?? {});
  const [status, setStatus] = useState<"idle" | "saving" | "error">("idle");

  const pickable = people.filter((p) => p.kind === travelerType);
  const set = (k: string, v: string) => {
    setFields((f) => ({ ...f, [k]: v }));
    if (status === "error") setStatus("idle");
  };
  // Switching record type clears fields so the other type's values don't bleed
  // into the request body.
  const switchRecordType = (rt: "transport" | "lodging") => {
    setRecordType(rt);
    setFields({});
  };

  const travelerChosen = !!fixed || isEdit || (travelerType === "other" ? otherName.trim().length > 0 : refId.length > 0);
  const minFields = recordType === "lodging" ? (fields.propertyName ?? "").trim().length > 0 : true;

  // What the total will read as if left blank. Shown as the placeholder so the
  // producer can see the arithmetic before deciding to override it.
  const derivedTotalHint = (() => {
    if (recordType !== "lodging") return null;
    let rateCents: number | null;
    try {
      rateCents = parseCostCents(fields.nightlyRate);
    } catch {
      return null;
    }
    const nights = lodgingNights(fields.checkIn || null, fields.checkOut || null);
    if (rateCents === null || nights === null) return null;
    return `${formatCents(mulCents(rateCents, nights))} (${nights} ${nights === 1 ? "night" : "nights"})`;
  })();
  const canSubmit = status !== "saving" && travelerChosen && minFields;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setStatus("saving");

    let url: string;
    let method: string;
    let body: Record<string, string>;

    if (edit) {
      url = `/api/production/projects/${projectId}/travel/${edit.id}?type=${edit.recordType}`;
      method = "PATCH";
      body = { ...fields };
    } else {
      const identity: Record<string, string> = { travelerType };
      if (fixed) {
        if (fixed.kind === "crew") identity.crewMemberId = fixed.refId ?? "";
        else if (fixed.kind === "cast") identity.castMemberId = fixed.refId ?? "";
        else if (fixed.kind === "client") identity.contactId = fixed.refId ?? "";
        else identity.travelerName = fixed.name;
        identity.travelerType = fixed.kind;
      } else if (travelerType === "other") {
        identity.travelerName = otherName;
      } else if (travelerType === "crew") identity.crewMemberId = refId;
      else if (travelerType === "cast") identity.castMemberId = refId;
      else if (travelerType === "client") identity.contactId = refId;

      url = `/api/production/projects/${projectId}/travel`;
      method = "POST";
      body = { ...identity, recordType, ...fields };
    }

    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setStatus("error");
        return;
      }
      onDone();
    } catch {
      setStatus("error");
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3 p-3 border border-card-border bg-black/40 rounded-sm">
      {!fixed && !isEdit && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Traveler type</label>
            <div className="flex gap-1 flex-wrap">
              {(Object.keys(TRAVELER_TYPE_LABELS) as TravelerType[]).map((t) => (
                <button
                  type="button"
                  key={t}
                  onClick={() => { setTravelerType(t); setRefId(""); }}
                  className={`px-2.5 py-1.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] rounded-sm border transition-colors ${
                    travelerType === t ? "border-[#2f6b7a] text-white bg-[#2f6b7a]/10" : "border-card-border text-muted hover:text-steel"
                  }`}
                >
                  {TRAVELER_TYPE_LABELS[t]}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className={labelCls}>Traveler</label>
            {travelerType === "other" ? (
              <input className={inputCls} placeholder="Name" value={otherName} onChange={(e) => setOtherName(e.target.value)} />
            ) : (
              <select className={inputCls} value={refId} onChange={(e) => setRefId(e.target.value)}>
                <option value="">Select {TRAVELER_TYPE_LABELS[travelerType].toLowerCase()}...</option>
                {pickable.map((p) => (
                  <option key={p.refId} value={p.refId}>
                    {p.name}{p.role ? ` · ${p.role}` : ""}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      )}

      {!isEdit && (
        <div className="flex gap-1">
          {(["transport", "lodging"] as const).map((rt) => (
            <button
              type="button"
              key={rt}
              onClick={() => switchRecordType(rt)}
              className={`px-2.5 py-1.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] rounded-sm border transition-colors ${
                recordType === rt ? "border-[#2f6b7a] text-white bg-[#2f6b7a]/10" : "border-card-border text-muted hover:text-steel"
              }`}
            >
              {rt === "transport" ? "Flight / Transport" : "Hotel"}
            </button>
          ))}
        </div>
      )}

      {recordType === "transport" ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Mode</label>
            <select className={inputCls} value={fields.mode ?? "flight"} onChange={(e) => set("mode", e.target.value)}>
              {TRAVEL_MODES.map((m) => (
                <option key={m} value={m}>{MODE_LABELS[m]}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Carrier</label>
            <input className={inputCls} placeholder="e.g. American 1423" value={fields.carrier ?? ""} onChange={(e) => set("carrier", e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>From</label>
            <input className={inputCls} placeholder="Chicago" value={fields.fromLocation ?? ""} onChange={(e) => set("fromLocation", e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>To</label>
            <input className={inputCls} placeholder="SLC" value={fields.toLocation ?? ""} onChange={(e) => set("toLocation", e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Depart</label>
            <input type="datetime-local" className={inputCls} value={fields.departAt ?? ""} onChange={(e) => set("departAt", e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Arrive</label>
            <input type="datetime-local" className={inputCls} value={fields.arriveAt ?? ""} onChange={(e) => set("arriveAt", e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Confirmation #</label>
            <input className={inputCls} value={fields.confirmationNumber ?? ""} onChange={(e) => set("confirmationNumber", e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Cost</label>
            <input className={inputCls} inputMode="decimal" placeholder="480.00" value={fields.cost ?? ""} onChange={(e) => set("cost", e.target.value)} />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className={labelCls}>Property</label>
            <input className={inputCls} placeholder="Hotel name" value={fields.propertyName ?? ""} onChange={(e) => set("propertyName", e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Address</label>
            <input className={inputCls} value={fields.address ?? ""} onChange={(e) => set("address", e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Check-in</label>
            <AdminDateInput className={inputCls} value={fields.checkIn ?? ""} onChange={(e) => set("checkIn", e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Check-out</label>
            <AdminDateInput className={inputCls} value={fields.checkOut ?? ""} onChange={(e) => set("checkOut", e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Confirmation #</label>
            <input className={inputCls} value={fields.confirmationNumber ?? ""} onChange={(e) => set("confirmationNumber", e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Nightly rate</label>
            <input className={inputCls} inputMode="decimal" placeholder="189.00" value={fields.nightlyRate ?? ""} onChange={(e) => set("nightlyRate", e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Total</label>
            <input className={inputCls} inputMode="decimal" placeholder={derivedTotalHint ?? "Rate x nights"} value={fields.totalCost ?? ""} onChange={(e) => set("totalCost", e.target.value)} />
          </div>
          <p className="sm:col-span-2 text-[10px] text-muted">
            Leave the total blank and we will show the rate times the nights.
            Enter it from the folio when taxes and fees make the two differ.
          </p>
        </div>
      )}

      <div className="flex items-center gap-3 flex-wrap">
        <button type="submit" className={primaryBtn} disabled={!canSubmit}>
          {status === "saving" ? "Saving..." : isEdit ? "Save changes" : "Save"}
        </button>
        <button type="button" onClick={onCancel} className={ghostBtn}>Cancel</button>
        {status === "error" && <span className="text-[11px] text-red-300">Could not save. Check the fields and retry.</span>}
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Traveler card (By person)
// ---------------------------------------------------------------------------

function TravelerCard({
  projectId,
  traveler,
  people,
  onChanged,
}: {
  projectId: string;
  traveler: TravelerRow;
  people: ProjectPerson[];
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState<"transport" | "lodging" | null>(null);
  const [editing, setEditing] = useState<EditTarget | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState(false);

  const status = STATUS_META[traveler.status];
  const hasFlights = traveler.transport.length > 0;
  const hasHotel = traveler.lodging.length > 0;
  const hasDep = traveler.departures.length > 0;

  async function removeRecord(recordId: string, type: "transport" | "lodging") {
    setDeletingId(recordId);
    setRemoveError(false);
    try {
      const res = await fetch(`/api/production/projects/${projectId}/travel/${recordId}?type=${type}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (res.ok) onChanged();
      else setRemoveError(true);
    } catch {
      setRemoveError(true);
    } finally {
      setDeletingId(null);
    }
  }

  function startEditTransport(t: TransportRecord) {
    setEditing({
      id: t.id,
      recordType: "transport",
      initial: {
        mode: t.mode,
        carrier: t.carrier ?? "",
        fromLocation: t.fromLocation ?? "",
        toLocation: t.toLocation ?? "",
        departAt: isoToDateTimeInput(t.departAt),
        arriveAt: isoToDateTimeInput(t.arriveAt),
        confirmationNumber: t.confirmationNumber ?? "",
        cost: centsToInput(t.costCents),
      },
    });
  }
  function startEditLodging(l: LodgingRecord) {
    setEditing({
      id: l.id,
      recordType: "lodging",
      initial: {
        propertyName: l.propertyName,
        address: l.address ?? "",
        checkIn: isoToDateInput(l.checkIn),
        checkOut: isoToDateInput(l.checkOut),
        confirmationNumber: l.confirmationNumber ?? "",
        nightlyRate: centsToInput(l.nightlyRateCents),
        // Only what was stored. Seeding the derived total here would turn a
        // convenience into a saved number the producer never typed.
        totalCost: centsToInput(l.totalCostCents),
      },
    });
  }

  return (
    <div className="border border-card-border/60 hover:border-card-border transition-colors rounded-sm">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center gap-3 p-3 text-left"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm text-white">{traveler.name}</span>
            {traveler.role && <span className="text-[11px] text-muted">{traveler.role}</span>}
            <Chip label={TRAVELER_TYPE_LABELS[traveler.kind]} color={TYPE_COLOR[traveler.kind]} />
          </div>
          <div className="flex items-center gap-3 mt-1.5 text-[11px] text-muted flex-wrap">
            <span className="inline-flex items-center gap-1.5">
              <Dot gap={traveler.status === "needs_flight" || traveler.status === "none"} />
              {hasFlights ? `${traveler.transport.length} transport` : "No flight"}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Dot gap={traveler.status === "needs_hotel"} />
              {hasHotel ? traveler.lodging[0].propertyName : "No hotel"}
            </span>
            {hasDep && (
              <span className="inline-flex items-center gap-1.5">
                <Dot /> {traveler.departures.length} departure{traveler.departures.length > 1 ? "s" : ""}
              </span>
            )}
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2 shrink-0">
          <Chip label={status.label} color={status.color} />
          <span className="text-chrome text-xs">{open ? "▾" : "▸"}</span>
        </div>
      </button>

      {open && (
        <div className="border-t border-card-border/60 p-3 space-y-3 bg-black/30">
          {editing ? (
            <RecordForm
              projectId={projectId}
              people={people}
              fixed={{ kind: traveler.kind, refId: traveler.refId, name: traveler.name }}
              edit={editing}
              onDone={() => { setEditing(null); onChanged(); }}
              onCancel={() => setEditing(null)}
            />
          ) : (
            <>
              {traveler.transport.map((t) => (
                <div key={t.id} className="flex items-start gap-3 text-[12px]">
                  <span className="text-[10px] uppercase tracking-widest text-muted w-20 shrink-0 pt-0.5 font-[family-name:var(--font-heading)]">{t.modeLabel}</span>
                  <div className="flex-1 min-w-0">
                    <div className="text-steel">
                      {t.carrier && <span className="text-white">{t.carrier} </span>}
                      {(t.fromLocation || t.toLocation) && <span>{t.fromLocation} → {t.toLocation}</span>}
                    </div>
                    <div className="text-[11px] text-muted">
                      {[fmtDateTime(t.departAt), t.confirmationNumber ? `Conf ${t.confirmationNumber}` : null].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  {t.costCents !== null && (
                    <span className="text-[11px] text-steel shrink-0 pt-0.5 tabular-nums">
                      {formatCents(t.costCents, { currency: t.currency })}
                    </span>
                  )}
                  <button onClick={() => startEditTransport(t)} className={ghostBtn}>Edit</button>
                  <button onClick={() => removeRecord(t.id, "transport")} disabled={deletingId === t.id} className={ghostBtn}>
                    {deletingId === t.id ? "Removing..." : "Remove"}
                  </button>
                </div>
              ))}
              {traveler.lodging.map((l) => (
                <div key={l.id} className="flex items-start gap-3 text-[12px]">
                  <span className="text-[10px] uppercase tracking-widest text-muted w-20 shrink-0 pt-0.5 font-[family-name:var(--font-heading)]">Hotel</span>
                  <div className="flex-1 min-w-0">
                    <div className="text-white">{l.propertyName}</div>
                    <div className="text-[11px] text-muted">
                      {[l.address, l.checkIn ? `${fmtDate(l.checkIn)} - ${fmtDate(l.checkOut)}` : null, l.confirmationNumber ? `Conf ${l.confirmationNumber}` : null].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  <LodgingCost lodging={l} />
                  <button onClick={() => startEditLodging(l)} className={ghostBtn}>Edit</button>
                  <button onClick={() => removeRecord(l.id, "lodging")} disabled={deletingId === l.id} className={ghostBtn}>
                    {deletingId === l.id ? "Removing..." : "Remove"}
                  </button>
                </div>
              ))}
              {traveler.departures.map((d) => (
                <div key={d.id} className="flex items-start gap-3 text-[12px]">
                  <span className="text-[10px] uppercase tracking-widest text-muted w-20 shrink-0 pt-0.5 font-[family-name:var(--font-heading)]">Departure</span>
                  <div className="flex-1 min-w-0">
                    <div className="text-steel">{fmtTime(d.departAt)} · {d.fromLocation} → {d.toLocation}</div>
                  </div>
                  <button onClick={() => removeRecord(d.id, "transport")} disabled={deletingId === d.id} className={ghostBtn}>
                    {deletingId === d.id ? "Removing..." : "Remove"}
                  </button>
                </div>
              ))}

              {removeError && <p className="text-[11px] text-red-300">Could not remove. Retry.</p>}

              {adding ? (
                <RecordForm
                  projectId={projectId}
                  people={people}
                  fixed={{ kind: traveler.kind, refId: traveler.refId, name: traveler.name }}
                  defaultRecordType={adding}
                  onDone={() => { setAdding(null); onChanged(); }}
                  onCancel={() => setAdding(null)}
                />
              ) : (
                <div className="flex gap-2 pt-1">
                  <button onClick={() => setAdding("transport")} className={subtleBtn}>+ Flight / Transport</button>
                  <button onClick={() => setAdding("lodging")} className={subtleBtn}>+ Hotel</button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Departure form (By day)
// ---------------------------------------------------------------------------

function DepartureForm({
  projectId,
  people,
  scheduleDays,
  onDone,
  onCancel,
}: {
  projectId: string;
  people: ProjectPerson[];
  scheduleDays: ScheduleDayOption[];
  onDone: () => void;
  onCancel: () => void;
}) {
  const [travelerType, setTravelerType] = useState<TravelerType>("crew");
  const [refId, setRefId] = useState("");
  const [otherName, setOtherName] = useState("");
  const [scheduleDayId, setScheduleDayId] = useState(scheduleDays[0]?.id ?? "");
  const [f, setF] = useState<Record<string, string>>({ mode: "shuttle" });
  const [status, setStatus] = useState<"idle" | "saving" | "error">("idle");

  const pickable = people.filter((p) => p.kind === travelerType);
  const set = (k: string, v: string) => {
    setF((prev) => ({ ...prev, [k]: v }));
    if (status === "error") setStatus("idle");
  };

  const travelerChosen = travelerType === "other" ? otherName.trim().length > 0 : refId.length > 0;
  const canSubmit = status !== "saving" && !!scheduleDayId && travelerChosen;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setStatus("saving");
    const body: Record<string, string> = { recordType: "transport", travelerType, scheduleDayId, ...f };
    if (travelerType === "other") body.travelerName = otherName;
    else if (travelerType === "crew") body.crewMemberId = refId;
    else if (travelerType === "cast") body.castMemberId = refId;
    else if (travelerType === "client") body.contactId = refId;
    try {
      const res = await fetch(`/api/production/projects/${projectId}/travel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      if (!res.ok) { setStatus("error"); return; }
      onDone();
    } catch { setStatus("error"); }
  }

  return (
    <form onSubmit={submit} className="space-y-3 p-3 border border-card-border bg-black/40 rounded-sm">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className={labelCls}>Shoot day</label>
          <select className={inputCls} value={scheduleDayId} onChange={(e) => setScheduleDayId(e.target.value)}>
            {scheduleDays.length === 0 && <option value="">No shoot days yet</option>}
            {scheduleDays.map((d) => (
              <option key={d.id} value={d.id}>{fmtDayLabel(d.date, d.label)}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls}>Depart time</label>
          <input type="time" className={inputCls} value={f.departTime ?? ""} onChange={(e) => set("departTime", e.target.value)} />
        </div>
        <div>
          <label className={labelCls}>Traveler type</label>
          <select className={inputCls} value={travelerType} onChange={(e) => { setTravelerType(e.target.value as TravelerType); setRefId(""); }}>
            {(Object.keys(TRAVELER_TYPE_LABELS) as TravelerType[]).map((t) => (
              <option key={t} value={t}>{TRAVELER_TYPE_LABELS[t]}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls}>Traveler</label>
          {travelerType === "other" ? (
            <input className={inputCls} placeholder="Name" value={otherName} onChange={(e) => setOtherName(e.target.value)} />
          ) : (
            <select className={inputCls} value={refId} onChange={(e) => setRefId(e.target.value)}>
              <option value="">Select...</option>
              {pickable.map((p) => <option key={p.refId} value={p.refId}>{p.name}</option>)}
            </select>
          )}
        </div>
        <div>
          <label className={labelCls}>From (hotel)</label>
          <input className={inputCls} value={f.fromLocation ?? ""} onChange={(e) => set("fromLocation", e.target.value)} />
        </div>
        <div>
          <label className={labelCls}>To (basecamp / set)</label>
          <input className={inputCls} value={f.toLocation ?? ""} onChange={(e) => set("toLocation", e.target.value)} />
        </div>
      </div>
      <div className="flex items-center gap-3 flex-wrap">
        <button type="submit" className={primaryBtn} disabled={!canSubmit}>
          {status === "saving" ? "Saving..." : "Save departure"}
        </button>
        <button type="button" onClick={onCancel} className={ghostBtn}>Cancel</button>
        {status === "error" && <span className="text-[11px] text-red-300">Could not save. Retry.</span>}
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Main tab
// ---------------------------------------------------------------------------

export default function TravelTab({ projectId }: { projectId: string }) {
  const [data, setData] = useState<TravelResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [view, setView] = useState<"person" | "day">("person");
  const [addingTraveler, setAddingTraveler] = useState(false);
  const [newRecordType, setNewRecordType] = useState<"transport" | "lodging">("transport");
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [addingDeparture, setAddingDeparture] = useState(false);
  const [removingDepId, setRemovingDepId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/production/projects/${projectId}/travel`, { credentials: "include" });
      if (res.ok) {
        setData(await res.json());
        setError(false);
      } else {
        setError(true);
      }
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => { load(); }, [load]);

  // The producer clicked Remove on a hotel departure. A failure here left the
  // row on screen with nothing said, which reads as a mis-click. A non-ok
  // response was silent too: only `res.ok` triggered the reload, and the else
  // branch did not exist.
  const removeDeparture = useCallback(async (id: string) => {
    setRemovingDepId(id);
    try {
      const res = await fetch(`/api/production/projects/${projectId}/travel/${id}?type=transport`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) {
        toast.error(
          await readApiError(res, "Could not remove this departure. Try again."),
        );
        return;
      }
      await load();
    } catch {
      toast.error("Could not remove this departure. Try again.");
    } finally {
      setRemovingDepId(null);
    }
  }, [projectId, load]);

  const counts = data?.counts;

  // Every add on this tab starts from the one sheet. A flight or hotel opens
  // the traveler form (By person); a departure opens the departure form (By day).
  const startRecord = (rt: "transport" | "lodging") => {
    setAddSheetOpen(false);
    setView("person");
    setNewRecordType(rt);
    setAddingTraveler(true);
  };
  const startDeparture = () => {
    setAddSheetOpen(false);
    setView("day");
    setAddingDeparture(true);
  };

  return (
    <div className="space-y-4">
      {/* Compact summary strip */}
      {counts && (counts.travelers > 0 || counts.gaps > 0) && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-[11px] text-muted font-[family-name:var(--font-heading)] uppercase tracking-widest">
          <span><span className="text-white text-sm">{counts.travelers}</span> {counts.travelers === 1 ? "Traveler" : "Travelers"}</span>
          <span><span className="text-white text-sm">{counts.flights}</span> {counts.flights === 1 ? "Flight" : "Flights"}</span>
          <span><span className="text-white text-sm">{counts.lodgingNights}</span> {counts.lodgingNights === 1 ? "Hotel night" : "Hotel nights"}</span>
          {counts.gaps > 0 && <span><span className="text-sm" style={{ color: "#8a6228" }}>{counts.gaps}</span> {counts.gaps === 1 ? "Gap" : "Gaps"}</span>}
        </div>
      )}

      {/* View toggle, and the tab's one Add door */}
      <div className="flex flex-wrap items-center gap-3">
      <div className="inline-flex border border-card-border rounded-sm overflow-hidden">
        {(["person", "day"] as const).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => setView(v)}
            className={`px-4 py-1.5 text-[11px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors ${
              view === v ? "bg-[#2f6b7a]/10 text-white" : "text-muted hover:text-steel"
            }`}
          >
            {v === "person" ? "By person" : "By day"}
          </button>
        ))}
      </div>
        <button type="button" hidden data-project-add-door onClick={() => setAddSheetOpen(true)} />
      </div>

      <DialogShell
        open={addSheetOpen}
        onClose={() => setAddSheetOpen(false)}
        title="Add travel"
        description="Pick what you are booking."
      >
        <ul className="divide-y divide-card-border">
          <SourceRow
            name="Flight or transport"
            detail="A flight, train or car for one traveler."
            action={
              <button type="button" onClick={() => startRecord("transport")} className={sheetPrimaryClasses}>
                Add flight
              </button>
            }
          />
          <SourceRow
            name="Hotel"
            detail="A stay with check-in, check-out and nightly rate."
            action={
              <button type="button" onClick={() => startRecord("lodging")} className={sheetActionClasses}>
                Add hotel
              </button>
            }
          />
          <SourceRow
            name="Hotel departure"
            detail="When a traveler leaves the hotel on a shoot day. It feeds that day's call sheet."
            action={
              <button type="button" onClick={startDeparture} className={sheetActionClasses}>
                Add departure
              </button>
            }
          />
        </ul>
      </DialogShell>

      {view === "person" ? (
        <div className="dashboard-card">
          <div className="dashboard-card-header">
            <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
              Travelers {counts && counts.travelers > 0 && <span className="text-muted">({counts.travelers}{counts.gaps > 0 ? ` · ${counts.gaps} ${counts.gaps === 1 ? "gap" : "gaps"}` : ""})</span>}
            </h2>
          </div>
          <div className="dashboard-card-body space-y-2">
            {addingTraveler && data && (
              <RecordForm
                key={newRecordType}
                projectId={projectId}
                people={data.people}
                defaultRecordType={newRecordType}
                onDone={() => { setAddingTraveler(false); load(); }}
                onCancel={() => setAddingTraveler(false)}
              />
            )}
            {loading ? (
              <p className="text-muted text-sm">Loading travel...</p>
            ) : error ? (
              <p className="text-muted text-sm">
                Couldn&apos;t load travel.{" "}
                <button type="button" onClick={() => load()} className="text-steel hover:text-white transition-colors">Retry</button>
              </p>
            ) : !data || data.travelers.length === 0 ? (
              <p className="text-muted text-sm">
                No travel booked yet.{" "}
                <button type="button" onClick={() => setAddSheetOpen(true)} className="text-steel hover:text-white transition-colors">Add a traveler</button>
                {" "}to track flights, hotels, and hotel departures.
              </p>
            ) : (
              data.travelers.map((t) => (
                <TravelerCard key={t.key} projectId={projectId} traveler={t} people={data.people} onChanged={load} />
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="dashboard-card">
          <div className="dashboard-card-header">
            <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">Hotel Departures</h2>
          </div>
          <div className="dashboard-card-body space-y-4">
            {addingDeparture && data && (
              <DepartureForm
                projectId={projectId}
                people={data.people}
                scheduleDays={data.scheduleDays}
                onDone={() => { setAddingDeparture(false); load(); }}
                onCancel={() => setAddingDeparture(false)}
              />
            )}
            {loading ? (
              <p className="text-muted text-sm">Loading departures...</p>
            ) : error ? (
              <p className="text-muted text-sm">
                Couldn&apos;t load departures.{" "}
                <button type="button" onClick={() => load()} className="text-steel hover:text-white transition-colors">Retry</button>
              </p>
            ) : !data || data.departureDays.length === 0 ? (
              <p className="text-muted text-sm">
                No hotel departures scheduled.{" "}
                <button type="button" onClick={startDeparture} className="text-steel hover:text-white transition-colors">Add one</button>
                {data && data.scheduleDays.length === 0 ? " (add shoot days in Schedule first)." : " to feed the call sheet."}
              </p>
            ) : (
              data.departureDays.map((day) => (
                <div key={day.scheduleDayId}>
                  <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-2">
                    {fmtDayLabel(day.date, day.label)}
                  </p>
                  <div className="space-y-1">
                    {day.departures.map((d) => (
                      <div key={d.id} className="flex items-center gap-4 p-2.5 border border-card-border/50 rounded-sm text-[12px]">
                        <span className="font-[family-name:var(--font-heading)] font-bold text-base w-16 shrink-0" style={{ color: CYAN }}>{fmtTime(d.departAt) || "TBD"}</span>
                        <span className="text-white">{d.travelerName}</span>
                        <span className="text-muted">{d.fromLocation} → {d.toLocation}</span>
                        <button
                          type="button"
                          onClick={() => removeDeparture(d.id)}
                          disabled={removingDepId === d.id}
                          className={`ml-auto ${ghostBtn}`}
                        >
                          {removingDepId === d.id ? "Removing..." : "Remove"}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
            {data && data.departureDays.length > 0 && (
              <p className="text-[11px]" style={{ color: CYAN }}>
                ↳ These fill the Hotel and Hotel Departures blocks on each day&apos;s call sheet.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
