"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { UncodedSpendRow } from "@/lib/plaid-finance-db";
import {
  bankButtonClasses,
  bankErrorMessage,
  bankFetch,
  bankHeadingClasses,
  bankQuietButtonClasses,
  formatBankDate,
  formatUsdCents,
} from "@/components/admin/finance/bank-fetch";

const API = "/api/finance/bank/spend";
const selectClasses =
  "w-full border border-card-border bg-transparent px-2 py-1.5 text-sm text-steel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-steel/60 sm:w-56";

type Line = { id: string; category: string; description: string };
type ReceiptOption = UncodedSpendRow["receipts"][number];
type Project = { id: string; name: string };

type Group = {
  key: string;
  label: string;
  rows: UncodedSpendRow[];
  totalCents: number;
  /** A project every charge in the group points at, or null. */
  suggested: { id: string; name: string; reason: string; lineId: string | null } | null;
  /** Every charge in the group is covered by a mark-personal rule. */
  personalRule: boolean;
};

/** Charges to the same merchant sort together, so four Ubers are one decision. */
function groupByMerchant(rows: UncodedSpendRow[]): Group[] {
  const map = new Map<string, UncodedSpendRow[]>();
  for (const row of rows) {
    const label = row.rule?.merchantLabel ?? row.description;
    const key = label.trim().toLowerCase();
    map.set(key, [...(map.get(key) ?? []), row]);
  }
  return [...map.entries()]
    .map(([key, list]) => {
      const first = list[0].suggestedProject;
      const shared = first && list.every((r) => r.suggestedProject?.id === first.id) ? first : null;
      return {
        key,
        label: list[0].rule?.merchantLabel ?? list[0].description,
        rows: list,
        totalCents: list.reduce((sum, r) => sum + r.amountCents, 0),
        suggested: shared
          ? { ...shared, lineId: list.every((r) => r.suggestedBudgetLine?.id === list[0].suggestedBudgetLine?.id) ? list[0].suggestedBudgetLine?.id ?? null : null }
          : null,
        personalRule: list.every((r) => r.rule?.markPersonal),
      };
    })
    .sort((a, b) => b.totalCents - a.totalCents);
}

/** "Matches a receipt" when any charge in the group could be a receipt already on file. */
function receiptHint(rows: UncodedSpendRow[]): string | null {
  const n = rows.filter((r) => r.receipts.length > 0).length;
  if (n === 0) return null;
  return rows.length === 1 ? "Matches a receipt on file" : `${n} match${n === 1 ? "es" : ""} a receipt on file`;
}

function dateSpan(rows: UncodedSpendRow[]): string {
  const dates = rows.map((r) => r.date).sort();
  const first = formatBankDate(dates[0]);
  const last = formatBankDate(dates[dates.length - 1]);
  return first === last ? first : `${first} to ${last}`;
}

/**
 * The Uncoded bank spend inbox: money that left a connected account and has
 * not been coded to a project, marked personal or ignored. Charges are grouped
 * by merchant so each group is one decision; opening a group sorts its charges
 * one at a time. Coding creates an actual on the project (and budget line).
 */
