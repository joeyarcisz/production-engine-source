"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MONEY_INPUT_PROPS, parseMoney } from "@/lib/money-input";

interface BudgetLineItem {
  id: string;
  category: string;
  description: string;
}

interface Props {
  projectId: string;
  budgetLineItems?: BudgetLineItem[];
  onActed?: () => void;
}

type Status = "idle" | "sending" | "error";

export default function OverageRequestForm({ projectId, budgetLineItems = [], onActed }: Props) {
  const router = useRouter();
  const [amount, setAmount] = useState("");
  const [label, setLabel] = useState("");
  const [description, setDescription] = useState("");
  const [budgetLineItemId, setBudgetLineItemId] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    // Dollars-with-cents. The route does Math.round(amount * 100) into
    // amountCents, so a truncating parseInt here silently dropped the cents.
    const parsedAmount = parseMoney(amount);
    if (!label.trim() || !description.trim() || parsedAmount === null || parsedAmount <= 0) {
      setErrorMsg("Amount, label, and description are required. Amount must be greater than zero.");
      return;
    }

    setStatus("sending");

    const body: Record<string, unknown> = {
      projectId,
      amount: parsedAmount,
      label: label.trim(),
      description: description.trim(),
    };
    if (budgetLineItemId) {
      body.budgetLineItemId = budgetLineItemId;
    }

    const res = await fetch("/api/finance/overage-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const data: { error?: string } = await res.json().catch(() => ({}));
      setErrorMsg(data.error ?? "Failed to submit overage request.");
      setStatus("error");
      return;
    }

    setStatus("idle");
    setAmount("");
    setLabel("");
    setDescription("");
    setBudgetLineItemId("");
    if (onActed) onActed();
    else router.refresh();
  }

  const inputClass =
    "mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome";
  const labelClass = "block text-[10px] uppercase tracking-widest text-muted";

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div>
        <label htmlFor="overage-request-form-label" className={labelClass}>
          Label <span className="text-red-400">*</span>
        </label>
        <input id="overage-request-form-label"
          type="text"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          className={inputClass}
          placeholder="Short label for this overage"
        />
      </div>

      <div>
        <label htmlFor="overage-request-form-amount" className={labelClass}>
          Amount ($) <span className="text-red-400">*</span>
        </label>
        {/* min and step must change together: min={1} step={1} made the step
            base 1, so any amount carrying cents failed constraint validation
            and the submit button did nothing at all, with no message. */}
        <input id="overage-request-form-amount"
          {...MONEY_INPUT_PROPS}
          min={0.01}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className={inputClass}
          placeholder="0.00"
        />
      </div>

      <div>
        <label htmlFor="overage-request-form-description" className={labelClass}>
          Description <span className="text-red-400">*</span>
        </label>
        <textarea id="overage-request-form-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
          className={inputClass}
          placeholder="Describe the overage and its cause"
        />
      </div>

      {budgetLineItems.length > 0 && (
        <div>
          <label htmlFor="overage-request-form-budget-line-item-optional" className={labelClass}>Budget line item (optional)</label>
          <select id="overage-request-form-budget-line-item-optional"
            value={budgetLineItemId}
            onChange={(e) => setBudgetLineItemId(e.target.value)}
            className={inputClass}
          >
            <option value="">None</option>
            {budgetLineItems.map((li) => (
              <option key={li.id} value={li.id}>
                {li.category}: {li.description}
              </option>
            ))}
          </select>
        </div>
      )}

      {errorMsg && <p className="text-xs text-red-400">{errorMsg}</p>}

      <button
        type="submit"
        disabled={status === "sending"}
        className="self-start px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest disabled:opacity-50"
      >
        {status === "sending" ? "Submitting..." : "Submit overage request"}
      </button>
    </form>
  );
}
