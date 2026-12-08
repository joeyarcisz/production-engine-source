"use client";

/**
 * Authenticated estimator surface. Reuses the same AIEstimatePanel as the
 * public demo, but streams from /api/app/estimates/ai, so generation prices
 * on the tenant's own rate card and is PERSISTED server-side (the route's
 * onFinish saves a Brief + Estimate whose scenarios are the three paths).
 * This view renders the result and points the operator back to the
 * dashboard, where saved estimates appear.
 */
import { useEffect, useState } from "react";
import type { ComponentProps } from "react";
import Link from "next/link";
import AIEstimatePanel from "@/components/AIEstimatePanel";
import { takeFirstJobBrief } from "@/lib/first-job-brief";
import EstimateCalibrationNote from "@/components/EstimateCalibrationNote";
import type { OnboardingSnapshot } from "@/lib/onboarding-contract";

type EstimateData = NonNullable<
  Parameters<ComponentProps<typeof AIEstimatePanel>["onEstimateGenerated"]>[0]
>;
type PathKey = EstimateData["recommendedPath"];
type EstimatePath = EstimateData["paths"][PathKey];
type LineItem = EstimatePath["lineItems"][number] & {
  rateBasis?: string | null;
};

const PATH_ORDER: PathKey[] = ["minimum", "right", "premium"];

const PATH_LABELS: Record<PathKey, string> = {
  minimum: "Minimum",
  right: "Recommended",
  premium: "Premium",
};

const fmt = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const humanize = (s: string) =>
  s.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

function pathTotal(path: EstimatePath): number {
  return path.lineItems.reduce((sum, li) => sum + (li.lineTotal || 0), 0);
}

