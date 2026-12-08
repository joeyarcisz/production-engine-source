"use client";

/**
 * The rate card the AI estimator actually reads.
 *
 * DESIGN THESIS. A rate card is not a price list a human reads; it is text a
 * model is handed. So the page shows the sentence each row becomes, and the
 * whole block the estimator receives, rather than a grid of numbers whose
 * effect a producer has to guess at.
 *
 * Three things it will not do:
 *   - suggest an amount. A wrong day rate that reaches a client is worse than
 *     a visibly blank one, so every field starts empty and stays empty.
 *   - let a policy pass as a price. The kind toggle changes the form, the
 *     server pins a policy to zero, and a policy row never appears in the
 *     priced count.
 *   - claim the card overrides anything when it holds no priced rate. The
 *     status strip reads the same numbers the estimator's own banner reads.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AdminPaperPage, AdminPaperHeader } from "@/components/admin/AdminPaper";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { CATEGORY_ORDER, CATEGORY_LABELS } from "@/lib/catalog-constants";
import { MONEY_INPUT_PROPS, parseMoney } from "@/lib/money-input";
import { formatDollars } from "@/lib/money";

type EntryKind = "rate" | "policy" | "ignored";

type Entry = {
  id: string;
  category: string;
  role: string;
  unit: string;
  rate: number;
  notes: string | null;
  kind: EntryKind;
  promptLine: string;
};

type State = {
  card: { id: string; name: string; market: string } | null;
  entries: Entry[];
  promptPreview: string;
  counts: { rates: number; policies: number; ignored: number };
  workspacePricedRates: number;
};

const POLICY_CATEGORY = "POLICY";
const UNIT_SUGGESTIONS = ["day", "half day", "hour", "week", "flat", "each", "mile"];

type Draft = {
  isPolicy: boolean;
  category: string;
  role: string;
  unit: string;
  rate: string;
  notes: string;
};

function emptyDraft(isPolicy = false): Draft {
  return {
    isPolicy,
    category: isPolicy ? POLICY_CATEGORY : "CREW",
    role: "",
    unit: isPolicy ? "policy" : "day",
    // No amount, ever, on a fresh row.
    rate: "",
    notes: "",
  };
}

function draftFromEntry(entry: Entry): Draft {
  const isPolicy = entry.category === POLICY_CATEGORY;
  return {
    isPolicy,
    category: entry.category,
    role: entry.role,
    unit: entry.unit,
    rate: isPolicy || entry.rate === 0 ? "" : String(entry.rate),
    notes: entry.notes ?? "",
  };
}

function draftToBody(draft: Draft) {
  if (draft.isPolicy) {
    return {
      category: POLICY_CATEGORY,
      role: draft.role,
      unit: "policy",
      rate: null,
      notes: draft.notes,
    };
  }
  return {
    category: draft.category,
    role: draft.role,
    unit: draft.unit,
    // Quantize to cents FIRST, then let the server multiply by 100 once. The
    // client and the server round in the same order, so the preview a producer
    // reads and the amount that is stored cannot disagree.
    rate: parseMoney(draft.rate),
    notes: draft.notes,
  };
}

/**
 * Same parse the save body uses (draftToBody -> parseMoney), so the button
 * and the inline message never disagree with what would actually be sent.
 * A rate row needs a real, positive amount; a policy row carries no amount.
 */
export function isValidRateAmount(rate: string): boolean {
  const parsed = parseMoney(rate);
  return parsed !== null && Number.isFinite(parsed) && parsed > 0;
}

function categoryLabel(category: string): string {
  if (category === POLICY_CATEGORY) return "Rule";
  return (CATEGORY_LABELS as Record<string, string>)[category] ?? category;
}

const LABEL = "block text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]";
const FIELD =
  "mt-1 w-full min-h-11 rounded border border-card-border bg-card px-3 py-2 text-sm text-white placeholder:text-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60";
const HEADING = "font-[family-name:var(--font-heading)] uppercase tracking-widest";

