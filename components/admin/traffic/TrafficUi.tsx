import Link from "next/link";

import { TRAFFIC_SUBNAV, type TrafficSubnavKey } from "@/lib/app-subnav";

/**
 * Traffic's sub-nav, drawn from lib/app-subnav.ts so the guidance gate can see
 * its three siblings. See the note in CockpitSubnav.tsx.
 *
 * This component already existed and was imported by nothing: all four Traffic
 * pages hand-rolled their own copy of the same four links, so the menu was
 * written out five times in total and none of the copies marked which page the
 * reader was on. `current` fixes that, and the pages now render this.
 */
export function TrafficNav({ current }: { current: TrafficSubnavKey }) {
  return (
    <nav
      className="flex gap-3 text-xs uppercase tracking-widest"
      aria-label={TRAFFIC_SUBNAV.ariaLabel}
    >
      {TRAFFIC_SUBNAV.destinations.map((link) =>
        link.key === current ? (
          <span
            key={link.key}
            aria-current="page"
            className="text-steel border-b border-steel"
          >
            {link.label}
          </span>
        ) : (
          <Link
            key={link.key}
            href={link.href}
            className="text-muted hover:text-steel"
          >
            {link.label}
          </Link>
        ),
      )}
    </nav>
  );
}

export function StatusChip({ value }: { value: string }) {
  const normalized = value.toLowerCase();
  const tone =
    normalized.includes("failed") || normalized.includes("expired")
      ? "border-red-400/40 text-red-300"
      : normalized.includes("passed") ||
          normalized.includes("safe") ||
          normalized.includes("delivered") ||
          normalized.includes("cleared")
        ? "border-green-400/40 text-green-300"
        : normalized.includes("pending") || normalized.includes("review")
          ? "border-amber-400/40 text-amber-300"
          : "border-card-border text-steel";
  return (
    <span
      className={`inline-flex border px-2 py-0.5 text-[10px] uppercase tracking-widest ${tone}`}
    >
      {value.replaceAll("_", " ")}
    </span>
  );
}

export function TrafficTile({
  label,
  value,
  urgent = false,
}: {
  label: string;
  value: string | number;
  urgent?: boolean;
}) {
  return (
    <div className="rounded-md border border-card-border bg-card p-4">
      <h3 className="text-sm uppercase tracking-widest text-steel">{label}</h3>
      <p className={`mt-2 text-3xl ${urgent ? "text-red-300" : "text-steel"}`}>
        {value}
      </p>
    </div>
  );
}

export function daysRemaining(endsAt: Date, now = new Date()) {
  return Math.ceil((endsAt.getTime() - now.getTime()) / 86_400_000);
}