export function AppEstimatorClient({
  pricesOnYourRates = true,
}: {
  /**
   * Whether the prompt this estimator sends actually carries this workspace's
   * own rates. NOT "the workspace has set a rate somewhere": the estimator
   * reads one rate card, and a priced rate catalog reaches it as nothing.
   * Defaults to true so an existing caller that does not pass it keeps the old
   * copy, but the app page always passes the real value.
   */
  pricesOnYourRates?: boolean;
} = {}) {
  const [estimate, setEstimate] = useState<EstimateData | null>(null);
  // A job described on Getting Started, handed over through sessionStorage
  // (lib/first-job-brief.ts). Read after mount because storage does not exist
  // in the server render; the panel below is keyed on it so it opens with the
  // text in its box.
  const [handedBrief, setHandedBrief] = useState<string | null>(null);
  useEffect(() => {
    const brief = takeFirstJobBrief();
    if (brief) setHandedBrief(brief);
  }, []);
  const [selectedPath, setSelectedPath] = useState<PathKey>("right");
  const [rateChoice, setRateChoiceStatus] = useState<{
    status: "checking" | "required" | "ready" | "error";
    homeMarket: string | null;
    message?: string;
  }>(() => ({
    status: pricesOnYourRates ? "ready" : "checking",
    homeMarket: null,
  }));

  useEffect(() => {
    if (pricesOnYourRates) {
      setRateChoiceStatus({ status: "ready", homeMarket: null });
      return;
    }
    const controller = new AbortController();
    void fetch("/api/app/onboarding", {
      credentials: "same-origin",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as
          | { snapshot?: OnboardingSnapshot; error?: string }
          | null;
        if (!response.ok || !body?.snapshot) {
          throw new Error(body?.error ?? "Rate-source choice could not be loaded.");
        }
        setRateChoiceStatus({
          status: body.snapshot.estimatorRateSource.choiceRequired
            ? "required"
            : "ready",
          homeMarket: body.snapshot.estimatorRateSource.homeMarket,
        });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setRateChoiceStatus({
          status: "error",
          homeMarket: null,
          message:
            error instanceof Error
              ? error.message
              : "Rate-source choice could not be loaded.",
        });
      });
    return () => controller.abort();
  }, [pricesOnYourRates]);

  async function acknowledgeMarketBaseline() {
    setRateChoiceStatus((current) => ({ ...current, status: "checking" }));
    try {
      const response = await fetch("/api/app/onboarding", {
        method: "PATCH",
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "acknowledge_market_baseline" }),
      });
      const body = (await response.json().catch(() => null)) as
        | { snapshot?: OnboardingSnapshot; error?: string; recovery?: string }
        | null;
      if (!response.ok || !body?.snapshot) {
        const message =
          [body?.error, body?.recovery].filter(Boolean).join(" ") ||
          "The market-baseline choice could not be saved.";
        if (response.status === 409) {
          setRateChoiceStatus({ status: "error", homeMarket: null, message });
          return;
        }
        throw new Error(message);
      }
      setRateChoiceStatus({
        status: body.snapshot.estimatorRateSource.choiceRequired
          ? "required"
          : "ready",
        homeMarket: body.snapshot.estimatorRateSource.homeMarket,
      });
    } catch (error) {
      setRateChoiceStatus((current) => ({
        ...current,
        status: "error",
        message:
          error instanceof Error
            ? error.message
            : "The market-baseline choice could not be saved.",
      }));
    }
  }

  const handleEstimateGenerated = (data: EstimateData | null) => {
    setEstimate(data);
    setSelectedPath(data?.recommendedPath ?? "right");
  };

  return (
    <div className="min-h-screen text-white">
      <header className="border-b border-card-border">
        <div className="max-w-6xl mx-auto px-6 py-5 flex items-center justify-between gap-4">
          <Link
            href="/app"
            className="text-[10px] uppercase tracking-[0.25em] text-muted hover:text-white transition-colors font-[family-name:var(--font-heading)]"
          >
            ← Dashboard
          </Link>
          <div className="flex items-center gap-5">
            {/* The label used to read "Paste / upload a brief", offering a
                paste box on a page that already has one, and naming neither of
                the two things that actually differ over there: it takes a FILE,
                and it answers in a different shape. Both are now in the link. */}
            <Link
              href="/app/estimator/intake"
              className="text-[10px] uppercase tracking-[0.25em] text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
            >
              Have a file? Price a brief →
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-10">
        <div className="mb-8">
          <h1 className="text-3xl md:text-4xl font-bold uppercase tracking-[0.04em] font-[family-name:var(--font-heading)]">
            AI Estimator
          </h1>
          <p className="mt-2 text-sm text-muted max-w-xl">
            Describe the job, get three priced options.
          </p>
        </div>

        {/* The rate source as one line. It used to be a warning box, a second
            box repeating it, and a paragraph on the rate catalog; a producer
            needs only which rates this uses and, until chosen, the choice. */}
        {!pricesOnYourRates ? (
          rateChoice.status === "ready" ? (
            <p className="mb-6 text-xs text-muted">
              {`Priced on ${rateChoice.homeMarket ?? "market"} rates. Check the totals before they go to a client.`}{" "}
              <Link href="/app/estimates/rate-card" className="text-steel underline underline-offset-4">
                Add your own rates
              </Link>
            </p>
          ) : (
            <div className="mb-6 flex flex-wrap items-center gap-4">
              <p className="text-sm text-chrome">Pick the rates to price on.</p>
              {rateChoice.status === "checking" ? (
                <button
                  type="button"
                  disabled
                  className="inline-flex min-h-11 items-center bg-steel px-4 text-xs uppercase tracking-widest text-black opacity-50"
                >
                  Checking…
                </button>
              ) : rateChoice.homeMarket ? (
                <button
                  type="button"
                  onClick={() => void acknowledgeMarketBaseline()}
                  className="inline-flex min-h-11 items-center bg-steel px-4 text-xs uppercase tracking-widest text-black transition-opacity hover:opacity-90"
                >
                  Use {rateChoice.homeMarket} rates
                </button>
              ) : (
                <Link
                  href="/app/system/workspace"
                  className="inline-flex min-h-11 items-center bg-steel px-4 text-xs uppercase tracking-widest text-black transition-opacity hover:opacity-90"
                >
                  Set your market
                </Link>
              )}
              <Link
                href="/app/estimates/rate-card"
                className="text-xs uppercase tracking-widest text-muted underline decoration-dotted underline-offset-4 hover:text-steel"
              >
                Use my own rates
              </Link>
              {rateChoice.status === "error" ? (
                <p className="w-full text-sm text-red-300" role="alert">
                  {rateChoice.message}
                </p>
              ) : null}
            </div>
          )
        ) : null}

        <div className="grid lg:grid-cols-2 gap-6 items-start">
          {pricesOnYourRates || rateChoice.status === "ready" ? (
            <AIEstimatePanel
              key={handedBrief ?? "blank"}
              initialDescription={handedBrief ?? undefined}
              api="/api/app/estimates/ai"
              compact
              onEstimateGenerated={handleEstimateGenerated}
            />
          ) : null}
          {pricesOnYourRates || rateChoice.status === "ready" ? (
            <AppEstimateResult
              estimate={estimate}
              selectedPath={selectedPath}
              onSelectPath={setSelectedPath}
            />
          ) : null}
        </div>
      </main>
    </div>
  );
}

