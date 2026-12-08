"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

type PreviewPost = {
  slug: string;
  title: string;
  category: string;
  date: string;
  excerpt: string;
  tags: string[];
  content: string;
  interactive: string | null;
  interactiveHeading: string | null;
  interactiveDescription: string | null;
};

export default function BlogDraftPreviewPage() {
  const slug = useParams<{ slug: string }>()?.slug;
  const [post, setPost] = useState<PreviewPost | null>(null);
  const [status, setStatus] = useState<"loading" | "error" | "ready">(
    "loading",
  );
  const [error, setError] = useState("");

  useEffect(() => {
    if (!slug) return;
    let active = true;
    fetch(`/api/blog/preview/${encodeURIComponent(slug)}`)
      .then(async (response) => {
        if (!response.ok)
          throw new Error(
            response.status === 404
              ? "This draft could not be found."
              : "The preview could not be loaded.",
          );
        return (await response.json()) as PreviewPost;
      })
      .then((result) => {
        if (!active) return;
        setPost(result);
        setStatus("ready");
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setError(
          reason instanceof Error
            ? reason.message
            : "The preview could not be loaded.",
        );
        setStatus("error");
      });
    return () => {
      active = false;
    };
  }, [slug]);

  const hasArticleBody = Boolean(
    post &&
    post.content
      .replace(/<[^>]+>/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean).length >= 40,
  );

  return (
    <div className="min-h-screen bg-black text-white">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-card-border bg-black/95 px-4 py-3 backdrop-blur">
        <div className="flex min-w-0 items-center gap-3">
          <span className="shrink-0 font-[family-name:var(--font-heading)] text-[10px] font-semibold uppercase tracking-widest text-amber-400">
            Draft Preview
          </span>
          <span className="truncate text-xs text-muted">
            Not live. This is exactly how the post renders once published.
          </span>
        </div>
        <Link
          href="/app/blog"
          className="shrink-0 text-[10px] font-semibold uppercase tracking-widest text-steel hover:text-white"
        >
          &larr; Blog Manager
        </Link>
      </div>
      <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:px-8">
        {status === "loading" && (
          <p className="text-sm uppercase tracking-widest text-muted">
            Loading preview...
          </p>
        )}
        {status === "error" && (
          <div className="border border-card-border bg-card p-6">
            <p className="text-sm text-red-400">{error}</p>
            <Link
              href="/app/blog"
              className="mt-4 inline-block text-[10px] uppercase tracking-widest text-steel"
            >
              &larr; Back to Blog Manager
            </Link>
          </div>
        )}
        {status === "ready" && post && (
          <>
            <div className="mb-4 flex items-center gap-3">
              <span className="text-[10px] font-semibold uppercase tracking-widest text-steel">
                {post.category}
              </span>
              <span className="text-card-border">|</span>
              <span className="text-[10px] uppercase tracking-widest text-muted">
                {post.date}
              </span>
            </div>
            <h1 className="mb-4 text-3xl font-bold uppercase tracking-tight text-white sm:text-4xl">
              {post.title}
            </h1>
            {post.excerpt && (
              <p className="mb-8 text-sm leading-relaxed text-muted">
                {post.excerpt}
              </p>
            )}
            {post.tags.length > 0 && (
              <div className="mb-8 flex flex-wrap gap-2">
                {post.tags.map((tag) => (
                  <span
                    key={tag}
                    className="border border-card-border px-3 py-1 text-[10px] uppercase tracking-widest text-chrome"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}
            <div className="mb-10 border-t border-card-border" />
            {hasArticleBody && (
              <div
                className="blog-content text-white"
                dangerouslySetInnerHTML={{ __html: post.content }}
              />
            )}
            {post.interactive && (
              <section className="mt-12 border-t border-card-border pt-10">
                <h2 className="mb-3 text-xl font-bold uppercase tracking-tight sm:text-2xl">
                  {post.interactiveHeading || "Interactive companion"}
                </h2>
                {post.interactiveDescription && (
                  <p className="mb-6 text-sm leading-relaxed text-muted">
                    {post.interactiveDescription}
                  </p>
                )}
                <div className="border border-card-border bg-black">
                  <iframe
                    src={post.interactive}
                    title={post.title}
                    loading="lazy"
                    className="h-[80vh] w-full"
                  />
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
