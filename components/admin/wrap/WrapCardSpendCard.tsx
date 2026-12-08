import Link from "next/link";
import type { WrapCardSpend, WrapCardSpendItem } from "@/lib/wrap-card-spend";

/**
 * Wrap's card spend check (lib/wrap-card-spend.ts): charges with no receipt
 * or note, charges from the shoot days nobody sorted, and hot costs nobody
 * approved, each with the place it is fixed. Advisory, like the rest of wrap.
 */
export default function WrapCardSpendCard({ spend, items }: { spend: WrapCardSpend; items: WrapCardSpendItem[] }) {
  return (
    <section aria-labelledby="wrap-card-spend-heading" className="space-y-3 border border-card-border p-4">
      <h2
        id="wrap-card-spend-heading"
        className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel"
      >
        Card spend
      </h2>
      {items.length === 0 ? (
        <p className="text-sm text-chrome">
          {spend.bankConnected
            ? "Every card charge on this job has its receipt or a note saying why there is none, nothing from the shoot days is left unsorted, and every hot cost is approved."
            : "Every hot cost on this job is approved. Connect a bank under Money to check card charges here too."}
        </p>
      ) : (
        <ul className="divide-y divide-card-border border-y border-card-border">
          {items.map((item) => (
            <li key={item.key} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5">
              <span className="text-sm text-chrome">{item.text}</span>
              <Link href={item.href} className="text-[10px] uppercase tracking-widest text-muted underline hover:text-steel">
                {item.action}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {spend.noted > 0 ? (
        <p className="text-xs text-muted">
          {spend.noted} card charge{spend.noted === 1 ? " has" : "s have"} a note saying why there is no receipt. The notes are on
          the budget, under Bank activity.
        </p>
      ) : null}
    </section>
  );
}