function AppEstimateResult({
  estimate,
  selectedPath,
  onSelectPath,
}: {
  estimate: EstimateData | null;
  selectedPath: PathKey;
  onSelectPath: (path: PathKey) => void;
}) {
  // No placeholder box: the brief panel above already says what to do, and
  // the subtitle already promises three priced options.
  if (!estimate) return null;

  const activePath = estimate.paths[selectedPath];

  return (
    <div className="bg-card border border-card-border rounded p-4 space-y-4">
      <div className="border-b border-card-border pb-3">
        <h2 className="text-base font-bold uppercase tracking-wide text-white font-[family-name:var(--font-heading)]">
          {estimate.title}
        </h2>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          {estimate.market && <span>{estimate.market}</span>}
          <span>
            {activePath.shootDays} shoot {activePath.shootDays === 1 ? "day" : "days"}
          </span>
          <span>Confidence: {activePath.confidence}</span>
        </div>
      </div>

      {/* Path picker */}
      <div>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Estimate path">
          {PATH_ORDER.map((key) => {
            const path = estimate.paths[key];
            const selected = key === selectedPath;
            return (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onSelectPath(key)}
                className={`text-left rounded border p-2.5 transition-colors ${
                  selected
                    ? "border-steel bg-white/5"
                    : "border-card-border bg-card hover:border-steel/50"
                }`}
              >
                <span className="block text-[9px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  {PATH_LABELS[key]}
                </span>
                <span className="mt-0.5 block text-sm font-bold tabular-nums text-white">
                  {fmt(pathTotal(path))}
                </span>
                {key === estimate.recommendedPath && (
                  <span className="mt-1 inline-block text-[8px] uppercase tracking-[0.2em] text-steel">
                    Recommended
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-[11px] text-muted leading-relaxed">
          {estimate.recommendationReason}
        </p>
      </div>

      <div className="space-y-1.5">
        {activePath.lineItems.map((li: LineItem, i: number) => (
          <div key={i} className="flex items-baseline justify-between gap-3 text-xs">
            <div className="min-w-0">
              <span className="text-white/90">{li.name}</span>
              <span className="block text-[10px] text-muted">
                {humanize(li.category)}
                {li.rateBasis?.trim() ? ` · ${li.rateBasis.trim()}` : ""}
              </span>
            </div>
            <span className="tabular-nums text-white shrink-0">{fmt(li.lineTotal)}</span>
          </div>
        ))}
      </div>

      <div className="border-t border-card-border pt-3 flex items-center justify-between">
        <span className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          {PATH_LABELS[selectedPath]} Total
        </span>
        <span className="text-lg font-bold tabular-nums text-steel font-[family-name:var(--font-heading)]">
          {fmt(pathTotal(activePath))}
        </span>
      </div>

      <EstimateCalibrationNote check={estimate.priceChecks?.[selectedPath]} />

      {(estimate.terms ?? []).length > 0 && (
        <div className="border-t border-card-border pt-3">
          <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-2">
            Terms
          </p>
          <ul className="space-y-1">
            {(estimate.terms ?? []).map((term, i) => (
              <li key={i} className="flex gap-2 text-[11px] text-muted">
                <span className="text-steel/60 shrink-0">▸</span>
                <span>{term}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="text-[10px] text-muted/60 leading-relaxed border-t border-card-border pt-3">
        Saved, with all three versions kept as options. Find it on the{" "}
        <Link href="/app" className="text-steel hover:underline">
          dashboard
        </Link>
        , then send it to your client for approval.
      </p>
    </div>
  );
}