export default function UncodedBankSpend({ rows, total, projects }: { rows: UncodedSpendRow[]; total: number; projects: Project[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function post(key: string, body: Record<string, unknown>, done: string) {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await bankFetch(API, "POST", body);
      setNotice(done);
      router.refresh();
    } catch (e) {
      setError(bankErrorMessage(e, "The bank spend could not be updated."));
    } finally {
      setBusy(null);
    }
  }

  const groups = groupByMerchant(rows);
  const totalCents = rows.reduce((sum, r) => sum + r.amountCents, 0);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h2 className={bankHeadingClasses}>Spending to sort</h2>
          <p className="mt-1 text-xs text-muted">
            {total === 0
              ? "All caught up. Every outgoing charge from the last six months is sorted."
              : "Put each charge on a project to count it in that project's actuals, or set it aside."}
          </p>
        </div>
        {total > 0 ? (
          <p className="text-xs text-muted">
            {total} charge{total === 1 ? "" : "s"}, <span className="tabular-nums text-steel">{formatUsdCents(totalCents)}</span>
          </p>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="text-xs text-green-700">
          {notice}
        </p>
      ) : null}

      {groups.length > 0 ? (
        <ul className="divide-y divide-card-border border-y border-card-border">
          {groups.map((group) => (
            <GroupRow key={group.key} group={group} projects={projects} busy={busy} post={post} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

type Post = (key: string, body: Record<string, unknown>, done: string) => Promise<void>;

function GroupRow({ group, projects, busy, post }: { group: Group; projects: Project[]; busy: string | null; post: Post }) {
  const [open, setOpen] = useState(false);
  const ids = group.rows.map((r) => r.transactionId);
  const count = group.rows.length;
  const noun = count === 1 ? "charge" : `${count} charges`;

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-baseline gap-3 paper-bare p-0 text-left hover:opacity-80"
        >
          <span aria-hidden className="w-3 shrink-0 text-xs text-muted">{open ? "−" : "+"}</span>
          <span className="min-w-0">
            <span className="block truncate text-sm text-steel">{group.label}</span>
            <span className="block text-xs text-muted">
              {count === 1 ? "1 charge" : `${count} charges`}, {dateSpan(group.rows)}
              {receiptHint(group.rows) ? <span className="text-chrome">. {receiptHint(group.rows)}</span> : null}
              {group.suggested && !receiptHint(group.rows) ? <span className="text-chrome">. {group.suggested.reason}</span> : null}
            </span>
          </span>
        </button>
        <span className="shrink-0 tabular-nums text-sm text-steel">{formatUsdCents(group.totalCents)}</span>
        <div className="w-full sm:w-auto">
          {group.personalRule ? (
            <button
              type="button"
              className={bankButtonClasses}
              disabled={busy !== null}
              onClick={() => post(`personal:${group.key}`, { action: "personal", transactionIds: ids }, `${group.label} marked personal.`)}
            >
              Mark personal
            </button>
          ) : (
            <Sorter
              busyKey={`group:${group.key}`}
              busy={busy}
              projects={projects}
              suggestion={group.suggested}
              receipts={count === 1 ? group.rows[0].receipts : []}
              label={`Sort ${noun} to ${group.label}`}
              onSave={(body, done) => post(`group:${group.key}`, { ...body, transactionIds: ids }, done)}
            />
          )}
        </div>
      </div>

      {open ? (
        <ul className="mt-3 space-y-2 pl-6">
          {group.rows.map((row) => (
            <li key={row.transactionId} className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              <span className="w-24 shrink-0 text-chrome">{formatBankDate(row.date)}</span>
              <span className="min-w-0 flex-1 text-muted">
                {row.description !== group.label ? `${row.description}, ` : ""}
                {row.accountName ?? "Connected account"}
                {row.pending ? ", pending" : ""}
              </span>
              <span className="shrink-0 tabular-nums text-steel">{formatUsdCents(row.amountCents)}</span>
              {count > 1 ? (
                <Sorter
                  busyKey={`row:${row.transactionId}`}
                  busy={busy}
                  projects={projects}
                  suggestion={row.suggestedProject ? { ...row.suggestedProject, lineId: row.suggestedBudgetLine?.id ?? null } : null}
                  receipts={row.receipts}
                  label={`Sort the ${formatBankDate(row.date)} charge`}
                  onSave={(body, done) => post(`row:${row.transactionId}`, { ...body, transactionIds: [row.transactionId] }, done)}
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/**
 * One choice for a charge or a group: a project (then an optional budget
 * line), Personal, or Ignore. A suggested project is preselected, so the
 * common case is a single Save.
 */
function Sorter({
  busyKey,
  busy,
  projects,
  suggestion,
  receipts = [],
  label,
  onSave,
}: {
  busyKey: string;
  busy: string | null;
  projects: Project[];
  suggestion: { id: string; name: string; lineId: string | null } | null;
  /** Receipts this one charge could be; choosing one links them. */
  receipts?: ReceiptOption[];
  label: string;
  onSave: (body: Record<string, unknown>, done: string) => Promise<void>;
}) {
  // A single matching receipt is the strongest suggestion there is.
  const [choice, setChoice] = useState(receipts.length === 1 ? `receipt:${receipts[0].id}` : suggestion?.id ?? "");
  const [lines, setLines] = useState<Line[] | null>(null);
  const [lineId, setLineId] = useState("");
  const [lineError, setLineError] = useState<string | null>(null);
  const isReceipt = choice.startsWith("receipt:");
  const isProject = choice !== "" && choice !== "personal" && choice !== "ignore" && !isReceipt;

  async function pick(value: string) {
    setChoice(value);
    setLineId("");
    setLines(null);
    setLineError(null);
    if (value === "" || value === "personal" || value === "ignore" || value.startsWith("receipt:")) return;
    try {
      const body = await bankFetch<{ lines: Line[] }>(`${API}?budgetLinesFor=${encodeURIComponent(value)}`, "GET");
      setLines(body.lines);
    } catch (e) {
      setLineError(bankErrorMessage(e, "That project's budget lines could not be loaded."));
    }
  }

  function save() {
    if (choice === "personal") return onSave({ action: "personal" }, "Marked personal.");
    if (choice === "ignore") return onSave({ action: "ignore" }, "Set aside.");
    if (isReceipt) {
      const receipt = receipts.find((r) => `receipt:${r.id}` === choice);
      return onSave(
        { action: "link-receipt", reimbursableExpenseId: choice.slice("receipt:".length) },
        `Linked to the ${receipt?.vendorName ?? "receipt"} receipt on ${receipt?.projectName ?? "its project"}. It counts once.`,
      );
    }
    const name = projects.find((p) => p.id === choice)?.name ?? suggestion?.name ?? "the project";
    return onSave({ action: "code", projectId: choice, budgetLineItemId: lineId || null }, `Added to ${name}.`);
  }

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={label}>
      <select aria-label="Where this goes" value={choice} onChange={(e) => void pick(e.target.value)} className={selectClasses}>
        <option value="">Choose a project…</option>
        {receipts.map((r) => (
          <option key={r.id} value={`receipt:${r.id}`}>
            Receipt: {r.vendorName ?? r.description}, {r.projectName}
          </option>
        ))}
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.id === suggestion?.id ? `${p.name} (suggested)` : p.name}
          </option>
        ))}
        <option disabled>──────────</option>
        <option value="personal">Personal, not a project cost</option>
        <option value="ignore">Ignore</option>
      </select>
      {isProject && lines && lines.length > 0 ? (
        <select aria-label="Budget line (optional)" value={lineId} onChange={(e) => setLineId(e.target.value)} className={selectClasses}>
          <option value="">Any budget line</option>
          {lines.map((l) => (
            <option key={l.id} value={l.id}>
              {l.category}: {l.description}
            </option>
          ))}
        </select>
      ) : null}
      {choice ? (
        <button type="button" className={isProject || isReceipt ? bankButtonClasses : bankQuietButtonClasses} disabled={busy !== null} onClick={() => void save()}>
          {busy === busyKey ? "Saving…" : "Save"}
        </button>
      ) : null}
      {lineError ? (
        <p role="alert" className="w-full text-xs text-red-400">
          {lineError}
        </p>
      ) : null}
    </div>
  );
}
