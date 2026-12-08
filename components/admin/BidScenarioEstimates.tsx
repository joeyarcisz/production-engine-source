"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AiFreshness, AiActionButton } from "@/components/admin/ai/AiMeta";
import { copyText } from "@/lib/clipboard";
import type { AiSectionMeta } from "@/lib/project-engine/ai-meta";
import type { ScenarioEstimateSanityCheck } from "@/lib/scenario-estimate-sanity";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";

export interface BidScenarioRow {
  id: string;
  label: string;
  title: string;
  description: string | null;
  estimateId: string | null;
  estimateNumber: string | null;
  estimateCreatedAt: string | null;
  estimateSanityCheck: ScenarioEstimateSanityCheck | null;
  total: number;
}

interface Props {
  briefId: string;
  scenarios: BidScenarioRow[];
  meta?: AiSectionMeta;
  /** The brief's job is closed: show the options, drop the writes. */
  readOnly?: boolean;
}

function formatBuilt(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  } catch {
    return iso;
  }
}

type Status = "idle" | "sending" | "error";

const SCENARIO_META: Record<
  string,
  { name: string; posture: string; note: string; tone: string }
> = {
  A: {
    name: "Lean",
    posture: "Lowest risk",
    note: "Smallest viable production path.",
    tone: "border-blue-600/30 bg-blue-500/10 text-blue-700",
  },
  B: {
    name: "Base",
    posture: "Recommended",
    note: "Balanced creative ambition and operating control.",
    tone: "border-emerald-600/30 bg-emerald-500/10 text-emerald-800",
  },
  C: {
    name: "Elevated",
    posture: "Biggest version",
    note: "Premium path with more margin and logistics pressure.",
    tone: "border-amber-600/30 bg-card text-amber-800",
  },
};

function scenarioMeta(label: string) {
  return (
    SCENARIO_META[label.toUpperCase()] ?? {
      name: label.toUpperCase(),
      posture: "Scenario",
      note: "Another way to make it.",
      tone: "border-card-border bg-card text-steel",
    }
  );
}

function sanityLabel(check: ScenarioEstimateSanityCheck | null) {
  if (!check || check.status === "no_target_range") return null;
  if (check.reviewRequired) {
    return {
      text: "Review range",
      className: "text-amber-200",
      title: check.message,
    };
  }
  return {
    text: "Within the options",
    className: "text-emerald-700",
    title: check.message,
  };
}

