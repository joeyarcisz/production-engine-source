"use client";

import Link from "next/link";
import { useId, useState } from "react";

import { GUIDE_QUESTION_MAX } from "@/lib/workspace-guide-answer";

type Answer = {
  answer: string;
  source: "model" | "guide";
  links: { label: string; href: string }[];
};

/**
 * Ask how to do something, answered for this workspace, in the page.
 *
 * One input. The answer prints under it, in flow, with links to the pages it
 * is about; nothing opens over the work and nothing is kept between visits.
 * An answer the model could not write is shown as what it is, the guide's own
 * words, under a label that says so.
 */
export function AskWorkspace() {
  const id = useId();
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Answer | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function ask(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = question.trim();
    if (trimmed.length < 3) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/app/guide/ask", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ question: trimmed }),
      });
      const body = (await response.json().catch(() => null)) as
        | (Answer & { error?: string })
        | null;
      if (!response.ok || !body?.answer) {
        throw new Error(body?.error ?? "That question could not be answered. Try again.");
      }
      setResult(body);
    } catch (askError) {
      setResult(null);
      setError(
        askError instanceof Error
          ? askError.message
          : "That question could not be answered. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={`${id}-heading`}>
      <form onSubmit={ask} className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <label
            id={`${id}-heading`}
            htmlFor={`${id}-question`}
            className="block font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted"
          >
            Ask how to do anything
          </label>
          <input
            id={`${id}-question`}
            type="text"
            value={question}
            maxLength={GUIDE_QUESTION_MAX}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="How do I send an estimate for the client to approve?"
            className="mt-1 w-full border border-card-border bg-transparent px-3 py-2 text-sm text-steel placeholder:text-muted focus:border-steel focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={busy || question.trim().length < 3}
          className="border border-card-border px-4 py-2 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel transition-colors hover:border-steel disabled:opacity-50"
        >
          {busy ? "Thinking" : "Ask"}
        </button>
      </form>
      {error ? (
        <p className="mt-3 text-sm text-chrome" role="alert">
          {error}
        </p>
      ) : null}
      {result ? (
        <div className="mt-3 max-w-2xl text-sm text-chrome" role="status">
          {result.source === "guide" ? (
            <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
              From the guide
            </p>
          ) : null}
          <p className="leading-relaxed">{result.answer}</p>
          {result.links.length > 0 ? (
            <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
              {result.links.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="text-steel underline underline-offset-4"
                >
                  {link.label}
                </Link>
              ))}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
