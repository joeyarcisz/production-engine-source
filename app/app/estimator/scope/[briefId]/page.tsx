/**
 * Scope read (Phase 5): the persisted, provenance-tracked read for one brief.
 * Numbers FIRST (Low/Base/High + confidence + assumptions); a degraded read
 * renders the honest manual-review state (receipts, no fabricated numbers).
 * Superseded versions stay listed as history with their stale markers.
 *
 * Mounts inside the tenant shell (app/app/layout.tsx). Reads run inside the
 * session-derived tenant scope; a foreign or missing briefId is a calm
 * not-found state, never someone else's data.
 */
import Link from "next/link";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { getPageTenant } from "@/lib/app-auth";
import { runWithTenant } from "@/lib/tenant-context";
import { prisma } from "@/lib/prisma";
import { formatCents } from "@/lib/money";
import { scopePacketSchema, type ScopePacket } from "@/lib/intake/schemas";
import { RegenerateButton } from "./RegenerateButton";
import { CorrectBriefForm } from "./CorrectBriefForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Scope read · Production Engine" };

type ReadyPayload = {
  packet: ScopePacket;
  openQuestions: string[];
};

type ReviewPayload = {
  reason?: string;
  warnings?: string[];
};

function parseReadyPayload(payload: unknown): ReadyPayload | null {
  if (!payload || typeof payload !== "object") return null;
  const candidate = payload as { packet?: unknown; openQuestions?: unknown };
  const packet = scopePacketSchema.safeParse(candidate.packet);
  if (!packet.success) return null;
  return {
    packet: packet.data,
    openQuestions: Array.isArray(candidate.openQuestions)
      ? candidate.openQuestions.filter((q): q is string => typeof q === "string")
      : [],
  };
}

function parseReviewPayload(payload: unknown): ReviewPayload {
  if (!payload || typeof payload !== "object") return {};
  const candidate = payload as { reason?: unknown; warnings?: unknown };
  return {
    reason: typeof candidate.reason === "string" ? candidate.reason : undefined,
    warnings: Array.isArray(candidate.warnings)
      ? candidate.warnings.filter((w): w is string => typeof w === "string")
      : [],
  };
}

/**
 * The pipeline sets this when the model never ran at all (AI paused), as
 * opposed to running and finding a thin brief. Without it a zero-credit intake
 * rendered like a normal read and only the platform logs knew otherwise.
 */
function parseAiUnavailable(payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  return (payload as { aiUnavailable?: unknown }).aiUnavailable === true;
}

// Covers both IntakeExtractionStatus and ScopeStatus (prisma/schema.prisma):
// the two enums share MANUAL_REVIEW, so one label map serves both dd values
// on this page.
const RUN_STATUS_LABELS: Record<string, string> = {
  SUCCEEDED: "Read OK",
  MANUAL_REVIEW: "Needs a look",
  FAILED: "Failed",
  CONSUMED: "Used",
  READY: "Ready",
  SUPERSEDED: "Replaced",
};

function runStatusLabel(status: string): string {
  return RUN_STATUS_LABELS[status] ?? status;
}

