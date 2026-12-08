"use client";

/**
 * Intake surface (Phase 5): paste a messy brief or upload a file; the server
 * stages it (Magika-on-bytes first), extracts, and produces a scope read that
 * leads with numbers. On success we navigate to the SERVER-RETURNED href
 * (C5), never a client-constructed URL. A degraded read routes to the same
 * page, which renders the honest manual-review state.
 */
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import LivePreviewWindow from "@/components/ai/LivePreviewWindow";
import {
  EMPTY_INTAKE_PROGRESS,
  INTAKE_NDJSON_MIME,
  INTAKE_STAGE_LABELS,
  applyIntakeProgress,
  decodeIntakeProgressLine,
  type IntakeProgressStage,
  type IntakeProgressState,
} from "@/lib/intake/progress";

type Job =
  | { state: "idle" }
  | { state: "working"; label: string }
  | { state: "error"; message: string };

const PREVIEW_STAGES: IntakeProgressStage[] = [
  "staged",
  "detecting",
  "extracting",
  "parsing",
  "pricing",
  "saving",
];

export function IntakeClient() {
  const router = useRouter();
  const [job, setJob] = useState<Job>({ state: "idle" });
  const [text, setText] = useState("");
  const [progress, setProgress] = useState<IntakeProgressState>(EMPTY_INTAKE_PROGRESS);
  const fileRef = useRef<HTMLInputElement>(null);

  const working = job.state === "working";

  async function submit(body: BodyInit, headers?: HeadersInit) {
    const res = await fetch("/api/app/intake", {
      method: "POST",
      body,
      headers: { ...headers, Accept: INTAKE_NDJSON_MIME },
    });

    const contentType = res.headers.get("Content-Type") || "";
    if (res.ok && contentType.includes(INTAKE_NDJSON_MIME) && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let settled = false;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          const event = decodeIntakeProgressLine(line);
          if (!event) continue;
          setProgress((prev) => applyIntakeProgress(prev, event));
          if (event.kind === "result") {
            settled = true;
            // Hold the finished preview for a beat so the priced numbers
            // register before the scope read replaces the page.
            const href = event.result.href;
            setTimeout(() => router.push(href), 1200);
          } else if (event.kind === "error") {
            settled = true;
            setJob({ state: "error", message: event.message });
          }
        }
      }
      if (!settled) {
        setJob({ state: "error", message: "Intake ended without a result. Try again." });
      }
      return;
    }

    const data = (await res.json().catch(() => null)) as
      | { href?: string; status?: string; error?: string }
      | null;
    if (!res.ok || !data?.href) {
      setJob({ state: "error", message: data?.error || "Intake failed. Try again." });
      return;
    }
    // Navigate to the canonical route the server returned.
    router.push(data.href);
  }

  async function onPaste() {
    if (!text.trim() || working) return;
    setProgress(EMPTY_INTAKE_PROGRESS);
    setJob({ state: "working", label: "Reading your brief and building the first numbers…" });
    try {
      await submit(JSON.stringify({ text }), { "Content-Type": "application/json" });
    } catch {
      setJob({ state: "error", message: "Network error. Try again." });
    }
  }

  async function onUpload(file: File | null) {
    if (!file || working) return;
    setProgress(EMPTY_INTAKE_PROGRESS);
    setJob({ state: "working", label: `Reading ${file.name} and building the first numbers…` });
    try {
      const form = new FormData();
      form.append("file", file);
      await submit(form);
    } catch {
      setJob({ state: "error", message: "Network error. Try again." });
    }
  }

  const workingLabel = progress.stage
    ? INTAKE_STAGE_LABELS[progress.stage]
    : job.state === "working"
      ? job.label
      : "";
  const deliverables = progress.parsed?.deliverables ?? [];
  const deliverablesText =
    deliverables.length > 3
      ? `${deliverables.slice(0, 3).join(", ")}…`
      : deliverables.join(", ");
  const previewStages = PREVIEW_STAGES.map((key) => ({ key, label: INTAKE_STAGE_LABELS[key] }));
  const previewCurrentStage = progress.stage === "done" ? "saving" : progress.stage;

  return (
    <div className="min-h-screen text-white">
      <header className="border-b border-card-border">
        <div className="max-w-6xl mx-auto px-6 py-5 flex items-center justify-between gap-4">
          <Link
            href="/app/estimator"
            className="text-[10px] uppercase tracking-[0.25em] text-muted hover:text-white transition-colors font-[family-name:var(--font-heading)]"
          >
            ← Estimator
          </Link>
          <span className="text-[10px] uppercase tracking-[0.3em] text-muted font-[family-name:var(--font-heading)]">
            BRIEF READ · PASTE OR UPLOAD
          </span>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-6 py-10">
        <div className="mb-8">
          <h1 className="text-3xl md:text-4xl font-bold uppercase tracking-[0.04em] font-[family-name:var(--font-heading)]">
            Drop In a Messy Brief
          </h1>
          <p className="mt-2 text-sm text-muted max-w-xl">
            Paste an email, notes, or a brief, or upload a file (PDF, doc, deck, sheet,
            image). You get numbers first: a Low/Base/High read with confidence and
            assumptions. Nothing blocks on questions.
          </p>
          {/* The sentence this page never said. It sits one link away from the
              estimator's Minimum/Right/Premium, and a producer had no way to
              learn that Low/Base/High is one scope banded rather than three
              scopes priced. The band is fixed in lib/intake/scope-read.ts. */}
          <p className="mt-3 max-w-xl text-xs leading-relaxed text-muted/80">
            Low, Base and High are one scope of work, not three. Base is the
            priced scope; Low and High are that same scope at 85% and 125%, a
            margin for what the brief left open. If you want three genuinely
            different scopes to choose between, the{" "}
            <Link href="/app/estimator" className="text-steel hover:underline">
              estimator
            </Link>{" "}
            prices Minimum, Recommended and Premium separately, each with its own line
            items and shoot days.
          </p>
        </div>

        <div className="bg-card border border-card-border rounded p-5 space-y-4">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={working}
            rows={10}
            placeholder="Paste the brief, email thread, or rough notes here…"
            className="w-full bg-transparent border border-card-border rounded p-3 text-sm text-white placeholder:text-muted/60 focus:outline-none focus:border-steel resize-y"
          />
          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={onPaste}
              disabled={working || !text.trim()}
              className="px-5 py-2.5 rounded bg-steel text-black text-xs font-bold uppercase tracking-widest font-[family-name:var(--font-heading)] disabled:opacity-40 hover:opacity-90 transition-opacity"
            >
              Get the numbers
            </button>
            <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              or
            </span>
            <input
              ref={fileRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                // Reset so re-picking the SAME file after a failure refires.
                e.target.value = "";
                onUpload(file);
              }}
            />
            <button
              onClick={() => fileRef.current?.click()}
              disabled={working}
              className="px-5 py-2.5 rounded border border-card-border text-xs font-bold uppercase tracking-widest text-white font-[family-name:var(--font-heading)] disabled:opacity-40 hover:border-steel transition-colors"
            >
              Upload a file
            </button>
          </div>

          {job.state === "working" && (
            <p className="text-xs text-muted animate-pulse">{workingLabel}</p>
          )}
          {job.state === "error" && (
            <p className="text-xs text-red-400">{job.message}</p>
          )}
        </div>

        <p className="mt-4 text-[11px] text-muted/70">
          Files are checked byte-level before anything reads them; content that can&apos;t be
          trusted is held for manual review instead of pretending it worked.
        </p>
      </main>

      <LivePreviewWindow
        active={working || progress.stage === "done"}
        done={progress.stage === "done"}
        title="Reading your brief"
        stages={previewStages}
        currentStage={previewCurrentStage}
      >
        {progress.detected && (
          <div className="flex justify-between gap-3 text-[11px]">
            <span className="text-muted">Source</span>
            <span className="text-white">{progress.detected}</span>
          </div>
        )}
        {progress.extracted && (
          <div className="flex justify-between gap-3 text-[11px]">
            <span className="text-muted">Text</span>
            <span className="text-white">
              {progress.extracted.chars.toLocaleString("en-US")} characters
            </span>
          </div>
        )}
        {progress.parsed && (
          <>
            <div className="flex justify-between gap-3 text-[11px]">
              <span className="text-muted">Brief</span>
              <span className="text-white">{progress.parsed.title}</span>
            </div>
            {progress.parsed.projectType && (
              <div className="flex justify-between gap-3 text-[11px]">
                <span className="text-muted">Type</span>
                <span className="text-white">{progress.parsed.projectType}</span>
              </div>
            )}
            {progress.parsed.shootDays != null && (
              <div className="flex justify-between gap-3 text-[11px]">
                <span className="text-muted">Days</span>
                <span className="text-white">{progress.parsed.shootDays}</span>
              </div>
            )}
            {deliverablesText && (
              <div className="flex justify-between gap-3 text-[11px]">
                <span className="text-muted">Deliverables</span>
                <span className="text-white">{deliverablesText}</span>
              </div>
            )}
            {progress.parsed.budgetHintDollars != null && (
              <div className="flex justify-between gap-3 text-[11px]">
                <span className="text-muted">Budget hint</span>
                <span className="text-white">
                  ${progress.parsed.budgetHintDollars.toLocaleString("en-US")}
                </span>
              </div>
            )}
          </>
        )}
        {progress.priced && (
          <div>
            <div className="flex justify-between gap-3 text-[11px]">
              <span className="text-muted">Base</span>
              <span className="text-white">
                ${progress.priced.baseDollars.toLocaleString("en-US")} · {progress.priced.lineItemCount} lines
              </span>
            </div>
            {progress.priced.topLines.slice(0, 3).map((line) => (
              <div key={line.name} className="text-[10px] text-muted">
                {line.name}
              </div>
            ))}
          </div>
        )}
        {progress.degraded && (
          <p className="text-amber-400 text-[11px]">{progress.degraded}</p>
        )}
      </LivePreviewWindow>
    </div>
  );
}
