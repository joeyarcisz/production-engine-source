import Link from "next/link";

export const LIST_PAGE_SIZE = 50;

export function clampPage(raw: string | undefined, totalPages: number): number {
  const parsed = Number.parseInt(raw ?? "1", 10);
  if (Number.isNaN(parsed) || parsed < 1) return 1;
  if (totalPages > 0 && parsed > totalPages) return totalPages;
  return parsed;
}

export function pageCount(
  total: number,
  pageSize: number = LIST_PAGE_SIZE,
): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

export function listPageHref(
  basePath: string,
  params: Record<string, string | undefined>,
  page: number,
  pageParam: string = "page",
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  if (page > 1) search.set(pageParam, String(page));
  const query = search.toString();
  return query ? `${basePath}?${query}` : basePath;
}

export default function ListPager({
  basePath,
  params = {},
  page,
  totalPages,
  total,
  pageSize = LIST_PAGE_SIZE,
  pageParam = "page",
}: {
  basePath: string;
  params?: Record<string, string | undefined>;
  page: number;
  totalPages: number;
  total: number;
  pageSize?: number;
  pageParam?: string;
}) {
  if (totalPages <= 1) return null;

  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);

  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-card-border pt-4">
      <p className="text-xs text-muted tabular-nums">
        Showing {first} to {last} of {total}
      </p>
      <div className="flex gap-2">
        <PagerLink
          href={listPageHref(basePath, params, page - 1, pageParam)}
          label="Previous"
          disabled={page <= 1}
        />
        <PagerLink
          href={listPageHref(basePath, params, page + 1, pageParam)}
          label="Next"
          disabled={page >= totalPages}
        />
      </div>
    </div>
  );
}

function PagerLink({
  href,
  label,
  disabled,
}: {
  href: string;
  label: string;
  disabled: boolean;
}) {
  if (disabled) {
    return (
      <span className="rounded-sm border border-card-border/25 px-3 py-1.5 text-[10px] uppercase tracking-widest text-muted/40 font-[family-name:var(--font-heading)]">
        {label}
      </span>
    );
  }
  return (
    <Link
      href={href}
      className="rounded-sm border border-card-border/40 px-3 py-1.5 text-[10px] uppercase tracking-widest text-steel transition-colors hover:border-white/30 font-[family-name:var(--font-heading)]"
    >
      {label}
    </Link>
  );
}