export default async function ScopeReadPage({
  params,
}: {
  params: Promise<{ briefId: string }>;
}) {
  const { briefId } = await params;
  const page = await getPageTenant();
  if (!page) {
    return (
      <main className="min-h-screen flex items-center justify-center">
        <Link href="/sign-in" className="text-sm text-muted hover:text-white">
          Sign in
        </Link>
      </main>
    );
  }

  const data = await runWithTenant(
    { ...page.ctx },
    async () => {
      const brief = await prisma.brief.findFirst({ where: { id: briefId } });
      if (!brief) return null;
      const snapshots = await prisma.scopeSnapshot.findMany({
        where: { briefId },
        orderBy: { version: "desc" },
      });
      const latest = snapshots[0] ?? null;
      const run = latest?.extractionRunId
        ? await prisma.intakeExtractionRun.findFirst({ where: { id: latest.extractionRunId } })
        : null;
      return { brief, snapshots, latest, run };
    }
  );

  if (!data || !data.latest) {
    // Repair state (C5): never render a dead surface as success.
    return (
      <main className="max-w-3xl mx-auto px-6 py-16">
        <p className="text-sm text-muted">
          This scope read does not exist in your account.
        </p>
        <Link
          href="/app/estimator/intake"
          className="mt-4 inline-block text-xs uppercase tracking-widest text-steel hover:text-white font-[family-name:var(--font-heading)]"
        >
          Start a new scope read →
        </Link>
      </main>
    );
  }

  const { brief, snapshots, latest, run } = data;
  const ready = latest.status === "READY" ? parseReadyPayload(latest.payload) : null;
  const review = latest.status === "MANUAL_REVIEW" ? parseReviewPayload(latest.payload) : null;
  const aiUnavailable = parseAiUnavailable(latest.payload);
  // Stale marker: a correction touched the brief AFTER this read was taken.
  const isStale = brief.updatedAt.getTime() > latest.createdAt.getTime() + 1000;
  const magika = (run?.manifest as { magika?: { label?: string; score?: number; detector?: string; sha256?: string } } | null)
    ?.magika;
  const history = snapshots.filter((s) => s.id !== latest.id);

  return (
    <AdminPaperPage width="wide">
      <header className="border-b border-card-border">
        <div className="flex items-center justify-between gap-4">
          <Link
            href="/app/estimator/intake"
            className="text-[10px] uppercase tracking-[0.25em] text-muted hover:text-white transition-colors font-[family-name:var(--font-heading)]"
          >
            ← New scope read
          </Link>
          <span className="text-[10px] uppercase tracking-[0.3em] text-muted font-[family-name:var(--font-heading)]">
            SCOPE READ · v{latest.version}
          </span>
        </div>
      </header>

      <main className="space-y-6">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold uppercase tracking-[0.04em] font-[family-name:var(--font-heading)]">
            {brief.title}
          </h1>
          <p className="mt-1 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
            Source: {brief.source.toLowerCase()} · {new Date(latest.createdAt).toLocaleDateString("en-US")}
          </p>
        </div>

        {isStale && (
          <div className="border border-amber-500/40 bg-amber-500/5 rounded px-4 py-3">
            <p className="text-xs text-amber-200">
              The brief was corrected after this read was taken. These numbers are STALE
              until you regenerate.
            </p>
          </div>
        )}

        {aiUnavailable && ready && (
          <div className="border border-amber-500/40 bg-amber-500/5 rounded px-4 py-3">
            <p className="text-[10px] uppercase tracking-widest text-amber-300 font-[family-name:var(--font-heading)]">
              AI did not run
            </p>
            <p className="mt-1 text-xs text-amber-100/90">
              AI was paused when this read was taken, so nothing below is an AI read of
              your brief. Nothing you entered was lost. Regenerate once AI is back.
            </p>
          </div>
        )}

        {ready ? (
          <>
            {/* NUMBERS FIRST */}
            <div className="grid grid-cols-3 gap-3">
              {(
                [
                  ["Low", ready.packet.lowCents],
                  ["Base", ready.packet.baseCents],
                  ["High", ready.packet.highCents],
                ] as const
              ).map(([label, cents]) => (
                <div key={label} className="bg-card border border-card-border rounded p-4 text-center">
                  <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    {label}
                  </p>
                  <p className={`mt-1 text-xl font-bold tabular-nums font-[family-name:var(--font-heading)] ${label === "Base" ? "text-steel" : "text-white"}`}>
                    {formatCents(cents)}
                  </p>
                </div>
              ))}
            </div>

            {/* Three big numbers with nothing under them read exactly like the
                estimator's Minimum/Right/Premium, which are three DIFFERENT
                scopes. These are one scope banded at 85% and 125%
                (lib/intake/scope-read.ts). Quoting Low as a cheaper option is
                the mistake this line exists to stop. */}
            <p className="text-[11px] leading-relaxed text-muted">
              One scope, not three. Base is the priced scope; Low and High are
              that same scope at 85% and 125%, a margin for what the brief left
              open. Do not quote Low as a smaller job.{" "}
              <Link href="/app/estimator" className="text-steel hover:underline">
                The estimator
              </Link>{" "}
              is where three separately priced scopes come from.
            </p>

            <div className="bg-card border border-card-border rounded p-4">
              <div className="flex items-baseline justify-between">
                <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  Confidence
                </span>
                <span className="text-sm font-bold text-white tabular-nums">
                  {ready.packet.confidence.percent}% · Grade {ready.packet.confidence.grade}
                </span>
              </div>
              <ul className="mt-2 space-y-1">
                {ready.packet.confidence.signals.map((s, i) => (
                  <li key={i} className="text-[11px] text-muted">
                    {s.detail}
                  </li>
                ))}
              </ul>
            </div>

            {ready.packet.softAssumptions.length > 0 && (
              <section className="bg-card border border-card-border rounded p-4">
                <h2 className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  Assumptions
                </h2>
                <ul className="mt-2 space-y-1 list-disc list-inside">
                  {ready.packet.softAssumptions.map((a, i) => (
                    <li key={i} className="text-xs text-white/85">{a}</li>
                  ))}
                </ul>
              </section>
            )}

            {ready.packet.risks.length > 0 && (
              <section className="bg-card border border-card-border rounded p-4">
                <h2 className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  Risks and warnings
                </h2>
                <ul className="mt-2 space-y-1 list-disc list-inside">
                  {ready.packet.risks.map((r, i) => (
                    <li key={i} className="text-xs text-white/85">{r}</li>
                  ))}
                </ul>
              </section>
            )}

            {ready.openQuestions.length > 0 && (
              <section className="bg-card border border-card-border rounded p-4">
                <h2 className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  Worth asking later (did not block these numbers)
                </h2>
                <ul className="mt-2 space-y-1 list-disc list-inside">
                  {ready.openQuestions.map((q, i) => (
                    <li key={i} className="text-xs text-white/85">{q}</li>
                  ))}
                </ul>
              </section>
            )}

            <section className="border border-card-border rounded p-4">
              <h2 className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                Why these numbers exist
              </h2>
              <p className="mt-2 text-xs text-white/85">{ready.packet.rationale}</p>
            </section>
          </>
        ) : (
          <section className="border border-amber-500/40 bg-amber-500/5 rounded p-5">
            <h2 className="text-sm font-bold uppercase tracking-widest text-amber-300 font-[family-name:var(--font-heading)]">
              {aiUnavailable ? "AI did not run" : "Held for manual review"}
            </h2>
            <p className="mt-2 text-xs text-white/85">
              {aiUnavailable
                ? "AI was paused when this intake ran, so your brief was never read and no numbers were produced. Nothing you entered was lost, and the brief is saved here. Regenerate once AI is back."
                : review?.reason === "generation"
                  ? "The brief was readable, but estimate generation could not produce a trustworthy result. No numbers were invented."
                  : "This intake could not be read with enough confidence to price. No numbers were invented."}
            </p>
            {review?.warnings && review.warnings.length > 0 && (
              <ul className="mt-3 space-y-1 list-disc list-inside">
                {review.warnings.map((w, i) => (
                  <li key={i} className="text-[11px] text-amber-200/80">{w}</li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-[11px] text-muted">
              {aiUnavailable
                ? "There is nothing to fix in your source. Use Regenerate once AI is back."
                : "Fix the source (export the doc as PDF/text, or paste the content) and run intake again, or regenerate to retry."}
            </p>
          </section>
        )}

        <div className="flex items-center justify-between border-t border-card-border pt-4">
          <RegenerateButton briefId={brief.id} />
          {history.length > 0 && (
            <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              {history.length} older version{history.length === 1 ? "" : "s"}
            </span>
          )}
        </div>

        <CorrectBriefForm briefId={brief.id} initialText={brief.rawText} />

        {/* Source file receipt */}
        <section className="border border-card-border rounded p-4">
          <h2 className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
            Source file
          </h2>
          <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-[11px]">
            {run && (
              <>
                <dt className="text-muted">Extraction status</dt>
                <dd className="text-white/85">{runStatusLabel(run.status)}</dd>
              </>
            )}
            <dt className="text-muted">Snapshot</dt>
            <dd className="text-white/85">
              v{latest.version} · {runStatusLabel(latest.status)}
            </dd>
          </dl>
          {(run || magika?.label) && (
            <details className="mt-3">
              <summary className="cursor-pointer text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                File details
              </summary>
              <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-[11px]">
                {run && (
                  <>
                    <dt className="text-muted">Converter</dt>
                    <dd className="text-white/85 tabular-nums">{run.converterVersion}</dd>
                  </>
                )}
                {magika?.label && (
                  <>
                    <dt className="text-muted">Detected type</dt>
                    <dd className="text-white/85">
                      {magika.label}
                      {typeof magika.score === "number" ? ` (${Math.round(magika.score * 100)}%)` : ""}
                    </dd>
                    <dt className="text-muted">Detector</dt>
                    <dd className="text-white/85">{magika.detector}</dd>
                    <dt className="text-muted">Content sha256</dt>
                    <dd className="text-white/85 font-mono">{magika.sha256?.slice(0, 16)}…</dd>
                  </>
                )}
              </dl>
            </details>
          )}
        </section>
      </main>
    </AdminPaperPage>
  );
}