export default function RateCardManager() {
  const [state, setState] = useState<State | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<{ name: string; market: string } | null>(null);

  const load = useCallback(() => {
    fetch("/api/rate-cards")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("load failed"))))
      .then((data: State) => {
        setState(data);
        setLoadFailed(false);
      })
      .catch(() => setLoadFailed(true))
      .finally(() => setRetrying(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function send(url: string, method: string, body: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(
          (data as { error?: string } | null)?.error ??
            "That did not save. Try again.",
        );
        return false;
      }
      setState(data as State);
      return true;
    } catch {
      setError("That did not save. Check your connection and try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function addEntry() {
    if (!draft) return;
    if (await send("/api/rate-cards", "POST", draftToBody(draft))) {
      setDraft(null);
    }
  }

  async function saveEdit(id: string) {
    if (!editDraft) return;
    if (await send(`/api/rate-cards/${id}`, "PUT", draftToBody(editDraft))) {
      setEditing(null);
      setEditDraft(null);
    }
  }

  async function removeEntry(entry: Entry) {
    const label = entry.category === POLICY_CATEGORY ? "rule" : "rate";
    if (
      !window.confirm(
        `Remove the ${label} "${entry.role}"? The estimator stops reading it on the next estimate.`,
      )
    ) {
      return;
    }
    await send(`/api/rate-cards/${entry.id}`, "DELETE", {});
  }

  async function saveMeta() {
    if (!meta) return;
    if (await send("/api/rate-cards", "PATCH", meta)) setMeta(null);
  }

  const groups = useMemo(() => {
    const entries = state?.entries ?? [];
    return {
      rate: entries.filter((e) => e.kind === "rate"),
      policy: entries.filter((e) => e.kind === "policy"),
      ignored: entries.filter((e) => e.kind === "ignored"),
    };
  }, [state]);

  if (loadFailed) {
    return (
      <AdminPaperPage width="wide">
        <AdminPaperHeader title="Estimator Rates" />
        <LoadFailureNotice
          what="the rate card"
          onRetry={() => {
            setRetrying(true);
            load();
          }}
          retrying={retrying}
        />
      </AdminPaperPage>
    );
  }

  if (!state) {
    return (
      <AdminPaperPage width="wide">
        <AdminPaperHeader title="Estimator Rates" />
        <p className="text-sm text-muted">Loading the rate card...</p>
      </AdminPaperPage>
    );
  }

  const { counts } = state;
  /* An empty card gets one line and one button. The explanation of rates,
     rules, baselines and the prompt only earns its place once there is a row
     for it to explain. */
  const empty = state.entries.length === 0;

  return (
    <AdminPaperPage width="wide">
      <AdminPaperHeader
        title="Estimator Rates"
        meta={empty ? undefined : `${counts.rates} priced, ${counts.policies} ${counts.policies === 1 ? "rule" : "rules"}`}
        summary={
          empty ? undefined : <>
            The rates and rules the AI estimator reads before it writes an
            estimate. This is a different list from the{" "}
            <Link href="/app/estimates/catalog" className="underline underline-offset-4 text-steel">
              Rate Catalog
            </Link>
            , which holds the line items you place on an estimate yourself.
            Nothing here is copied there, and nothing there is read by the
            estimator.
          </>
        }
        action={
          !draft && !empty ? (
            <button
              type="button"
              onClick={() => setDraft(emptyDraft())}
              className="bg-steel text-[#0A0A0A] min-h-11 rounded px-3 py-1.5 text-[10px] uppercase tracking-widest transition-colors hover:bg-white"
            >
              + Add rate
            </button>
          ) : null
        }
      />

      {empty ? null : <RateSourceStrip state={state} />}

      {error ? (
        <p
          role="alert"
          className="rounded border border-rose-700/40 bg-rose-500/5 px-4 py-3 text-sm text-rose-700"
        >
          {error}
        </p>
      ) : null}

      {draft ? (
        <EntryForm
          draft={draft}
          heading="Add to the rate card"
          busy={busy}
          onChange={setDraft}
          onSave={addEntry}
          onCancel={() => {
            setDraft(null);
            setError(null);
          }}
        />
      ) : null}

      {state.card ? (
        <CardIdentity
          card={state.card}
          meta={meta}
          busy={busy}
          onEdit={() => setMeta({ name: state.card!.name, market: state.card!.market })}
          onChange={setMeta}
          onSave={saveMeta}
          onCancel={() => setMeta(null)}
        />
      ) : null}

      {empty && !draft ? (
        <FirstRun onAdd={(isPolicy) => setDraft(emptyDraft(isPolicy))} />
      ) : null}

      {groups.rate.length > 0 ? (
        <EntryGroup
          title="Rates"
          note="Each of these replaces the market baseline for that role. A role you have not listed is still priced from the baseline tables."
          entries={groups.rate}
          editing={editing}
          editDraft={editDraft}
          busy={busy}
          onStartEdit={(entry) => {
            setEditing(entry.id);
            setEditDraft(draftFromEntry(entry));
          }}
          onChangeEdit={setEditDraft}
          onSaveEdit={saveEdit}
          onCancelEdit={() => {
            setEditing(null);
            setEditDraft(null);
            setError(null);
          }}
          onRemove={removeEntry}
        />
      ) : null}

      {groups.policy.length > 0 ? (
        <EntryGroup
          title="Rules"
          note="Binding instructions, not prices. They carry no amount and never count as a rate you have set."
          entries={groups.policy}
          editing={editing}
          editDraft={editDraft}
          busy={busy}
          onStartEdit={(entry) => {
            setEditing(entry.id);
            setEditDraft(draftFromEntry(entry));
          }}
          onChangeEdit={setEditDraft}
          onSaveEdit={saveEdit}
          onCancelEdit={() => {
            setEditing(null);
            setEditDraft(null);
            setError(null);
          }}
          onRemove={removeEntry}
        />
      ) : null}

      {groups.ignored.length > 0 ? (
        <EntryGroup
          title="Reaching the estimator as nothing"
          note="A rate saved at zero, or a rule with no wording. The estimator is handed no line for these. Give each one an amount or a rule, or remove it."
          entries={groups.ignored}
          editing={editing}
          editDraft={editDraft}
          busy={busy}
          onStartEdit={(entry) => {
            setEditing(entry.id);
            setEditDraft(draftFromEntry(entry));
          }}
          onChangeEdit={setEditDraft}
          onSaveEdit={saveEdit}
          onCancelEdit={() => {
            setEditing(null);
            setEditDraft(null);
            setError(null);
          }}
          onRemove={removeEntry}
        />
      ) : null}

      {empty ? null : <PromptPreview preview={state.promptPreview} />}
    </AdminPaperPage>
  );
}

/**
 * The one sentence a producer came here to read: what the next estimate will
 * be priced on.
 *
 * The alarm is raised by counts.rates, this card's own priced rows, because
 * that is the set the estimator prompt is built from. It used to be raised by
 * workspacePricedRates, which counts the Rate Catalog too, so a workspace with
 * a priced catalog and an empty card got the calm treatment while every
 * estimate it produced came from market baselines.
 */
function RateSourceStrip({ state }: { state: State }) {
  const { counts, workspacePricedRates } = state;
  const nothingAnywhere = workspacePricedRates === 0;
  const cardHasNoRates = counts.rates === 0;

  const tone = cardHasNoRates
    ? "border-amber-700/40 bg-amber-500/5"
    : "border-card-border bg-card";

  return (
    <section className={`rounded border p-4 ${tone}`}>
      <h2 className={`${HEADING} text-[10px] ${cardHasNoRates ? "text-amber-700" : "text-steel"}`}>
        {cardHasNoRates
          ? "Estimates are priced on market baselines"
          : "Estimates are priced on your rates first"}
      </h2>
      <p className="mt-2 max-w-3xl text-sm leading-relaxed text-chrome">
        {nothingAnywhere ? (
          <>
            This workspace has not set a single rate, here or in the Rate
            Catalog. Every number the estimator produces comes from market
            baseline tables, and it says so on each estimate it writes.
          </>
        ) : cardHasNoRates ? (
          <>
            Nothing on this card overrides a baseline, because it holds no
            priced rate. Your {counts.policies === 1 ? "rule" : "rules"} below
            still bind every estimate. A priced Rate Catalog item does not
            change that: the estimator reads this card, not the catalog, so
            until a rate lands here every number it writes is a market
            baseline.
          </>
        ) : (
          <>
            {counts.rates === 1
              ? "1 rate on this card replaces the market baseline for that role."
              : `${counts.rates} rates on this card replace the market baseline for those roles.`}{" "}
            Everything the estimator prices outside them still comes from the
            baseline tables.
          </>
        )}
      </p>
      <Link
        href="/app/estimator"
        className="mt-3 inline-flex min-h-11 items-center text-xs uppercase tracking-widest text-steel transition-colors hover:text-white"
      >
        Open the estimator
      </Link>
    </section>
  );
}

/** Name and market. Both print into the prompt, so both are editable. */
function CardIdentity({
  card,
  meta,
  busy,
  onEdit,
  onChange,
  onSave,
  onCancel,
}: {
  card: { name: string; market: string };
  meta: { name: string; market: string } | null;
  busy: boolean;
  onEdit: () => void;
  onChange: (meta: { name: string; market: string }) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  if (meta) {
    return (
      <section className="rounded border border-card-border bg-card p-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={LABEL} htmlFor="card-name">
              Card name
            </label>
            <input
              id="card-name"
              className={FIELD}
              value={meta.name}
              onChange={(e) => onChange({ ...meta, name: e.target.value })}
            />
          </div>
          <div>
            <label className={LABEL} htmlFor="card-market">
              Market these rates are for
            </label>
            <input
              id="card-market"
              className={FIELD}
              value={meta.market}
              onChange={(e) => onChange({ ...meta, market: e.target.value })}
            />
            <p className="mt-1 text-xs text-muted">
              The estimator is told which city your numbers belong to, and
              flags regional uncertainty when it prices outside it.
            </p>
          </div>
        </div>
        <div className="mt-4 flex gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={onSave}
            className="bg-steel text-[#0A0A0A] min-h-11 rounded px-4 py-2 text-[10px] uppercase tracking-widest transition-colors hover:bg-white disabled:opacity-50"
          >
            {busy ? "Saving..." : "Save"}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-11 rounded px-3 text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-white"
          >
            Cancel
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2 border-t border-card-border pt-4">
      <p className="text-sm text-chrome">
        <span className={`${HEADING} text-[10px] text-muted`}>Card</span>{" "}
        {card.name}
        <span className="text-muted"> in </span>
        {card.market}
      </p>
      <button
        type="button"
        onClick={onEdit}
        className="min-h-11 rounded px-3 text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-white"
      >
        Rename or change market
      </button>
    </div>
  );
}

/**
 * First run: one line, one button. The form's own rate/rule switch covers
 * rules. "Use market rates for now" records the market-baseline choice itself
 * and then opens the estimator ready to type, so the producer is not handed a
 * second page that asks the same question. With no home market set, the
 * route answers 409 and the producer is sent to set one.
 */
function FirstRun({ onAdd }: { onAdd: (isPolicy: boolean) => void }) {
  const router = useRouter();
  const [choosing, setChoosing] = useState(false);
  const [choiceError, setChoiceError] = useState<string | null>(null);

  async function chooseMarketRates() {
    setChoosing(true);
    setChoiceError(null);
    try {
      const response = await fetch("/api/app/onboarding", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ action: "acknowledge_market_baseline" }),
      });
      if (response.status === 409) {
        router.push("/app/system/workspace");
        return;
      }
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as
          | { error?: string; recovery?: string }
          | null;
        throw new Error(
          [body?.error, body?.recovery].filter(Boolean).join(" ") ||
            "The market-rate choice could not be saved.",
        );
      }
      router.push("/app/estimator");
    } catch (err) {
      setChoiceError(err instanceof Error ? err.message : "The market-rate choice could not be saved.");
      setChoosing(false);
    }
  }

  return (
    <section className="rounded border border-card-border bg-card p-6">
      <h2 className={`${HEADING} text-sm text-steel`}>
        Add your day rates and the estimator uses them
      </h2>
      <div className="mt-5 flex flex-wrap items-center gap-5">
        <button
          type="button"
          onClick={() => onAdd(false)}
          className="bg-steel text-[#0A0A0A] min-h-11 rounded px-4 py-2 text-[10px] uppercase tracking-widest transition-colors hover:bg-white"
        >
          Add a rate
        </button>
        <button
          type="button"
          onClick={() => void chooseMarketRates()}
          disabled={choosing}
          className="min-h-11 text-xs uppercase tracking-widest text-muted underline decoration-dotted underline-offset-4 transition-colors hover:text-steel disabled:opacity-50"
        >
          Use market rates for now
        </button>
      </div>
      {choiceError ? (
        <p role="alert" className="mt-3 text-sm text-rose-700">
          {choiceError}
        </p>
      ) : null}
    </section>
  );
}

