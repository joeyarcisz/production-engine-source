import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { resolveBlogTenant } from "@/lib/blog";
import { readBlogUnsubscribeToken } from "@/lib/blog-subscription";
import { UnsubscribeConfirm } from "./UnsubscribeConfirm";

/**
 * Where an unsubscribe link in a workspace's broadcast lands.
 *
 * Branded to the workspace, like the public blog it belongs to: the reader
 * subscribed to a customer's writing and Production Engine is not the sender
 * here. Same reasoning as app/blog/[tenant]/page.tsx.
 *
 * The page does not clear anything. A GET that unsubscribed would fire for
 * every mail scanner that follows links in a message, so this renders a button
 * and the POST behind it does the work.
 *
 * Never indexed. There is nothing here for a search engine, and a crawler
 * following one recipient's signed link into an indexable page would publish
 * that link.
 */
export const metadata: Metadata = {
  title: "Unsubscribe",
  robots: { index: false, follow: false },
};

export default async function UnsubscribePage({
  params,
  searchParams,
}: {
  params: Promise<{ tenant: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  const [{ tenant: tenantSlug }, query] = await Promise.all([
    params,
    searchParams,
  ]);
  const tenant = await resolveBlogTenant(tenantSlug);
  if (!tenant) notFound();

  const token = query.token?.trim() ?? "";
  // Verified before anything renders, so a bad link says so instead of showing
  // a button that cannot work.
  const valid = token ? readBlogUnsubscribeToken(tenant.id, token) !== null : false;

  return (
    <div className="min-h-screen bg-black text-steel font-[family-name:var(--font-body)] flex flex-col">
      <nav className="border-b border-card-border">
        <div className="max-w-3xl mx-auto px-6 py-4 flex items-center gap-3">
          {tenant.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={tenant.logoUrl}
              alt=""
              className="h-8 w-auto object-contain"
            />
          ) : null}
          <span className="font-[family-name:var(--font-heading)] font-bold text-sm tracking-[0.18em] uppercase">
            {tenant.companyName}
          </span>
        </div>
      </nav>

      <main
        id="main-content"
        className="flex-1 w-full max-w-3xl mx-auto px-6 py-12 sm:py-16"
      >
        <h1 className="font-[family-name:var(--font-heading)] text-2xl uppercase tracking-[0.18em] text-white">
          Unsubscribe
        </h1>

        {valid ? (
          <>
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted">
              This stops {tenant.companyName} emailing you when they publish a
              new post. It does not cancel anything else, and it does not remove
              you from their records.
            </p>
            <UnsubscribeConfirm
              tenantSlug={tenant.slug}
              token={token}
              companyName={tenant.companyName}
            />
          </>
        ) : (
          <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted">
            This unsubscribe link is not valid. It may have been broken by the
            mail client that opened it. Reply to the email you received and{" "}
            {tenant.companyName} can take you off the list directly.
          </p>
        )}
      </main>
    </div>
  );
}
