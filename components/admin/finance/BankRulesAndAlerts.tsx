"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MONEY_INPUT_PROPS, parseMoneyToCents } from "@/lib/money-input";
import { AICP_CATEGORIES } from "@/lib/production-types";
import {
  bankButtonClasses,
  bankErrorMessage,
  bankFetch,
  bankHeadingClasses,
  bankQuietButtonClasses,
  formatUsdCents,
} from "@/components/admin/finance/bank-fetch";

export type RuleView = { id: string; merchantLabel: string; category: string | null; markPersonal: boolean };

const inputClasses =
  "mt-1 w-full border border-card-border bg-transparent px-3 py-2 text-sm text-steel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-steel/60";

function categoryName(code: string | null): string {
  if (!code) return "";
  const found = AICP_CATEGORIES.find((c) => c.code === code);
  return found ? `${found.code}. ${found.name}` : code;
}

/** Merchant rules and bank alert levels. Workspace admins only; the routes enforce it too. */
export default function BankRulesAndAlerts({
  rules,
  lowBalanceThresholdCents,
  largeDepositThresholdCents,
}: {
  rules: RuleView[];
  lowBalanceThresholdCents: number | null;
  largeDepositThresholdCents: number | null;
}) {
  const router = useRouter();
  const [merchant, setMerchant] = useState("");
  const [category, setCategory] = useState<string>(AICP_CATEGORIES[0]?.code ?? "");
  const [personal, setPersonal] = useState(false);
  const [low, setLow] = useState(lowBalanceThresholdCents === null ? "" : (lowBalanceThresholdCents / 100).toFixed(2));
  const [large, setLarge] = useState(largeDepositThresholdCents === null ? "" : (largeDepositThresholdCents / 100).toFixed(2));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function run(key: string, task: () => Promise<unknown>, done: string, fallback: string) {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await task();
      setNotice(done);
      router.refresh();
    } catch (e) {
      setError(bankErrorMessage(e, fallback));
    } finally {
      setBusy(null);
    }
  }

  function cents(value: string): number | null | "bad" {
    if (!value.trim()) return null;
    const parsed = parseMoneyToCents(value);
    return parsed === null || parsed < 0 ? "bad" : parsed;
  }

  const alertState = (label: string, v: number | null) => `${label} ${v === null ? "off" : formatUsdCents(v)}`;
  const summary = [
    rules.length === 0 ? "No merchant rules" : `${rules.length} merchant rule${rules.length === 1 ? "" : "s"}`,
    alertState("low-cash alert", lowBalanceThresholdCents),
    alertState("large-deposit alert", largeDepositThresholdCents),
  ].join(", ");

  return (
    <details className="paper-disclosure border-t border-card-border pt-4">
      <summary className="cursor-pointer list-none">
        <span className={bankHeadingClasses}>Rules and alerts</span>
        <span className="mt-1 block text-xs text-muted">{summary}.</span>
      </summary>
      <section className="mt-5 grid gap-6 lg:grid-cols-2">
      <div className="space-y-3">
        <div>
          <h2 className={bankHeadingClasses}>Merchant rules</h2>
          <p className="mt-1 text-xs text-muted">
            Always code a merchant to a budget category, or always treat it as personal. Rules only suggest; each charge
            is still coded by someone.
          </p>
        </div>
        {rules.length > 0 ? (
          <ul className="divide-y divide-card-border border-y border-card-border text-sm">
            {rules.map((rule) => (
              <li key={rule.id} className="flex items-center justify-between gap-3 py-2">
                <span className="text-steel">
                  {rule.merchantLabel}
                  <span className="text-muted"> to {rule.markPersonal ? "Personal" : categoryName(rule.category)}</span>
                </span>
                <button
                  type="button"
                  className={bankQuietButtonClasses}
                  disabled={busy !== null}
                  onClick={() =>
                    run(
                      `rule:${rule.id}`,
                      () => bankFetch(`/api/admin/integrations/plaid/rules/${rule.id}`, "DELETE"),
                      "Rule removed.",
                      "The rule could not be removed.",
                    )
                  }
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted">No merchant rules yet.</p>
        )}
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            void run(
              "rule",
              () =>
                bankFetch("/api/admin/integrations/plaid/rules", "POST", {
                  merchant,
                  category: personal ? null : category,
                  markPersonal: personal,
                }).then(() => setMerchant("")),
              "Rule saved.",
              "The rule could not be saved.",
            );
          }}
        >
          <label className="text-xs text-muted">
            Merchant
            <input value={merchant} onChange={(e) => setMerchant(e.target.value)} required maxLength={120} placeholder="Merchant name as the bank shows it" className={inputClasses} />
          </label>
          <label className="text-xs text-muted">
            Budget category
            <select value={category} onChange={(e) => setCategory(e.target.value)} disabled={personal} className={inputClasses}>
              {AICP_CATEGORIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code}. {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-xs text-muted">
            <input type="checkbox" checked={personal} onChange={(e) => setPersonal(e.target.checked)} />
            Always personal, never a project cost
          </label>
          <div>
            <button type="submit" className={bankButtonClasses} disabled={busy !== null}>
              {busy === "rule" ? "Saving" : "Add rule"}
            </button>
          </div>
        </form>
      </div>

      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          const lowCents = cents(low);
          const largeCents = cents(large);
          if (lowCents === "bad" || largeCents === "bad") {
            setError("Enter an amount in dollars, or leave it blank to turn that alert off.");
            return;
          }
          void run(
            "alerts",
            () =>
              bankFetch("/api/admin/integrations/plaid/settings", "PUT", {
                lowBalanceThresholdCents: lowCents,
                largeDepositThresholdCents: largeCents,
              }),
            "Alert levels saved.",
            "The alert levels could not be saved.",
          );
        }}
      >
        <div>
          <h2 className={bankHeadingClasses}>Bank alerts</h2>
          <p className="mt-1 text-xs text-muted">
            Sent to the Slack and webhook destinations that subscribe to bank events under Integrations. Leave a field
            blank to turn that alert off.
          </p>
        </div>
        <label className="block text-xs text-muted">
          Warn when cash drops below
          <input {...MONEY_INPUT_PROPS} value={low} onChange={(e) => setLow(e.target.value)} placeholder="Off" className={inputClasses} />
        </label>
        <label className="block text-xs text-muted">
          Tell me about deposits of at least
          <input {...MONEY_INPUT_PROPS} value={large} onChange={(e) => setLarge(e.target.value)} placeholder="Off" className={inputClasses} />
        </label>
        <button type="submit" className={bankButtonClasses} disabled={busy !== null}>
          {busy === "alerts" ? "Saving" : "Save alert levels"}
        </button>
      </form>

      {error ? (
        <p role="alert" className="text-xs text-red-400 lg:col-span-2">
          {error}
        </p>
      ) : null}
      {notice ? <p className="text-xs text-green-700 lg:col-span-2">{notice}</p> : null}
      </section>
    </details>
  );
}