function EntryForm({
  draft,
  heading,
  busy,
  onChange,
  onSave,
  onCancel,
}: {
  draft: Draft;
  heading: string;
  busy: boolean;
  onChange: (draft: Draft) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const idPrefix = heading.replace(/\W+/g, "-").toLowerCase();
  const rateAmountValid = draft.isPolicy || isValidRateAmount(draft.rate);
  const showRateError = !draft.isPolicy && draft.rate.trim() !== "" && !rateAmountValid;

  return (
    <section className="rounded border border-card-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className={`${HEADING} text-[10px] text-steel`}>{heading}</h2>
        <div className="flex gap-2" role="group" aria-label="What kind of row is this">
          {[
            { key: false, label: "Rate" },
            { key: true, label: "Rule" },
          ].map((option) => (
            <button
              key={String(option.key)}
              type="button"
              aria-pressed={draft.isPolicy === option.key}
              onClick={() =>
                onChange({
                  ...draft,
                  isPolicy: option.key,
                  category: option.key ? POLICY_CATEGORY : "CREW",
                  unit: option.key ? "policy" : "day",
                  // Switching to a rule discards the amount rather than
                  // carrying it into a row that stores zero.
                  rate: option.key ? "" : draft.rate,
                })
              }
              className={`min-h-11 rounded border px-3 py-1.5 text-[10px] uppercase tracking-widest transition-colors ${
                draft.isPolicy === option.key
                  ? "border-steel bg-steel text-[#0A0A0A]"
                  : "border-card-border text-muted hover:text-white"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className={draft.isPolicy ? "lg:col-span-2" : ""}>
          <label className={LABEL} htmlFor={`${idPrefix}-role`}>
            {draft.isPolicy ? "What the rule is about" : "Role or item"}
          </label>
          <input
            id={`${idPrefix}-role`}
            className={FIELD}
            value={draft.role}
            placeholder={draft.isPolicy ? "Markup and margin" : "Director of Photography"}
            onChange={(e) => onChange({ ...draft, role: e.target.value })}
          />
        </div>

        {draft.isPolicy ? null : (
          <>
            <div>
              <label className={LABEL} htmlFor={`${idPrefix}-category`}>
                Category
              </label>
              <select
                id={`${idPrefix}-category`}
                className={FIELD}
                value={draft.category}
                onChange={(e) => onChange({ ...draft, category: e.target.value })}
              >
                {CATEGORY_ORDER.map((category) => (
                  <option key={category} value={category}>
                    {CATEGORY_LABELS[category]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={LABEL} htmlFor={`${idPrefix}-rate`}>
                Your rate
              </label>
              <input
                {...MONEY_INPUT_PROPS}
                id={`${idPrefix}-rate`}
                min="0.01"
                className={FIELD}
                value={draft.rate}
                placeholder=""
                aria-invalid={showRateError}
                onChange={(e) => onChange({ ...draft, rate: e.target.value })}
              />
              {showRateError ? (
                <p role="alert" className="mt-1 text-xs text-rose-700">
                  Enter an amount above zero.
                </p>
              ) : null}
            </div>
            <div>
              <label className={LABEL} htmlFor={`${idPrefix}-unit`}>
                Per
              </label>
              <input
                id={`${idPrefix}-unit`}
                className={FIELD}
                list={`${idPrefix}-units`}
                value={draft.unit}
                onChange={(e) => onChange({ ...draft, unit: e.target.value })}
              />
              <datalist id={`${idPrefix}-units`}>
                {UNIT_SUGGESTIONS.map((unit) => (
                  <option key={unit} value={unit} />
                ))}
              </datalist>
            </div>
          </>
        )}

        <div className={draft.isPolicy ? "sm:col-span-2 lg:col-span-2" : "sm:col-span-2 lg:col-span-4"}>
          <label className={LABEL} htmlFor={`${idPrefix}-notes`}>
            {draft.isPolicy ? "The rule, in your words" : "Note (optional)"}
          </label>
          <textarea
            id={`${idPrefix}-notes`}
            className={`${FIELD} min-h-[4.5rem]`}
            value={draft.notes}
            placeholder={
              draft.isPolicy
                ? "There is no default markup. Markup is a per job decision, never a formula."
                : "Range $1,200 to $2,500 per day."
            }
            onChange={(e) => onChange({ ...draft, notes: e.target.value })}
          />
          <p className="mt-1 text-xs text-muted">
            {draft.isPolicy
              ? "This wording is handed to the estimator as a binding rule. Write it the way you would tell a producer."
              : "A range here is read across the three paths: Minimum near the floor, Right in the middle, Premium near the ceiling."}
          </p>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          disabled={busy || !rateAmountValid}
          onClick={onSave}
          className="bg-steel text-[#0A0A0A] min-h-11 rounded px-4 py-2 text-[10px] uppercase tracking-widest transition-colors hover:bg-white disabled:opacity-50"
        >
          {busy ? "Saving..." : "Save"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="min-h-11 rounded px-3 text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-white"
        >
          Cancel
        </button>
      </div>
    </section>
  );
}

function EntryGroup({
  title,
  note,
  entries,
  editing,
  editDraft,
  busy,
  onStartEdit,
  onChangeEdit,
  onSaveEdit,
  onCancelEdit,
  onRemove,
}: {
  title: string;
  note: string;
  entries: Entry[];
  editing: string | null;
  editDraft: Draft | null;
  busy: boolean;
  onStartEdit: (entry: Entry) => void;
  onChangeEdit: (draft: Draft) => void;
  onSaveEdit: (id: string) => void;
  onCancelEdit: () => void;
  onRemove: (entry: Entry) => void;
}) {
  return (
    <section className="space-y-3">
      <div className="border-t border-card-border pt-4">
        <h2 className={`${HEADING} text-[10px] text-steel`}>
          {title} <span className="text-muted">({entries.length})</span>
        </h2>
        <p className="mt-1 max-w-3xl text-xs leading-relaxed text-muted">{note}</p>
      </div>

      <ul className="space-y-3">
        {entries.map((entry) =>
          editing === entry.id && editDraft ? (
            <li key={entry.id}>
              <EntryForm
                draft={editDraft}
                heading={`Editing ${entry.role}`}
                busy={busy}
                onChange={onChangeEdit}
                onSave={() => onSaveEdit(entry.id)}
                onCancel={onCancelEdit}
              />
            </li>
          ) : (
            <li key={entry.id} className="rounded border border-card-border bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <div className="min-w-0">
                  <p className="text-sm text-white">{entry.role}</p>
                  <p className={`${HEADING} mt-1 text-[10px] text-muted`}>
                    {categoryLabel(entry.category)}
                    {entry.kind === "rate" ? (
                      <>
                        {" · "}
                        {formatDollars(entry.rate)}
                        {" per "}
                        {entry.unit}
                      </>
                    ) : null}
                  </p>
                </div>
                <div className="flex shrink-0 gap-3">
                  <button
                    type="button"
                    onClick={() => onStartEdit(entry)}
                    className="min-h-11 rounded px-3 text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-white"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemove(entry)}
                    className="min-h-11 rounded px-3 text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-rose-700"
                  >
                    Remove
                  </button>
                </div>
              </div>

              <p className={`${HEADING} mt-3 text-[9px] text-muted`}>
                {entry.promptLine
                  ? "What the estimator reads"
                  : "The estimator reads nothing from this row"}
              </p>
              {entry.promptLine ? (
                <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-words rounded border border-card-border bg-black/[0.03] p-3 font-mono text-xs leading-relaxed text-chrome">
                  {entry.promptLine}
                </pre>
              ) : (
                <p className="mt-1 text-xs leading-relaxed text-chrome">
                  {entry.category === POLICY_CATEGORY
                    ? "A rule with no wording is dropped from the prompt. Write the rule, or remove the row."
                    : "A rate of zero is dropped from the prompt rather than quoted as free work. Enter an amount, or save it as a rule."}
                </p>
              )}
            </li>
          ),
        )}
      </ul>
    </section>
  );
}

/**
 * The whole block, verbatim. It is produced server-side by the same function
 * the estimator calls, so what a producer reads here is what the model is
 * handed, not a summary of it.
 */
function PromptPreview({ preview }: { preview: string }) {
  return (
    <section className="border-t border-card-border pt-4">
      <h2 className={`${HEADING} text-[10px] text-steel`}>
        What the estimator is handed
      </h2>
      <p className="mt-1 max-w-3xl text-xs leading-relaxed text-muted">
        The exact text added to the estimator prompt for this workspace,
        generated from the rows above. If a row is not in here, it has no
        effect on an estimate.
      </p>
      {preview ? (
        <pre className="mt-3 overflow-x-auto whitespace-pre-wrap break-words rounded border border-card-border bg-black/[0.03] p-4 font-mono text-xs leading-relaxed text-chrome">
          {preview}
        </pre>
      ) : (
        <p className="mt-3 rounded border border-card-border bg-card p-4 text-sm leading-relaxed text-chrome">
          Nothing. The estimator is handed no rate card block at all, and
          prices from the market baseline tables.
        </p>
      )}
    </section>
  );
}