export default function BidScenarioEstimates({ briefId, scenarios, meta, readOnly = false }: Props) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [optState, setOptState] = useState<Status>("idle");
  const [optError, setOptError] = useState<string | null>(null);
  const [optUrl, setOptUrl] = useState<string | null>(null);
  const [optSentTo, setOptSentTo] = useState<string | null>(null);
  const [optCopied, setOptCopied] = useState(false);

  async function generate(scenarioId: string) {
    setPendingId(scenarioId);
    setStatus("sending");
    setErrorMsg(null);

    try {
      const res = await fetch(
        `/api/scope-engine/briefs/${briefId}/scenarios/${scenarioId}/generate-estimate`,
        { method: "POST" },
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The estimate could not be generated. Try again."),
        );
      }
      setStatus("idle");
      setPendingId(null);
      router.refresh();
    } catch (e) {
      setErrorMsg(
        displayErrorMessage(e, "The estimate could not be generated. Try again."),
      );
      setStatus("error");
      setPendingId(null);
    }
  }

  // Send (email) or generate (copy) one client approval link covering every
  // scenario estimate. email:false just returns the link without emailing.
  async function sendOptions(email: boolean) {
    setOptState("sending");
    setOptError(null);
    try {
      const res = await fetch(
        `/api/scope-engine/briefs/${briefId}/send-options`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email }),
        },
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The options could not be sent. Try again."),
        );
      }
      const data: {
        optionsUrl?: string;
        sentTo?: string | null;
      } = await res.json().catch(() => ({}));
      setOptUrl(data.optionsUrl ?? null);
      setOptSentTo(data.sentTo ?? null);
      if (!email && data.optionsUrl) {
        if (await copyText(data.optionsUrl)) {
          setOptCopied(true);
          setTimeout(() => setOptCopied(false), 2000);
        }
        // Clipboard can fail silently; the link is shown below to copy by hand.
      }
      setOptState("idle");
      router.refresh();
    } catch (e) {
      setOptError(
        displayErrorMessage(e, "The options could not be sent. Try again."),
      );
      setOptState("error");
    }
  }

  if (scenarios.length === 0) {
    return <p className="text-xs text-muted">No scenarios generated yet.</p>;
  }

  const estimatesReady = scenarios.filter((s) => s.estimateId).length;

  return (
    <div className="space-y-4">
      <div className="border border-steel/20 bg-card/70 p-4">
        <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel">
          Compare options
        </p>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          Compare the strategic shape first. Open the estimate only when you need pricing detail.
        </p>
        {meta && (
          <div className="mt-3">
            <AiFreshness
              aiRanAt={meta.aiRanAt}
              isStale={meta.isStale}
              staleReason={meta.staleReason}
            />
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
        {scenarios.map((scenario) => {
          const isPending = pendingId === scenario.id && status === "sending";
          const hasEstimate = Boolean(scenario.estimateId);
          const meta = scenarioMeta(scenario.label);
          const rangeStatus = sanityLabel(scenario.estimateSanityCheck);

          return (
            <div
              key={scenario.id}
              className="border border-card-border bg-card p-4"
            >
              <div className="flex min-h-[220px] flex-col justify-between gap-5">
                <div>
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <span className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
                        {scenario.label.toUpperCase()} / {meta.name}
                      </span>
                      <p className="mt-2 text-lg leading-tight text-white">
                        {scenario.title}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 border px-2 py-1 font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-widest ${meta.tone}`}
                    >
                      {meta.posture}
                    </span>
                  </div>
                  <p className="mt-3 text-xs text-muted">{meta.note}</p>
                  {scenario.description && (
                    <details className="group mt-4">
                      <summary className="flex cursor-pointer list-none items-center justify-between border-t border-card-border pt-3 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel">
                        <span>Tradeoff notes</span>
                        <span className="transition-transform group-open:rotate-45">
                          +
                        </span>
                      </summary>
                      <p className="mt-3 text-xs leading-relaxed text-chrome">
                        {scenario.description}
                      </p>
                    </details>
                  )}
                </div>

                <div className="flex items-end justify-between gap-4 border-t border-card-border pt-4">
                  <div>
                    <p className="font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-widest text-muted">
                      Estimate state
                    </p>
                    {hasEstimate ? (
                      <>
                        <p className="mt-1 text-sm text-steel">
                          ${scenario.total.toLocaleString()}
                          {scenario.estimateNumber ? (
                            <span className="text-muted">
                              {" "}
                              / {scenario.estimateNumber}
                            </span>
                          ) : null}
                        </p>
                        {scenario.estimateCreatedAt && (
                          <p className="mt-0.5 text-[9px] uppercase tracking-widest text-muted">
                            Generated {formatBuilt(scenario.estimateCreatedAt)}
                          </p>
                        )}
                        {rangeStatus && (
                          <p
                            title={rangeStatus.title}
                            className={`mt-0.5 text-[9px] uppercase tracking-widest ${rangeStatus.className}`}
                          >
                            {rangeStatus.text}
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="mt-1 text-sm text-muted">Not generated</p>
                    )}
                  </div>

                  <div className="flex flex-col items-end gap-2">
                    {hasEstimate ? (
                      <>
                        <Link
                          href={`/app/estimates/${scenario.estimateId}`}
                          className="whitespace-nowrap bg-steel px-3 py-2 text-[10px] uppercase tracking-widest text-black"
                        >
                          Open estimate
                        </Link>
                        {!readOnly && (
                          <AiActionButton
                            variant="secondary"
                            kind="regenerate"
                            idleLabel="Regenerate"
                            busyLabel="Regenerating..."
                            pending={isPending}
                            onClick={() => generate(scenario.id)}
                          />
                        )}
                      </>
                    ) : readOnly ? null : (
                      <AiActionButton
                        variant="primary"
                        kind="regenerate"
                        idleLabel="Generate estimate"
                        busyLabel="Generating..."
                        pending={isPending}
                        onClick={() => generate(scenario.id)}
                      />
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {estimatesReady > 0 && !readOnly && (
        <div className="border border-card-border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel">
                Send options to client
              </p>
              <p className="mt-1 max-w-xl text-xs text-muted">
                One approval link with{" "}
                {estimatesReady === 1
                  ? "this option"
                  : `all ${estimatesReady} options`}{" "}
                for the client to compare and approve. Approving one closes the
                others.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => sendOptions(true)}
                disabled={optState === "sending"}
                className="whitespace-nowrap bg-steel px-3 py-2 text-[10px] uppercase tracking-widest text-black disabled:opacity-50"
              >
                {optState === "sending" ? "Working..." : "Send all options to client"}
              </button>
              <button
                type="button"
                onClick={() => sendOptions(false)}
                disabled={optState === "sending"}
                className="whitespace-nowrap text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-steel disabled:opacity-50"
              >
                {optCopied ? "Copied!" : "Copy options link"}
              </button>
            </div>
          </div>
          {optUrl && (
            <p className="mt-3 break-all text-xs text-muted">
              {optSentTo ? `Sent to ${optSentTo}. ` : "Link ready. "}
              <a
                href={optUrl}
                target="_blank"
                rel="noreferrer"
                className="text-amber-700 hover:text-amber-600"
              >
                {optUrl}
              </a>
            </p>
          )}
          {optError && <p className="mt-2 text-xs text-red-400">{optError}</p>}
        </div>
      )}

      {/* One status region for the per-scenario generate job. */}
      <div role="status" aria-live="polite">
        {status === "sending" && (
          <p className="text-xs text-muted">
            Generating estimate line items. This usually takes 30 to 90 seconds.
          </p>
        )}
        {errorMsg && <p className="text-xs text-red-400">{errorMsg}</p>}
      </div>
    </div>
  );
}
