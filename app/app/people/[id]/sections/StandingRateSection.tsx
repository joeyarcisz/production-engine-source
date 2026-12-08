"use client";

/**
 * Standing rate card section. ADVISORY treatment: dashed Chrome border,
 * "STANDING" label-tag, Chrome-leaning text. Never a source of financial
 * truth.
 *
 * Per-service stack: one panel per (Person, serviceLabel) active card.
 * A Person who works as Key Grip and AC carries two stacked cards here;
 * each has its own Edit affordance and supersedes chain. The "+ Add
 * service rate" button at the bottom opens a fresh form for a new
 * service.
 *
 * Spec: docs/architecture/people-domain-spec.md section 5;
 *       docs/architecture/people/rate-state-model.md section 3.
 */
import type { PersonRateCardUnit } from "@prisma/client";
import { useState } from "react";
import StandingRateForm, {
  EMPTY_RATE_FORM,
  type StandingRateFormInitial,
} from "../StandingRateForm";
import { formatCents } from "@/lib/people/format";

interface CrewRateHint {
  role: string;
  // PE seam (C2): integer cents (donor carried Float dollars and multiplied
  // by 100 at display; here the values ARE cents).
  dayRateCents: number | null;
  kitFeeCents: number | null;
  dayRateLowCents: number | null;
  dayRateHighCents: number | null;
}

interface TalentRateHint {
  name: string;
  commercialSessionFloorCents: number | null;
  theatricalDayFloorCents: number | null;
  rateNote: string | null;
}

export interface ActiveRateCardView {
  id: string;
  serviceLabel: string;
  dayRateCents: number | null;
  halfDayRateCents: number | null;
  kitFeeCents: number | null;
  otMultiplier: string | null;
  unit: string;
  notes: string | null;
  effectiveDate: string | null;
  createdByUserName: string | null;
  updatedAt: string;
}

const UNIT_LABEL: Record<PersonRateCardUnit, string> = {
  DAY: "per day",
  HALF_DAY: "per half-day",
  HOUR: "per hour",
  FLAT: "flat",
  PER_DELIVERABLE: "per deliverable",
};

interface Props {
  personId: string;
  cards: ActiveRateCardView[];
  serviceSuggestions: string[];
  crewHints: CrewRateHint[];
  talentHints: TalentRateHint[];
}

type FormMode = { kind: "create" } | { kind: "edit"; cardId: string } | null;

function cardToInitial(card: ActiveRateCardView): StandingRateFormInitial {
  return {
    serviceLabel: card.serviceLabel,
    dayRateDollars:
      card.dayRateCents != null ? (card.dayRateCents / 100).toString() : "",
    halfDayRateDollars:
      card.halfDayRateCents != null
        ? (card.halfDayRateCents / 100).toString()
        : "",
    kitFeeDollars:
      card.kitFeeCents != null ? (card.kitFeeCents / 100).toString() : "",
    otMultiplier: card.otMultiplier ?? "",
    unit: card.unit,
    notes: card.notes ?? "",
    effectiveDate: card.effectiveDate ? card.effectiveDate.slice(0, 10) : "",
  };
}

export default function StandingRateSection({
  personId,
  cards,
  serviceSuggestions,
  crewHints,
  talentHints,
}: Props) {
  const [formMode, setFormMode] = useState<FormMode>(null);

  const hasLegacyHints =
    cards.length === 0 &&
    (crewHints.some(
      (h) =>
        h.dayRateCents != null ||
        h.kitFeeCents != null ||
        h.dayRateLowCents != null ||
        h.dayRateHighCents != null,
    ) ||
      talentHints.some(
        (h) =>
          h.commercialSessionFloorCents != null ||
          h.theatricalDayFloorCents != null ||
          h.rateNote != null,
      ));

  const headerLabel = cards.length === 1 ? "Rate card" : "Rate cards";
  const addButtonLabel =
    cards.length === 0 ? "Set usual rate" : "+ Add service rate";

  return (
    <section className="rounded border border-dashed border-chrome bg-card/60 overflow-hidden">
      <header className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-dashed border-card-border">
        <div className="flex items-center gap-2">
          <span className="text-[9px] uppercase tracking-[0.22em] font-bold px-2 py-0.5 border border-dashed border-chrome text-chrome rounded-sm font-[family-name:var(--font-heading)]">
            Usual
          </span>
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            {headerLabel}
          </h2>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
            For reference only
          </span>
          {formMode?.kind !== "create" ? (
            <button
              type="button"
              onClick={() => setFormMode({ kind: "create" })}
              className="text-[10px] uppercase tracking-widest border border-chrome text-chrome hover:text-white hover:bg-chrome/10 px-3 py-1 rounded-sm font-[family-name:var(--font-heading)] transition-colors"
            >
              {addButtonLabel}
            </button>
          ) : null}
        </div>
      </header>

      {cards.length > 0 ? (
        <div className="divide-y divide-dashed divide-card-border">
          {cards.map((card) => (
            <ServiceCardRow
              key={card.id}
              personId={personId}
              card={card}
              editing={
                formMode?.kind === "edit" && formMode.cardId === card.id
              }
              onEdit={() => setFormMode({ kind: "edit", cardId: card.id })}
              onCancelEdit={() => setFormMode(null)}
            />
          ))}
        </div>
      ) : !hasLegacyHints ? (
        <div className="p-4 text-[11px] text-muted leading-relaxed">
          No usual rate set yet. Click{" "}
          <span className="text-chrome">{addButtonLabel}</span> to capture this
          person&apos;s guide rate for one or more services. Usual rates
          feed estimator suggestions and pattern recognition; they are never
          used as financial truth.
        </div>
      ) : (
        <LegacyHintsBody crewHints={crewHints} talentHints={talentHints} />
      )}

      {formMode?.kind === "create" ? (
        <StandingRateForm
          personId={personId}
          initial={EMPTY_RATE_FORM}
          serviceSuggestions={serviceSuggestions}
          onCancel={() => setFormMode(null)}
        />
      ) : null}
    </section>
  );
}

