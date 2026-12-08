/**
 * External links on the Production Book: where this job's assets live in
 * other tools (a Shade drive, a Frame.io project). Partners create them
 * through the REST API (POST /api/v1/projects/{id}/links); the Book lists
 * them so the crew can jump straight to the footage. Read-only here.
 *
 * Renders nothing when the job has no links.
 */

export interface BookExternalLink {
  id: string;
  provider: string;
  label: string | null;
  url: string;
  /** The deliverable the link is for, when it is for one. */
  deliverableTitle: string | null;
  createdVia: string;
}

export default function ExternalLinksPanel({ links }: { links: BookExternalLink[] }) {
  if (links.length === 0) return null;
  return (
    <section aria-labelledby="book-external-links" className="border-t border-card-border py-5">
      <h2 id="book-external-links" className="text-sm font-medium text-steel">
        Linked assets
      </h2>
      <p className="mt-1 text-sm text-chrome">Where this job&apos;s files live in other tools.</p>
      <ul className="mt-3 divide-y divide-card-border/50">
        {links.map((link) => (
          <li key={link.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
            {/^https?:\/\//i.test(link.url) ? (
              <a
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-0 break-words text-sm text-steel underline underline-offset-4 hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-steel"
              >
                {link.label ?? link.url}
              </a>
            ) : (
              <span className="min-w-0 break-words text-sm text-steel">{link.label ?? link.url}</span>
            )}
            <span className="shrink-0 text-xs text-chrome">
              {link.provider}
              {link.deliverableTitle ? ` · ${link.deliverableTitle}` : ""}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
