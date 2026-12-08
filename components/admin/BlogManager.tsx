"use client";
/* eslint-disable react-hooks/static-components */

import { useState } from "react";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import { copyText } from "@/lib/clipboard";
import { blogPostPath, blogPostUrl } from "@/lib/blog-links";
import { SITE_URL } from "@/lib/seo";
import { prepareBlogTweetForPosting } from "@/lib/social-copy";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";
import { BlogPostEditor, type EditablePost } from "@/components/admin/BlogPostEditor";

interface BlogReadinessView {
  score: number;
  band: "ready" | "partial" | "blocked";
  missing: string[];
  checks?: {
    hasDistributionKit: boolean;
    hasSocialImage: boolean;
    hasAuthoredFaqs: boolean;
    hasInternalLinks: boolean;
    isPublished: boolean;
  };
}
type BlogPost = BlogManagerPost;

export interface BlogManagerPost {
  slug: string;
  title: string;
  date: string;
  excerpt: string;
  category: string;
  draft: boolean;
  hasDistributionKit: boolean;
  interactive?: string | null;
  socialImage?: string | null;
  faqCount?: number;
  internalLinkCount?: number;
  readiness?: BlogReadinessView;
  publishedViaOverride?: boolean;
  distributionKit?: DistributionKitData;
  /** Authoring fields, carried so Edit opens with the post already in it. */
  contentHtml?: string;
  tags?: string[];
  faqs?: Array<{ question: string; answer: string }>;
}

interface SocialConfig {
  twitter: boolean;
  linkedin: boolean;
  instagram: boolean;
}

interface DistributionKitData {
  linkedin: string | null;
  twitter: string[] | null;
  instagram: string | null;
}

interface TwitterBatchResult {
  slug: string;
  title: string;
  status: "posted" | "failed";
  postId?: string;
  message?: string;
  error?: string;
}

