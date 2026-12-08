import type { ReleaseReadinessResult } from "@/lib/release-readiness";

interface Props {
  readiness: ReleaseReadinessResult;
}

const HEADLINE: Record<ReleaseReadinessResult["status"], string> = {
  ready: "Ready for release",
  warnings: "Worth reviewing",
  blocked: "Needs release approval",
};

const HEADLINE_CLASS: Record<ReleaseReadinessResult["status"], string> = {
  ready: "text-[#3b654d]",
  warnings: "text-[#8a6228]",
  blocked: "text-amber-200",
};

/**
 * ReleaseReadinessPanel is a pure renderer over the output of
 * computeReleaseReadiness. No fetching inside.
 */
export default function ReleaseReadinessPanel({ readiness }: Props) {
  return (
    <div className="border border-card-border rounded-md p-4 bg-card">
      <p
        className={`font-[family-name:var(--font-heading)] text-lg uppercase tracking-widest ${HEADLINE_CLASS[readiness.status]}`}
      >
        {HEADLINE[readiness.status]}
      </p>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <Column
          title="Done"
          items={readiness.readySignals}
          tone="good"
        />
        <Column title="Warnings" items={readiness.warnings} tone="warn" />
        <Column title="Before release" items={readiness.blockers} tone="block" />
      </div>
    </div>
  );
}

function Column({
  title,
  items,
  tone,
}: {
  title: string;
  items: string[];
  tone: "good" | "warn" | "block";
}) {
  const dotClass =
    tone === "good"
      ? "bg-[#3b654d]"
      : tone === "warn"
        ? "bg-[#8a6228]"
        : "bg-amber-300";
  const textClass =
    tone === "good"
      ? "text-[#3b654d]"
      : tone === "warn"
        ? "text-[#8a6228]"
        : "text-amber-200";

  return (
    <div>
      <p className={`text-[10px] uppercase tracking-widest ${textClass}`}>
        {title}
      </p>
      {items.length === 0 ? (
        <p className="mt-2 text-xs text-muted">None</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-1.5">
          {items.map((item) => (
            <li key={item} className="flex items-start gap-2 text-xs text-steel">
              <span
                className={`inline-block h-1.5 w-1.5 rounded-full mt-1.5 shrink-0 ${dotClass}`}
                aria-hidden
              />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