function ServiceCardRow({
  personId,
  card,
  editing,
  onEdit,
  onCancelEdit,
}: {
  personId: string;
  card: ActiveRateCardView;
  editing: boolean;
  onEdit: () => void;
  onCancelEdit: () => void;
}) {
  return (
    <div>
      <div className="flex items-center justify-between gap-2 px-4 py-2 bg-black/20">
        <span className="text-[12px] uppercase tracking-[0.18em] text-white font-[family-name:var(--font-heading)] font-semibold">
          {card.serviceLabel}
        </span>
        {!editing ? (
          <button
            type="button"
            onClick={onEdit}
            className="text-[10px] uppercase tracking-widest text-muted hover:text-chrome font-[family-name:var(--font-heading)] transition-colors"
          >
            Edit
          </button>
        ) : null}
      </div>
      <CardBody card={card} />
      {editing ? (
        <StandingRateForm
          personId={personId}
          initial={cardToInitial(card)}
          lockServiceLabel
          onCancel={onCancelEdit}
        />
      ) : null}
    </div>
  );
}

function CardBody({ card }: { card: ActiveRateCardView }) {
  return (
    <div className="divide-y divide-dashed divide-card-border">
      {card.dayRateCents != null ? (
        <RateRow
          service="Day rate"
          amountText={formatCents(card.dayRateCents)}
          unit={UNIT_LABEL[card.unit as PersonRateCardUnit] ?? "per day"}
        />
      ) : null}
      {card.halfDayRateCents != null ? (
        <RateRow
          service="Half-day rate"
          amountText={formatCents(card.halfDayRateCents)}
          unit="per half-day"
        />
      ) : null}
      {card.kitFeeCents != null ? (
        <RateRow
          service="Kit fee"
          amountText={formatCents(card.kitFeeCents)}
          unit="per day"
        />
      ) : null}
      {card.otMultiplier ? (
        <RateRow
          service="OT multiplier"
          amountText={`${card.otMultiplier}x`}
          unit="overtime"
        />
      ) : null}
      {card.notes ? (
        <div className="px-4 py-2.5 text-[12px] text-chrome leading-relaxed whitespace-pre-wrap">
          {card.notes}
        </div>
      ) : null}
      <div className="px-4 py-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] flex items-center justify-between gap-3">
        <span>
          {card.effectiveDate
            ? `Effective ${card.effectiveDate.slice(0, 10)}`
            : "No effective date"}
        </span>
        <span>
          {card.createdByUserName
            ? `Set by ${card.createdByUserName}`
            : "Set by unknown"}
          {" · "}
          updated {card.updatedAt.slice(0, 10)}
        </span>
      </div>
    </div>
  );
}

function LegacyHintsBody({
  crewHints,
  talentHints,
}: {
  crewHints: CrewRateHint[];
  talentHints: TalentRateHint[];
}) {
  return (
    <div>
      <div className="px-4 py-2 text-[10px] uppercase tracking-widest text-chrome font-[family-name:var(--font-heading)] border-b border-dashed border-card-border">
        Rate info on file (no rate card yet)
      </div>
      <div className="divide-y divide-dashed divide-card-border">
        {crewHints.map((h, i) => (
          <RateRow
            key={`crew-${i}`}
            service={`${h.role || "Crew"} day rate`}
            amountText={
              h.dayRateCents != null
                ? formatCents(h.dayRateCents)
                : h.dayRateLowCents != null && h.dayRateHighCents != null
                  ? `${formatCents(h.dayRateLowCents)} - ${formatCents(h.dayRateHighCents)}`
                  : "not set"
            }
            unit={h.dayRateCents != null ? "per day" : "band"}
          />
        ))}
        {crewHints
          .filter((h) => h.kitFeeCents != null)
          .map((h, i) => (
            <RateRow
              key={`kit-${i}`}
              service="Kit fee"
              amountText={formatCents(h.kitFeeCents ?? 0)}
              unit="per day"
            />
          ))}
        {talentHints
          .filter((h) => h.commercialSessionFloorCents != null)
          .map((h, i) => (
            <RateRow
              key={`talent-comm-${i}`}
              service="Commercial session floor"
              amountText={formatCents(h.commercialSessionFloorCents)}
              unit="floor"
            />
          ))}
        {talentHints
          .filter((h) => h.theatricalDayFloorCents != null)
          .map((h, i) => (
            <RateRow
              key={`talent-theat-${i}`}
              service="Theatrical day floor"
              amountText={formatCents(h.theatricalDayFloorCents)}
              unit="floor"
            />
          ))}
        {talentHints
          .filter((h) => h.rateNote)
          .map((h, i) => (
            <RateRow
              key={`talent-note-${i}`}
              service="Rate note"
              amountText={h.rateNote ?? ""}
              unit=""
            />
          ))}
      </div>
    </div>
  );
}

function RateRow({
  service,
  amountText,
  unit,
}: {
  service: string;
  amountText: string;
  unit: string;
}) {
  return (
    <div className="grid grid-cols-[1fr_auto_120px] items-center px-4 py-2.5 gap-4">
      <span className="text-[12px] uppercase tracking-[0.12em] font-[family-name:var(--font-heading)] font-semibold text-steel">
        {service}
      </span>
      <span className="text-[15px] text-white tabular-nums text-right whitespace-nowrap">
        {amountText}
      </span>
      <span className="text-[12px] text-muted">{unit}</span>
    </div>
  );
}
