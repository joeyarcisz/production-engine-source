"use client";

import { useState } from "react";

/**
 * The only way to get onto a workspace's blog list.
 *
 * `Contact.blogSubscriber` had no writer, so the blog manager's subscriber
 * count could only ever be zero while its Notify button stood ready to
 * broadcast. This is the missing front door; the back door is the unsubscribe
 * link every message now carries.
 *
 * The success line names the way out on purpose. A reader deciding whether to
 * hand over an address should be told how to take it back before they type it,
 * not after they want to leave.
 */
export function BlogSubscribeForm({
  tenantSlug,
  companyName,
}: {
  tenantSlug: string;
  companyName: string;
}) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "working" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  if (state === "done") {
    return (
      <p className="text-sm leading-relaxed text-steel">
        You are on the list. {companyName} will email you when they publish
        something new, and every message has an unsubscribe link.
      </p>
    );
  }

  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        setState("working");
        setError(null);
        try {
          const res = await fetch(
            `/api/blog/${encodeURIComponent(tenantSlug)}/subscribe`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ email }),
            },
          );
          if (!res.ok) {
            const body = await res.json().catch(() => null);
            setError(
              (body as { error?: string } | null)?.error ??
                "That could not be saved. Try again.",
            );
            setState("idle");
            return;
          }
          setState("done");
        } catch {
          setError("That could not be saved. Try again.");
          setState("idle");
        }
      }}
    >
      <label
        htmlFor="blog-subscribe-email"
        className="block text-[10px] uppercase tracking-[0.3em] text-chrome"
      >
        Get new posts by email
      </label>
      <div className="mt-3 flex flex-wrap gap-3">
        <input
          id="blog-subscribe-email"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@company.com"
          className="min-w-0 flex-1 border border-card-border bg-transparent px-3 py-2 text-sm text-white placeholder:text-muted focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
        />
        <button
          type="submit"
          disabled={state === "working"}
          className="text-[10px] uppercase tracking-widest bg-steel text-black px-4 py-2 transition-colors hover:bg-white disabled:opacity-50"
        >
          {state === "working" ? "Subscribing..." : "Subscribe"}
        </button>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-muted">
        New posts only. Unsubscribe from any email.
      </p>
      {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
    </form>
  );
}

export default BlogSubscribeForm;
