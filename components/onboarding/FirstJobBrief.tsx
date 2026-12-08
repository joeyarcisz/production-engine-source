"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { FIRST_JOB_BRIEF_MAX, stashFirstJobBrief } from "@/lib/first-job-brief";

/**
 * Describe the job here; land on the estimator with it already typed.
 *
 * The first estimate is the whole point of the first run, and the estimator
 * opens on an empty box with a paragraph of instructions above it. Asking for
 * the job where the producer already is, in their own words, removes a page
 * and a blank stare from the path. Nothing is generated here: the estimator
 * shows the text, and the producer presses Generate, so the spend and the
 * choice stay theirs.
 */
export function FirstJobBrief() {
  const id = useId();
  const router = useRouter();
  const [text, setText] = useState("");

  function price(event: React.FormEvent) {
    event.preventDefault();
    // A failed hand-off (storage blocked) still lands on the estimator, where
    // the same box is waiting; the producer retypes rather than being stuck.
    stashFirstJobBrief(text);
    router.push("/app/estimator");
  }

  return (
    <form onSubmit={price} className="mt-6 max-w-2xl">
      <label
        htmlFor={`${id}-brief`}
        className="block font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted"
      >
        What is the job?
      </label>
      <textarea
        id={`${id}-brief`}
        rows={3}
        maxLength={FIRST_JOB_BRIEF_MAX}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="Two-day shoot for a kitchen brand in Dallas: one 60s spot and three cutdowns, small crew, one location."
        className="mt-1 w-full border border-card-border bg-transparent px-3 py-2 text-sm text-steel placeholder:text-muted focus:border-steel focus:outline-none"
      />
      <p className="mt-1 text-xs text-muted">
        The client, what you deliver, how many shoot days, and where. The
        estimator prices it three ways; you pick one and edit it.
      </p>
      <button
        type="submit"
        disabled={!text.trim()}
        className="mt-4 inline-block bg-steel px-6 py-3 font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-black transition-opacity hover:opacity-90 disabled:opacity-50"
      >
        Price it
      </button>
    </form>
  );
}