export default function BlogManager({
  posts,
  socialConfig,
  subscriberCount,
  tenantSlug,
  distributionKits: suppliedDistributionKits,
}: {
  posts: BlogManagerPost[];
  socialConfig: SocialConfig;
  subscriberCount: number;
  /** Workspace slug, for building public post links. Null when it could not
   *  be resolved, which hides the link rather than printing a broken one. */
  tenantSlug?: string | null;
  distributionKits?: Record<string, DistributionKitData>;
}) {
  const distributionKits = suppliedDistributionKits ?? Object.fromEntries(posts.map((post) => [post.slug, post.distributionKit ?? { linkedin: null, twitter: null, instagram: null }]));
  const [visiblePosts, setVisiblePosts] = useState(posts);
  const [actionStatus, setActionStatus] = useState<
    Record<string, { status: string; message: string }>
  >({});
  const [igImageUrls, setIgImageUrls] = useState<Record<string, string>>({});
  const [expandedKits, setExpandedKits] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [deletingSlug, setDeletingSlug] = useState<string | null>(null);
  const [readinessFilter, setReadinessFilter] = useState<
    "all" | "ready" | "partial" | "blocked"
  >("all");
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [editing, setEditing] = useState<EditablePost | null>(null);
  const [writingNew, setWritingNew] = useState(false);

  function editableFrom(post: BlogPost): EditablePost {
    return {
      slug: post.slug,
      title: post.title,
      date: post.date,
      excerpt: post.excerpt,
      category: post.category,
      contentHtml: post.contentHtml ?? "",
      tags: post.tags ?? [],
      socialImage: post.socialImage ?? null,
      faqs: post.faqs ?? [],
      distributionLinkedIn: post.distributionKit?.linkedin ?? null,
      distributionTwitter: post.distributionKit?.twitter ?? [],
      distributionInstagram: post.distributionKit?.instagram ?? null,
    };
  }

  function readinessBadge(post: BlogPost) {
    const r = post.readiness;
    if (!r) return null;
    const color =
      r.band === "ready"
        ? "text-green-400 border-green-400/40"
        : r.band === "partial"
          ? "text-amber-400 border-amber-400/40"
          : "text-red-400 border-red-400/40";
    return (
      <span
        className={`text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] border px-2 py-0.5 ${color}`}
        title={
          r.missing.length > 0
            ? `Missing: ${r.missing.join(", ")}`
            : "Distribution ready"
        }
      >
        Dist {r.score}% · {r.band}
      </span>
    );
  }

  async function deletePost(post: BlogPost) {
    const approved = await confirm({
      message: `Delete “${post.title}” from the Production Engine site? The public URL will stop working and the post will disappear from the sitemap and Blog Manager.`,
      destructive: true,
    });
    if (!approved) return;

    const key = `delete-${post.slug}`;
    setDeletingSlug(post.slug);
    setStatus(key, "sending", "Deleting...");
    try {
      const response = await fetch(`/api/blog/posts/${encodeURIComponent(post.slug)}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!response.ok) {
        throw new ApiMessageError(
          await readApiError(response, "The blog post could not be deleted."),
        );
      }
      setVisiblePosts((current) => current.filter((item) => item.slug !== post.slug));
    } catch (error) {
      setStatus(
        key,
        "error",
        displayErrorMessage(error, "The blog post could not be deleted."),
      );
    } finally {
      setDeletingSlug(null);
    }
  }

  async function publishPost(post: BlogPost) {
    const approved = await confirm({
      message: `Publish “${post.title}” to the live Production Engine site now? It appears on the blog, sitemap, and RSS immediately. You can unpublish it here at any time. (The draft file stays as-is until it is committed.)`,
    });
    if (!approved) return;

    const key = `publish-${post.slug}`;
    setStatus(key, "sending", "Publishing...");
    try {
      const response = await fetch(
        `/api/blog/posts/${encodeURIComponent(post.slug)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ action: "publish" }),
        },
      );
      if (!response.ok) {
        throw new ApiMessageError(
          await readApiError(response, "The post could not be published."),
        );
      }
      setVisiblePosts((current) =>
        current.map((item) =>
          item.slug === post.slug
            ? { ...item, draft: false, publishedViaOverride: true }
            : item,
        ),
      );
    } catch (error) {
      setStatus(
        key,
        "error",
        displayErrorMessage(error, "The post could not be published."),
      );
    }
  }

  async function unpublishPost(post: BlogPost) {
    const approved = await confirm({
      message: `Unpublish “${post.title}”? It returns to Drafts and stops showing on the live site.`,
      destructive: true,
    });
    if (!approved) return;

    const key = `unpublish-${post.slug}`;
    setStatus(key, "sending", "Unpublishing...");
    try {
      const response = await fetch(
        `/api/blog/posts/${encodeURIComponent(post.slug)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ action: "unpublish" }),
        },
      );
      if (!response.ok) {
        throw new ApiMessageError(
          await readApiError(response, "The post could not be unpublished."),
        );
      }
      setVisiblePosts((current) =>
        current.map((item) =>
          item.slug === post.slug
            ? { ...item, draft: true, publishedViaOverride: false }
            : item,
        ),
      );
    } catch (error) {
      setStatus(
        key,
        "error",
        displayErrorMessage(error, "The post could not be unpublished."),
      );
    }
  }

  function toggleKit(slug: string) {
    setExpandedKits((prev) => ({ ...prev, [slug]: !prev[slug] }));
  }

  async function copyToClipboard(key: string, text: string) {
    // copyText already includes the legacy textarea fallback. The old code
    // marked the key copied even when that fallback failed; keep that.
    await copyText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  }

  function setStatus(key: string, status: string, message: string) {
    setActionStatus((prev) => ({ ...prev, [key]: { status, message } }));
  }

  async function notifySubscribers(slug: string) {
    const key = `notify-${slug}`;
    setStatus(key, "sending", "Sending...");
    try {
      const res = await fetch("/api/blog/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug }),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The notification could not be sent. Try again."),
        );
      }
      const data = await res.json();
      setStatus(key, "sent", `Sent to ${data.sent} subscriber${data.sent !== 1 ? "s" : ""}`);
    } catch (err) {
      setStatus(
        key,
        "error",
        displayErrorMessage(err, "The notification could not be sent. Try again."),
      );
    }
  }

  function getInstagramImageUrl(post: BlogPost): string | undefined {
    // If the post has an interactive, use the auto-screenshot endpoint
    if (post.interactive) {
      const interactiveSlug = post.interactive
        .replace(/^\/interactive\//, "")
        .replace(/\.html$/, "");
      return `${window.location.origin}/api/screenshot/${interactiveSlug}`;
    }
    // Otherwise fall back to manually entered URL
    return igImageUrls[post.slug]?.trim() || undefined;
  }

  async function postToSocial(slug: string, platform: string, post?: BlogPost) {
    const key = `${platform}-${slug}`;

    // Instagram requires an image URL
    if (platform === "instagram" && post) {
      const imageUrl = getInstagramImageUrl(post);
      if (!imageUrl) {
        setStatus(key, "error", "Paste an image URL first");
        return;
      }
    }

    setStatus(key, "sending", "Posting...");
    try {
      const body: Record<string, string> = { slug };
      if (platform === "instagram" && post) {
        const imageUrl = getInstagramImageUrl(post);
        if (imageUrl) body.imageUrl = imageUrl;
      }
      const res = await fetch(`/api/blog/social/${platform}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The post could not be published. Try again."),
        );
      }
      const data = await res.json();
      setStatus(
        key,
        "sent",
        typeof data.message === "string" ? data.message : "Posted"
      );
    } catch (err) {
      setStatus(
        key,
        "error",
        displayErrorMessage(err, "The post could not be published. Try again."),
      );
    }
  }

  async function postLatestFourToTwitter(postsToPost: BlogPost[]) {
    const key = "twitter-bulk-latest";
    setStatus(key, "sending", `Posting 0/${postsToPost.length}...`);
    for (const post of postsToPost) {
      setStatus(`twitter-${post.slug}`, "sending", "Queued...");
    }

    try {
      const res = await fetch("/api/blog/social/twitter/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: "latest-four" }),
      });
      const data = await res.json();
      const results: TwitterBatchResult[] = Array.isArray(data.results)
        ? data.results
        : [];

      if (!res.ok && results.length === 0) {
        throw new ApiMessageError("The X batch could not be posted. Try again.");
      }

      for (const result of results) {
        setStatus(
          `twitter-${result.slug}`,
          result.status === "posted" ? "sent" : "error",
          result.status === "posted"
            ? result.message || "Posted"
            : "Could not post. Try again."
        );
      }

      const postedCount =
        typeof data.postedCount === "number"
          ? data.postedCount
          : results.filter((result) => result.status === "posted").length;
      const failedCount =
        typeof data.failedCount === "number"
          ? data.failedCount
          : results.filter((result) => result.status === "failed").length;

      setStatus(
        key,
        failedCount > 0 ? "error" : "sent",
        failedCount > 0
          ? `Posted ${postedCount}/${results.length}; ${failedCount} failed`
          : `Posted ${postedCount} to X`
      );
    } catch (err) {
      const message = displayErrorMessage(
        err,
        "The X batch could not be posted. Try again.",
      );
      setStatus(key, "error", message);
      for (const post of postsToPost) {
        setStatus(`twitter-${post.slug}`, "error", message);
      }
    }
  }

  function getStatus(key: string) {
    return actionStatus[key];
  }

  function ActionButton({
    actionKey,
    label,
    onClick,
    disabled,
    disableWhenSent,
  }: {
    actionKey: string;
    label: string;
    onClick: () => void;
    disabled?: boolean;
    disableWhenSent?: boolean;
  }) {
    const s = getStatus(actionKey);
    const isSending = s?.status === "sending";
    const isSent = s?.status === "sent";

    return (
      <div className="inline-flex items-center gap-2">
        <button
          onClick={onClick}
          disabled={disabled || isSending || (disableWhenSent && isSent)}
          className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] font-semibold px-3 py-1.5 border border-card-border hover:border-steel/40 hover:text-steel transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {isSending ? "..." : label}
        </button>
        {s?.status === "sent" && (
          <span className="text-green-400 text-[10px]">{s.message}</span>
        )}
        {s?.status === "error" && (
          <span className="text-red-400 text-[10px]">{s.message}</span>
        )}
      </div>
    );
  }

  const drafts = visiblePosts.filter((p) => p.draft);
  const publishedAll = visiblePosts.filter((p) => !p.draft);
  const published = publishedAll
    .filter((p) =>
      readinessFilter === "all"
        ? true
        : (p.readiness?.band ?? "blocked") === readinessFilter,
    )
    .slice()
    .sort((a, b) => (a.readiness?.score ?? 0) - (b.readiness?.score ?? 0));
  const readyCount = publishedAll.filter((p) => p.readiness?.band === "ready").length;
  const partialCount = publishedAll.filter((p) => p.readiness?.band === "partial").length;
  const blockedCount = publishedAll.filter(
    (p) => (p.readiness?.band ?? "blocked") === "blocked",
  ).length;
  const latestTwitterPosts = publishedAll
    .filter((post) => {
      const kit = distributionKits[post.slug];
      return post.hasDistributionKit && Boolean(kit?.twitter?.length);
    })
    .slice(0, 4);
  const latestTwitterBatchReady = latestTwitterPosts.length === 4;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted">
          Posts are written here and live on your workspace blog. New posts save
          as drafts until you publish them.
        </p>
        <button
          onClick={() => setWritingNew(true)}
          className="border border-steel bg-steel px-4 py-2 text-[10px] uppercase tracking-widest text-black transition-colors hover:bg-white font-[family-name:var(--font-heading)]"
        >
          Write a post
        </button>
      </div>

      {/* Stats bar */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="border border-card-border bg-card px-5 py-4">
          <p className="text-steel text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] font-semibold mb-1">
            Published
          </p>
          <p className="text-white text-2xl font-[family-name:var(--font-heading)] font-bold">
            {published.length}
          </p>
        </div>
        <div className="border border-card-border bg-card px-5 py-4">
          <p className="text-steel text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] font-semibold mb-1">
            Drafts
          </p>
          <p className="text-white text-2xl font-[family-name:var(--font-heading)] font-bold">
            {drafts.length}
          </p>
        </div>
        <div className="border border-card-border bg-card px-5 py-4">
          <p className="text-steel text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] font-semibold mb-1">
            Email list
          </p>
          <p className="text-white text-2xl font-[family-name:var(--font-heading)] font-bold">
            {subscriberCount}
          </p>
          {subscriberCount === 0 && (
            <p className="text-amber-400/90 text-[10px] uppercase tracking-widest mt-2 leading-relaxed">
              Empty. Readers subscribe from your public blog.
            </p>
          )}
        </div>
      </div>

      {subscriberCount === 0 && (
        <div className="border border-amber-400/30 bg-card p-4">
          <p className="text-amber-400 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] font-semibold mb-2">
            No email list yet
          </p>
          <p className="text-muted text-sm leading-relaxed max-w-3xl">
            Notify does nothing at zero. Readers join the list themselves from
            the subscribe form at the bottom of your public blog, and the only
            other way onto it is that form. Send people to the blog and the list
            builds; every email you send from here carries an unsubscribe link
            back out.
          </p>
          {tenantSlug && (
            <a
              href={`/blog/${tenantSlug}`}
              target="_blank"
              rel="noreferrer"
              className="mt-3 inline-block text-[10px] uppercase tracking-widest text-steel hover:underline"
            >
              Open your public blog
            </a>
          )}
        </div>
      )}

      {/* Social API status */}
      <div className="border border-card-border bg-card p-4">
        <p className="text-steel text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] font-semibold mb-3">
          Distribution Channels
        </p>
        <div className="flex flex-wrap gap-4 text-xs">
          <span className="flex items-center gap-1.5">
            <span className={`w-2 h-2 rounded-full ${socialConfig.twitter ? "bg-green-400" : "bg-card-border"}`} />
            <span className="text-muted">X/Twitter</span>
            {/* A button, never a next/link: Next prefetches Link hrefs, so a
                Link pointed at this route ran the OAuth start handler on page
                render. That handler mints and sets the state, tenant and PKCE
                cookies, so a stray prefetch also rotated the state cookie out
                from under a flow the producer had already started. Beginning
                OAuth is an action, not a destination. */}
            {!socialConfig.twitter && (
              <button
                type="button"
                onClick={() => {
                  window.location.href = "/api/admin/integrations/mcp/x/oauth/start";
                }}
                className="text-steel underline underline-offset-2 hover:text-white"
              >
                Connect X
              </button>
            )}
          </span>
          <span className="flex items-center gap-1.5">
            <span className={`w-2 h-2 rounded-full ${socialConfig.linkedin ? "bg-green-400" : "bg-card-border"}`} />
            <span className="text-muted">LinkedIn</span>
            {!socialConfig.linkedin && <span className="text-card-border">(not configured)</span>}
          </span>
          <span className="flex items-center gap-1.5">
            <span className={`w-2 h-2 rounded-full ${socialConfig.instagram ? "bg-green-400" : "bg-card-border"}`} />
            <span className="text-muted">Instagram</span>
            {!socialConfig.instagram && <span className="text-card-border">(not configured)</span>}
          </span>
          <span className="flex items-center gap-1.5">
            <span
              className={`w-2 h-2 rounded-full ${
                subscriberCount > 0 ? "bg-green-400" : "bg-amber-400"
              }`}
            />
            <span className="text-muted">
              Email ({subscriberCount === 0 ? "no list yet" : `${subscriberCount} subs`})
            </span>
          </span>
        </div>
      </div>

      {latestTwitterPosts.length > 0 && (
        <div className="border border-card-border bg-card px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-steel text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] font-semibold">
                X Batch
              </p>
              <p className="text-muted text-xs truncate">
                {latestTwitterPosts.map((post) => post.title).join(" | ")}
              </p>
            </div>
            <ActionButton
              actionKey="twitter-bulk-latest"
              label="Post newest 4 to X"
              onClick={() => postLatestFourToTwitter(latestTwitterPosts)}
              disabled={!socialConfig.twitter || !latestTwitterBatchReady}
              disableWhenSent
            />
          </div>
        </div>
      )}

      {/* Drafts */}
      {drafts.length > 0 && (
        <div>
          <h2 className="text-steel text-xs uppercase tracking-[0.2em] font-[family-name:var(--font-heading)] font-semibold mb-4 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-amber-400" />
            Drafts Awaiting Review
          </h2>
          <div className="space-y-3">
            {drafts.map((post) => (
              <div
                key={post.slug}
                className="border border-card-border bg-card p-5"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-amber-400 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] font-semibold">
                        Draft
                      </span>
                      <span className="text-card-border">|</span>
                      <span className="text-muted text-[10px] uppercase tracking-widest">
                        {post.category}
                      </span>
                      {post.interactive && (
                        <>
                          <span className="text-card-border">|</span>
                          <span className="text-blue-400 text-[10px] uppercase tracking-widest">
                            Interactive
                          </span>
                        </>
                      )}
                    </div>
                    <h3 className="text-white font-[family-name:var(--font-heading)] font-bold text-lg uppercase">
                      {post.title}
                    </h3>
                    <p className="text-muted text-sm mt-1 line-clamp-2">
                      {post.excerpt}
                    </p>
                    <p className="text-muted text-[10px] mt-2">{post.date}</p>
                  </div>
                  <div className="flex flex-col gap-2 shrink-0">
                    {readinessBadge(post)}
                    {post.hasDistributionKit && (
                      <span className="text-green-400 text-[10px] uppercase tracking-widest">
                        Kit ready
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => deletePost(post)}
                      disabled={deletingSlug === post.slug}
                      className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-red-400 hover:text-red-300 transition-colors disabled:opacity-40"
                    >
                      {deletingSlug === post.slug ? "Deleting..." : "Delete"}
                    </button>
                  </div>
                </div>
                {(() => {
                  // Drop "published" from the draft hint: it is circular here
                  // (the whole section is drafts awaiting publish, and the
                  // Publish button is right below). Keep the real prep items.
                  const prep =
                    post.readiness?.missing.filter((m) => m !== "published") ??
                    [];
                  return prep.length > 0 ? (
                    <p className="text-muted text-[10px] mt-2 uppercase tracking-widest">
                      Before publish: {prep.join(" · ")}
                    </p>
                  ) : null;
                })()}
                <div className="flex flex-wrap items-center gap-3 mt-3 border-t border-card-border pt-3">
                  <a
                    href={`/app/blog/preview/${post.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] font-semibold px-3 py-1.5 border border-card-border hover:border-steel/40 hover:text-steel transition-colors text-muted"
                  >
                    Preview
                  </a>
                  <button
                    onClick={() => setEditing(editableFrom(post))}
                    className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] font-semibold px-3 py-1.5 border border-card-border hover:border-steel/40 hover:text-steel transition-colors text-muted"
                  >
                    Edit
                  </button>
                  <ActionButton
                    actionKey={`publish-${post.slug}`}
                    label="Publish to site"
                    onClick={() => publishPost(post)}
                  />
                  <span className="text-muted text-[10px] uppercase tracking-widest">
                    Goes live instantly. No commit needed.
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Published posts */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="text-steel text-xs uppercase tracking-[0.2em] font-[family-name:var(--font-heading)] font-semibold flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-green-400" />
            Published · Dist ready {readyCount} · partial {partialCount} · blocked{" "}
            {blockedCount}
          </h2>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["all", "All"],
                ["ready", "Ready"],
                ["partial", "Partial"],
                ["blocked", "Blocked"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setReadinessFilter(value)}
                className={`text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] px-3 py-1.5 border transition-colors ${
                  readinessFilter === value
                    ? "border-steel text-steel"
                    : "border-card-border text-muted hover:border-steel/40 hover:text-steel"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-3">
          {published.map((post) => (
            <div
              key={post.slug}
              className="border border-card-border bg-card p-5"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span className="text-muted text-[10px] uppercase tracking-widest">
                      {post.category}
                    </span>
                    {post.interactive && (
                      <>
                        <span className="text-card-border">|</span>
                        <span className="text-blue-400 text-[10px] uppercase tracking-widest">
                          Interactive
                        </span>
                      </>
                    )}
                    <span className="text-card-border">|</span>
                    <span className="text-muted text-[10px] uppercase tracking-widest">
                      {post.date}
                    </span>
                    {readinessBadge(post)}
                    {post.publishedViaOverride && (
                      <>
                        <span className="text-card-border">|</span>
                        <span className="text-amber-400 text-[10px] uppercase tracking-widest">
                          Admin-published
                        </span>
                      </>
                    )}
                  </div>
                  <h3 className="text-white font-[family-name:var(--font-heading)] font-bold uppercase">
                    {post.title}
                  </h3>
                  {post.readiness && post.readiness.missing.length > 0 && (
                    <p className="text-muted text-[10px] mt-1.5 uppercase tracking-widest">
                      Missing: {post.readiness.missing.join(" · ")}
                    </p>
                  )}
                </div>
              </div>

              {/* Actions: social first; email only when a list exists */}
              <div className="flex flex-wrap gap-3 mt-4 pt-3 border-t border-card-border">
                {post.hasDistributionKit && (
                  <>
                    <ActionButton
                      actionKey={`twitter-${post.slug}`}
                      label="Post to X"
                      onClick={() => postToSocial(post.slug, "twitter", post)}
                      disabled={!socialConfig.twitter}
                      disableWhenSent
                    />
                    <ActionButton
                      actionKey={`linkedin-${post.slug}`}
                      label="Post to LinkedIn"
                      onClick={() => postToSocial(post.slug, "linkedin", post)}
                      disabled={!socialConfig.linkedin}
                    />
                    <div className="flex items-center gap-2">
                      {!post.interactive && (
                        <input aria-label="Image URL for Instagram"
                          type="text"
                          placeholder="Image URL for Instagram"
                          value={igImageUrls[post.slug] || ""}
                          onChange={(e) =>
                            setIgImageUrls((prev) => ({
                              ...prev,
                              [post.slug]: e.target.value,
                            }))
                          }
                          className="text-[10px] px-2 py-1.5 border border-card-border bg-card text-steel placeholder:text-muted w-48 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel/40"
                        />
                      )}
                      <ActionButton
                        actionKey={`instagram-${post.slug}`}
                        label={post.interactive ? "Post to Instagram (auto)" : "Post to Instagram"}
                        onClick={() => postToSocial(post.slug, "instagram", post)}
                        disabled={!socialConfig.instagram}
                      />
                    </div>
                  </>
                )}

                {subscriberCount > 0 ? (
                  <ActionButton
                    actionKey={`notify-${post.slug}`}
                    label={`Email ${subscriberCount} subs`}
                    onClick={() => notifySubscribers(post.slug)}
                  />
                ) : (
                  <span
                    className="text-muted text-[10px] uppercase tracking-widest self-center"
                    title="Subscribe forms on /blog and every post build this list"
                  >
                    Email offline (0 subs)
                  </span>
                )}

                {!post.hasDistributionKit && (
                  <span className="text-muted text-[10px] uppercase tracking-widest self-center">
                    No distribution kit
                  </span>
                )}

                {post.hasDistributionKit && distributionKits[post.slug] && (
                  <button
                    onClick={() => toggleKit(post.slug)}
                    className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] font-semibold px-3 py-1.5 border border-card-border hover:border-steel/40 hover:text-steel transition-colors text-muted"
                  >
                    {expandedKits[post.slug] ? "Hide Copy Kit" : "Copy Kit"}
                  </button>
                )}

                {/* The public post page. This used to point at /blog/<slug>,
                    which no route served, so View opened a 404 on every
                    published post. blogPostPath is the shared builder, and it
                    carries the workspace because two tenants can publish the
                    same slug. */}
                {tenantSlug && (
                  <a
                    href={blogPostPath(tenantSlug, post.slug)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-muted hover:text-steel transition-colors self-center ml-auto"
                  >
                    View &rarr;
                  </a>
                )}
                {post.publishedViaOverride ? (
                  <span className="self-center">
                    <ActionButton
                      actionKey={`unpublish-${post.slug}`}
                      label="Unpublish"
                      onClick={() => unpublishPost(post)}
                    />
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => deletePost(post)}
                    disabled={deletingSlug === post.slug}
                    className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-red-400 hover:text-red-300 transition-colors self-center disabled:opacity-40"
                  >
                    {deletingSlug === post.slug ? "Deleting..." : "Delete"}
                  </button>
                )}
              </div>

              {/* Distribution Kit - Copy-ready content */}
              {expandedKits[post.slug] && distributionKits[post.slug] && (
                <DistributionKitPanel
                  slug={post.slug}
                  tenantSlug={tenantSlug}
                  kit={distributionKits[post.slug]}
                  copiedKey={copiedKey}
                  onCopy={copyToClipboard}
                />
              )}
            </div>
          ))}
        </div>
      </div>
      {ConfirmDialogEl}
      {writingNew && (
        <BlogPostEditor
          tenantSlug={tenantSlug}
          onClose={() => setWritingNew(false)}
        />
      )}
      {editing && (
        <BlogPostEditor
          post={editing}
          tenantSlug={tenantSlug}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function CopyButton({
  copyKey,
  copiedKey,
  onCopy,
  text,
  label,
}: {
  copyKey: string;
  copiedKey: string | null;
  onCopy: (key: string, text: string) => void;
  text: string;
  label?: string;
}) {
  const isCopied = copiedKey === copyKey;
  return (
    <button
      onClick={() => onCopy(copyKey, text)}
      className={`text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] font-semibold px-2.5 py-1 border transition-colors shrink-0 ${
        isCopied
          ? "border-green-400/40 text-green-400"
          : "border-card-border hover:border-steel/40 text-muted hover:text-steel"
      }`}
    >
      {isCopied ? "Copied" : label || "Copy"}
    </button>
  );
}

function DistributionKitPanel({
  slug,
  tenantSlug,
  kit,
  copiedKey,
  onCopy,
}: {
  slug: string;
  /** Workspace slug, for the canonical post URL. Null hides the link check. */
  tenantSlug?: string | null;
  kit: DistributionKitData;
  copiedKey: string | null;
  onCopy: (key: string, text: string) => void;
}) {
  return (
    <div className="mt-4 pt-4 border-t border-card-border space-y-4">
      <p className="text-steel text-[10px] uppercase tracking-[0.2em] font-[family-name:var(--font-heading)] font-semibold">
        Ready to Post
      </p>

      {/* LinkedIn */}
      {kit.linkedin && (
        <div className="border border-card-border bg-card p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] font-semibold text-[#0A66C2]">
              LinkedIn
            </span>
            <CopyButton
              copyKey={`linkedin-copy-${slug}`}
              copiedKey={copiedKey}
              onCopy={onCopy}
              text={kit.linkedin}
            />
          </div>
          <p className="text-muted text-xs leading-relaxed whitespace-pre-wrap">
            {kit.linkedin}
          </p>
        </div>
      )}

      {/* X / Twitter */}
      {kit.twitter && kit.twitter.length > 0 && (
        <div className="border border-card-border bg-card p-4">
          <span className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] font-semibold text-white mb-3 block">
            X / Twitter
          </span>
          <div className="space-y-3">
            {kit.twitter.map((option, i) => {
              // Outbound posting is provider-gated, so the clipboard IS the
              // publishing path here. Copying the raw option hands the producer
              // text X will refuse when it runs long, and copy drafted before
              // the slug was final can carry no link to the post at all.
              // prepareBlogTweetForPosting is the same fitting the donor runs
              // before it posts; the difference is only where it lands.
              // SITE_URL, not window.location.origin: this component is
              // server-rendered too, and the copy is going to X, where the
              // canonical production host is the only correct one anyway.
              const canonicalUrl = tenantSlug
                ? blogPostUrl(SITE_URL, tenantSlug, slug)
                : null;
              const prepared = canonicalUrl
                ? prepareBlogTweetForPosting(option, canonicalUrl)
                : null;
              const adjusted = Boolean(prepared && prepared.text !== option);
              const copyText = prepared && adjusted ? prepared.text : option;
              return (
                <div
                  key={i}
                  className="flex gap-3 items-start border-b border-card-border/50 pb-3 last:border-0 last:pb-0"
                >
                  <div className="flex-1 min-w-0">
                    <span className="text-muted text-[10px] uppercase tracking-widest block mb-1">
                      Option {i + 1}
                      {option.length <= 280 && (
                        <span className="text-card-border ml-2">{option.length}/280</span>
                      )}
                      {option.length > 280 && (
                        <span className="text-red-400 ml-2">{option.length}/280</span>
                      )}
                    </span>
                    <p className="text-muted text-xs leading-relaxed whitespace-pre-wrap">
                      {option}
                    </p>
                    {adjusted && prepared && (
                      <p className="text-chrome text-[10px] mt-2 leading-relaxed">
                        Copies as {prepared.length}/280 with the post link:{" "}
                        <span className="text-muted">{prepared.text}</span>
                      </p>
                    )}
                  </div>
                  <CopyButton
                    copyKey={`twitter-copy-${slug}-${i}`}
                    copiedKey={copiedKey}
                    onCopy={onCopy}
                    text={copyText}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Instagram */}
      {kit.instagram && (
        <div className="border border-card-border bg-card p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] font-semibold text-[#E1306C]">
              Instagram Caption
            </span>
            <CopyButton
              copyKey={`ig-copy-${slug}`}
              copiedKey={copiedKey}
              onCopy={onCopy}
              text={kit.instagram}
            />
          </div>
          <p className="text-muted text-xs leading-relaxed whitespace-pre-wrap">
            {kit.instagram}
          </p>
        </div>
      )}

      {!kit.linkedin && !kit.twitter && !kit.instagram && (
        <p className="text-muted text-xs">
          Distribution kit exists but has no social content parsed.
        </p>
      )}
    </div>
  );
}
