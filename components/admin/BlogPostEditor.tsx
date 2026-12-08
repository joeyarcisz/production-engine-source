"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { slugifyTitle } from "@/lib/blog-authoring";

/**
 * Write or edit a blog post.
 *
 * Every field the readiness meter scores is here, on purpose. Before this, the
 * meter could only ever report "authored FAQs", "internal links", "social
 * image" and "distribution kit" as missing, because nothing in the product
 * could supply any of them. A score a user cannot move is not a score.
 *
 * The body is HTML. That is what BlogPost.contentHtml holds and what the
 * public page renders, through sanitizePostHtml. Accepting it directly is
 * honest about the storage rather than adding a markdown step that would have
 * to round-trip.
 */

export interface EditablePost {
  slug: string;
  title: string;
  date: string;
  excerpt: string;
  category: string;
  contentHtml: string;
  tags: string[];
  socialImage: string | null;
  faqs: Array<{ question: string; answer: string }>;
  distributionLinkedIn: string | null;
  distributionTwitter: string[];
  distributionInstagram: string | null;
}

const EMPTY: EditablePost = {
  slug: "",
  title: "",
  date: "",
  excerpt: "",
  category: "",
  contentHtml: "",
  tags: [],
  socialImage: null,
  faqs: [],
  distributionLinkedIn: null,
  distributionTwitter: [],
  distributionInstagram: null,
};

export function BlogPostEditor({
  post,
  tenantSlug,
  onClose,
}: {
  /** Absent when writing a new post. */
  post?: EditablePost;
  tenantSlug?: string | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const isNew = !post;
  const [draft, setDraft] = useState<EditablePost>(post ?? EMPTY);
  const [slugTouched, setSlugTouched] = useState(Boolean(post));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const slug = slugTouched ? draft.slug : slugifyTitle(draft.title);

  function set<K extends keyof EditablePost>(key: K, value: EditablePost[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  async function save() {
    setBusy(true);
    setError(null);
    const payload = {
      title: draft.title,
      excerpt: draft.excerpt,
      category: draft.category,
      contentHtml: draft.contentHtml,
      tags: draft.tags,
      socialImage: draft.socialImage || null,
      faqs: draft.faqs.filter((f) => f.question.trim() && f.answer.trim()),
      distributionLinkedIn: draft.distributionLinkedIn || null,
      distributionTwitter: draft.distributionTwitter.filter((t) => t.trim()),
      distributionInstagram: draft.distributionInstagram || null,
      ...(draft.date ? { date: draft.date } : {}),
      ...(isNew ? { slug } : {}),
    };
    try {
      const response = await fetch(
        isNew ? "/api/blog/posts" : `/api/blog/posts/${post.slug}`,
        {
          method: isNew ? "POST" : "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        setError(body.error ?? "The post could not be saved. Try again.");
        return;
      }
      router.refresh();
      onClose();
    } catch {
      setError("The post could not be saved. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/70 p-4 backdrop-blur-sm">
      <div className="mx-auto w-full max-w-3xl border border-card-border bg-card">
        <header className="flex items-center justify-between border-b border-card-border px-5 py-4">
          <h2 className="font-heading text-sm uppercase tracking-[0.14em] text-white">
            {isNew ? "New post" : `Edit: ${post.title}`}
          </h2>
          <button
            onClick={onClose}
            className="text-lg leading-none text-muted hover:text-white"
            aria-label="Close"
          >
            ×
          </button>
        </header>

        <div className="space-y-5 p-5">
          {error ? <p className="text-xs text-red-300">{error}</p> : null}

          <Field label="Title">
            <input
              value={draft.title}
              onChange={(e) => set("title", e.target.value)}
              className={INPUT}
              placeholder="What the post is called"
            />
          </Field>

          <Field
            label="URL"
            help={
              isNew
                ? "Filled in from the title. Change it now if you want something else; it is fixed once the post exists, because it is the link people will have."
                : "Fixed once a post exists. Changing it would break every link already sent."
            }
          >
            <div className="flex items-center gap-2">
              <span className="whitespace-nowrap font-mono text-xs text-muted">
                /blog/{tenantSlug ?? "workspace"}/
              </span>
              <input
                value={slug}
                disabled={!isNew}
                onChange={(e) => {
                  setSlugTouched(true);
                  set("slug", e.target.value);
                }}
                className={`${INPUT} font-mono disabled:opacity-60`}
              />
            </div>
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Category">
              <input
                value={draft.category}
                onChange={(e) => set("category", e.target.value)}
                className={INPUT}
                placeholder="Production, Gear, Client work"
              />
            </Field>
            <Field label="Date" help="Defaults to today.">
              <input
                type="date"
                value={draft.date ? draft.date.slice(0, 10) : ""}
                onChange={(e) => set("date", e.target.value)}
                className={INPUT}
              />
            </Field>
          </div>

          <Field label="Excerpt" help="The one line that shows on the index and in link previews.">
            <textarea
              value={draft.excerpt}
              onChange={(e) => set("excerpt", e.target.value)}
              rows={2}
              className={INPUT}
            />
          </Field>

          <Field
            label="Body"
            help="HTML. Links to your other posts count toward readiness: use /blog/workspace/post-slug."
          >
            <textarea
              value={draft.contentHtml}
              onChange={(e) => set("contentHtml", e.target.value)}
              rows={14}
              className={`${INPUT} font-mono text-xs`}
              placeholder="<p>Write the post here.</p>"
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tags" help="Comma separated.">
              <input
                value={draft.tags.join(", ")}
                onChange={(e) =>
                  set(
                    "tags",
                    e.target.value.split(",").map((t) => t.trim()).filter(Boolean),
                  )
                }
                className={INPUT}
              />
            </Field>
            <Field label="Social image" help="URL used when the post is shared.">
              <input
                value={draft.socialImage ?? ""}
                onChange={(e) => set("socialImage", e.target.value)}
                className={INPUT}
                placeholder="https://"
              />
            </Field>
          </div>

          <FaqEditor
            faqs={draft.faqs}
            onChange={(faqs) => set("faqs", faqs)}
          />

          <fieldset className="border border-card-border/70 p-4">
            <legend className="px-2 font-heading text-[10px] uppercase tracking-[0.12em] text-muted">
              Distribution kit
            </legend>
            <p className="mb-3 text-xs text-muted">
              The copy you will paste when you post the link. Counts toward
              readiness.
            </p>
            <div className="space-y-3">
              <Field label="LinkedIn">
                <textarea
                  value={draft.distributionLinkedIn ?? ""}
                  onChange={(e) => set("distributionLinkedIn", e.target.value)}
                  rows={3}
                  className={INPUT}
                />
              </Field>
              <Field label="X posts" help="One per line.">
                <textarea
                  value={draft.distributionTwitter.join("\n")}
                  onChange={(e) =>
                    set(
                      "distributionTwitter",
                      e.target.value.split("\n").map((t) => t.trim()).filter(Boolean),
                    )
                  }
                  rows={3}
                  className={INPUT}
                />
              </Field>
              <Field label="Instagram">
                <textarea
                  value={draft.distributionInstagram ?? ""}
                  onChange={(e) => set("distributionInstagram", e.target.value)}
                  rows={3}
                  className={INPUT}
                />
              </Field>
            </div>
          </fieldset>
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-card-border px-5 py-4">
          <p className="text-xs text-muted">
            {isNew
              ? "Saves as a draft. Publish it from the list when it is ready."
              : "Publishing is unchanged; use the button on the list."}
          </p>
          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="border border-card-border px-4 py-2 font-heading text-[10px] uppercase tracking-widest text-muted hover:border-steel hover:text-white"
            >
              Cancel
            </button>
            <button
              onClick={save}
              disabled={busy}
              className="border border-steel bg-steel px-4 py-2 font-heading text-[10px] uppercase tracking-widest text-black hover:bg-white disabled:opacity-50"
            >
              {busy ? "Saving" : isNew ? "Create draft" : "Save changes"}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

const INPUT =
  "w-full border border-card-border bg-black px-3 py-2 text-sm text-white placeholder:text-muted focus:border-steel focus:outline-none";

function Field({
  label,
  help,
  children,
}: {
  label: string;
  help?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block font-heading text-[10px] uppercase tracking-[0.12em] text-muted">
        {label}
      </span>
      {children}
      {help ? <span className="mt-1 block text-xs text-muted">{help}</span> : null}
    </label>
  );
}

function FaqEditor({
  faqs,
  onChange,
}: {
  faqs: Array<{ question: string; answer: string }>;
  onChange: (faqs: Array<{ question: string; answer: string }>) => void;
}) {
  return (
    <fieldset className="border border-card-border/70 p-4">
      <legend className="px-2 font-heading text-[10px] uppercase tracking-[0.12em] text-muted">
        FAQs
      </legend>
      <p className="mb-3 text-xs text-muted">
        Questions readers actually ask. A question with no answer is not
        counted.
      </p>
      <div className="space-y-3">
        {faqs.map((faq, index) => (
          <div key={index} className="space-y-2 border border-card-border/50 p-3">
            <input
              value={faq.question}
              onChange={(e) => {
                const next = [...faqs];
                next[index] = { ...next[index], question: e.target.value };
                onChange(next);
              }}
              className={INPUT}
              placeholder="Question"
            />
            <textarea
              value={faq.answer}
              onChange={(e) => {
                const next = [...faqs];
                next[index] = { ...next[index], answer: e.target.value };
                onChange(next);
              }}
              rows={2}
              className={INPUT}
              placeholder="Answer"
            />
            <button
              onClick={() => onChange(faqs.filter((_, i) => i !== index))}
              className="font-heading text-[10px] uppercase tracking-widest text-red-400 hover:text-red-300"
            >
              Remove
            </button>
          </div>
        ))}
      </div>
      <button
        onClick={() => onChange([...faqs, { question: "", answer: "" }])}
        className="mt-3 border border-card-border px-3 py-2 font-heading text-[10px] uppercase tracking-widest text-steel hover:border-steel hover:text-white"
      >
        Add question
      </button>
    </fieldset>
  );
}
