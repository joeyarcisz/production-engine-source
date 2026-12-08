import type { EstimatorShare } from "@prisma/client";
import type { Metadata } from "next";
import { after } from "next/server";
import { cache } from "react";
import { formatEstimateDollars } from "@/lib/estimate-money";
import { logError, logWarn } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{20,64}$/;

type SharePathKey = "minimum" | "right" | "premium";

/**
 * View shapes, not storage shapes. `share.payload` is untyped JSON written by
 * an AI generation path, so every field is read defensively into these types
 * BEFORE any JSX touches it. Casting the JSON to a storage type was the defect:
 * a missing `paths` key or a non-array `lineItems` threw a TypeError partway
 * through the streamed render, which truncates the HTML instead of producing an
 * error page, and the client shows a blank screen.
 */
type EstimateLineItemView = {
  name: string;
  category: string;
  rateType: string;
  unitRate: number;
  quantity: number;
  days: number;
  lineTotal: number;
  rateBasis: string;
};

type EstimatePathView = {
  summary: string;
  shootDays: number;
  crewShape: string;
  confidence: string;
  notIncluded: string[];
  whyTheseNumbers: string;
  lineItems: EstimateLineItemView[];
};

/** Pre-three-path payload; existing rows keep rendering forever. */
type SinglePathEstimateView = {
  kind: "single";
  title: string;
  projectType: string;
  market: string;
  shootDays: number;
  confidence: string;
  lineItems: EstimateLineItemView[];
  assumptions: string[];
  warnings: string[];
};

type ThreePathEstimateView = {
  kind: "three";
  title: string;
  projectType: string;
  market: string;
  recommendedPath: SharePathKey | null;
  recommendationReason: string;
  priceMovers: string[];
  paths: Record<SharePathKey, EstimatePathView>;
  assumptions: string[];
  warnings: string[];
  terms: string[];
};

type EstimateView = SinglePathEstimateView | ThreePathEstimateView;

const PATH_DISPLAY_ORDER: SharePathKey[] = ["right", "minimum", "premium"];
const PATH_STRIP_ORDER: SharePathKey[] = ["minimum", "right", "premium"];

const PATH_LABELS: Record<SharePathKey, string> = {
  minimum: "Minimum",
  right: "Right",
  premium: "Premium",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function readTextList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string");
}

function readNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function readLineItems(value: unknown): EstimateLineItemView[] {
  if (!Array.isArray(value)) return [];
  const items: EstimateLineItemView[] = [];
  for (const raw of value) {
    if (!isRecord(raw)) continue;
    items.push({
      name: readText(raw.name) || "Line item",
      category: readText(raw.category) || "OTHER",
      rateType: readText(raw.rateType),
      unitRate: readNumber(raw.unitRate, 0),
      quantity: readNumber(raw.quantity, 1),
      days: readNumber(raw.days, 1),
      lineTotal: readNumber(raw.lineTotal, 0),
      rateBasis: readText(raw.rateBasis),
    });
  }
  return items;
}

function readPathKey(value: unknown): SharePathKey | null {
  const key = readText(value);
  return key === "minimum" || key === "right" || key === "premium" ? key : null;
}

function readPath(value: unknown): EstimatePathView | null {
  if (!isRecord(value)) return null;
  const lineItems = readLineItems(value.lineItems);
  if (lineItems.length === 0) return null;
  return {
    summary: readText(value.summary),
    shootDays: readNumber(value.shootDays, 0),
    crewShape: readText(value.crewShape),
    confidence: readText(value.confidence),
    notIncluded: readTextList(value.notIncluded),
    whyTheseNumbers: readText(value.whyTheseNumbers),
    lineItems,
  };
}

function readEstimateView(payload: unknown): EstimateView | null {
  if (!isRecord(payload)) return null;

  // Route on the stored shape, not on `version`. A three-path row that lost its
  // version marker still has three paths, and sending it to the single-path
  // reader would find no top-level lineItems and render an empty estimate.
  if (isRecord(payload.paths)) {
    const storedPaths = payload.paths;
    const paths = {} as Record<SharePathKey, EstimatePathView>;
    for (const key of PATH_STRIP_ORDER) {
      const path = readPath(storedPaths[key]);
      if (!path) return null;
      paths[key] = path;
    }
    return {
      kind: "three",
      title: readText(payload.title) || "Shared estimate",
      projectType: readText(payload.projectType),
      market: readText(payload.market),
      recommendedPath: readPathKey(payload.recommendedPath),
      recommendationReason: readText(payload.recommendationReason),
      priceMovers: readTextList(payload.priceMovers),
      paths,
      assumptions: readTextList(payload.assumptions),
      warnings: readTextList(payload.warnings),
      terms: readTextList(payload.terms),
    };
  }

  const lineItems = readLineItems(payload.lineItems);
  if (lineItems.length === 0) return null;
  return {
    kind: "single",
    title: readText(payload.title) || "Shared estimate",
    projectType: readText(payload.projectType),
    market: readText(payload.market),
    shootDays: readNumber(payload.shootDays, 0),
    confidence: readText(payload.confidence),
    lineItems,
    assumptions: readTextList(payload.assumptions),
    warnings: readTextList(payload.warnings),
  };
}

type ShareLookup =
  | { status: "ok"; share: EstimatorShare }
  | { status: "missing" }
  | { status: "unavailable" };

/**
 * generateMetadata and the page body both await this one cache()d call, so the
 * memoized promise is shared. It used to let a Prisma failure escape as a
 * rejection: generateMetadata runs first, so the route died before the page had
 * any chance to render a fallback. Returning a status keeps both callers on a
 * rendering path, and the real error still reaches Vercel Logs.
 */
const getShare = cache(async (token: string): Promise<ShareLookup> => {
  if (!TOKEN_SHAPE.test(token)) return { status: "missing" };
  try {
    const share = await prisma.estimatorShare.findUnique({ where: { token } });
    return share ? { status: "ok", share } : { status: "missing" };
  } catch (error) {
    logError({ route: "/e/[token]", op: "getShare" }, error);
    return { status: "unavailable" };
  }
});

const fmt = formatEstimateDollars;

const humanize = (s: string) =>
  s.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

function grandTotal(items: EstimateLineItemView[]): number {
  return items.reduce((sum, li) => sum + li.lineTotal, 0);
}

function rateLabel(li: EstimateLineItemView): string {
  const basis = li.rateBasis.trim();
  const suffix = basis ? ` · ${basis}` : "";
  if (li.rateType.startsWith("PERCENT_OF_")) {
    const base = li.rateType.replace("PERCENT_OF_", "").replace(/_/g, " ");
    const resolvedBase =
      li.unitRate > 0
        ? ` (${fmt(Math.round(li.lineTotal / (li.unitRate / 100)))})`
        : "";
    return `${li.unitRate}% of ${base.toUpperCase()}${resolvedBase}${suffix}`;
  }
  const dimensions =
    li.days && li.days !== 1 ? `${li.quantity} × ${li.days}d` : `${li.quantity}`;
  if (!li.rateType) return `${dimensions}${suffix}`;
  return `${fmt(li.unitRate)} / ${li.rateType.toLowerCase()} · ${dimensions}${suffix}`;
}

function groupByCategory(
  items: EstimateLineItemView[],
): [string, EstimateLineItemView[]][] {
  const groups = new Map<string, EstimateLineItemView[]>();
  for (const li of items) {
    const arr = groups.get(li.category) ?? [];
    arr.push(li);
    groups.set(li.category, arr);
  }
  return Array.from(groups.entries());
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  const lookup = await getShare(token);
  const title =
    lookup.status === "ok"
      ? `${lookup.share.title} · Production Engine`
      : lookup.status === "missing"
        ? "Estimate not found · Production Engine"
        : "Shared estimate · Production Engine";
  return {
    title,
    robots: { index: false, follow: false },
    // Relative image URL is deliberate: metadataBase in app/layout.tsx resolves
    // it to the absolute production URL that social crawlers require.
    openGraph: {
      title,
      images: [{ url: `/e/${token}/opengraph-image`, width: 1200, height: 630 }],
    },
  };
}

export default async function SharedEstimatePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const lookup = await getShare(token);

  if (lookup.status === "missing") {
    return <NotFoundCard />;
  }

  if (lookup.status === "unavailable") {
    return <UnavailableCard />;
  }

  const { share } = lookup;

  if (share.expiresAt && share.expiresAt < new Date()) {
    return <ExpiredCard />;
  }

  // Read the whole payload before returning any JSX. Anything unreadable has to
  // fail here, where a card can still be swapped in, not partway through the
  // stream where the client is left with truncated HTML.
  const view = readEstimateView(share.payload);
  if (!view) {
    logWarn(
      { route: "/e/[token]", shareId: share.id },
      "stored estimate payload is not renderable",
    );
    return <UnreadableCard />;
  }

  // The view bump used to be a floating promise issued during render: nothing
  // awaited it, so the platform could tear the function down before the write
  // landed and its scheduling raced the streamed response. after() runs it once
  // the response is finished.
  after(async () => {
    try {
      await prisma.estimatorShare.update({
        where: { id: share.id },
        data: { viewCount: { increment: 1 } },
      });
    } catch (error) {
      logError({ route: "/e/[token]", op: "viewCount" }, error);
    }
  });

  return (
    <main className="min-h-screen text-white px-6 py-10 md:py-16">
      <div className="max-w-3xl mx-auto">
        <p className="mb-4 text-[10px] uppercase tracking-[0.25em] text-muted font-[family-name:var(--font-heading)]">
          SHARED ESTIMATE · SCOPED BY PRODUCTION ENGINE
        </p>

        {view.kind === "three" ? (
          <ThreePathEstimateCard view={view} />
        ) : (
          <SinglePathEstimateCard view={view} />
        )}

        <div className="mt-4 flex flex-col sm:flex-row gap-3">
          <a
            href="/estimator?from=share"
            className="rounded bg-steel px-4 py-3 text-center text-[10px] font-bold uppercase tracking-widest text-[#0A0A0A] transition-colors hover:bg-white font-[family-name:var(--font-heading)]"
          >
            Run your own brief
          </a>
          <a
            href="/request-access?from=estimate"
            className="rounded border border-card-border bg-card px-4 py-3 text-center text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-white font-[family-name:var(--font-heading)]"
          >
            Request a workspace
          </a>
        </div>
      </div>
    </main>
  );
}

function LineItemGroups({ items }: { items: EstimateLineItemView[] }) {
  const groups = groupByCategory(items);
  return (
    <div className="space-y-4">
      {groups.map(([category, groupItems]) => {
        const subtotal = groupItems.reduce((sum, li) => sum + li.lineTotal, 0);
        return (
          <div key={category}>
            <div className="flex items-center justify-between text-[10px] uppercase tracking-widest text-steel/80 font-[family-name:var(--font-heading)] mb-1.5">
              <span>{humanize(category)}</span>
              <span className="tabular-nums">{fmt(subtotal)}</span>
            </div>
            <div className="space-y-1.5">
              {groupItems.map((li, index) => (
                <div
                  key={index}
                  className="flex items-baseline justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <span className="text-white/90">{li.name}</span>
                    <span className="block text-[10px] text-muted">
                      {rateLabel(li)}
                    </span>
                  </div>
                  <span className="tabular-nums text-white shrink-0">
                    {fmt(li.lineTotal)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ProseList({
  heading,
  items,
  tone = "muted",
}: {
  heading: string;
  items: string[];
  tone?: "muted" | "warning";
}) {
  if (items.length === 0) return null;
  const headingClass =
    tone === "warning" ? "text-amber-500/80" : "text-muted";
  const itemClass =
    tone === "warning" ? "text-amber-200/70" : "text-muted";
  const marker = tone === "warning" ? "▲" : "▸";
  const markerClass = tone === "warning" ? "" : "text-steel/60";
  return (
    <div className="border-t border-card-border pt-3">
      <p
        className={`text-[10px] uppercase tracking-widest ${headingClass} font-[family-name:var(--font-heading)] mb-2`}
      >
        {heading}
      </p>
      <ul className="space-y-1">
        {items.map((item, index) => (
          <li key={index} className={`flex gap-2 text-[11px] ${itemClass}`}>
            <span className={`shrink-0 ${markerClass}`}>{marker}</span>
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Disclaimer() {
  return (
    <p className="text-[10px] text-muted/60 leading-relaxed border-t border-card-border pt-3">
      AI-generated estimate. Line totals are computed deterministically from
      the proposed items; review before sending to a client.
    </p>
  );
}

function SinglePathEstimateCard({ view }: { view: SinglePathEstimateView }) {
  return (
    <div className="bg-card border border-card-border rounded p-4 space-y-4">
      <div className="border-b border-card-border pb-3">
        <h1 className="text-base font-bold uppercase tracking-wide text-white font-[family-name:var(--font-heading)]">
          {view.title}
        </h1>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          {view.projectType && <span>{view.projectType}</span>}
          {view.market && <span>{view.market}</span>}
          {view.shootDays > 0 && (
            <span>
              {view.shootDays} shoot {view.shootDays === 1 ? "day" : "days"}
            </span>
          )}
          {view.confidence && <span>Confidence: {view.confidence}</span>}
        </div>
      </div>

      <LineItemGroups items={view.lineItems} />

      <div className="border-t border-card-border pt-3 flex items-center justify-between">
        <span className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          Total
        </span>
        <span className="text-lg font-bold tabular-nums text-steel font-[family-name:var(--font-heading)]">
          {fmt(grandTotal(view.lineItems))}
        </span>
      </div>

      <ProseList heading="Assumptions" items={view.assumptions} />
      <ProseList heading="Warnings" items={view.warnings} tone="warning" />
      <Disclaimer />
    </div>
  );
}

function ThreePathEstimateCard({ view }: { view: ThreePathEstimateView }) {
  return (
    <div className="bg-card border border-card-border rounded p-4 space-y-4">
      <div className="border-b border-card-border pb-3">
        <h1 className="text-base font-bold uppercase tracking-wide text-white font-[family-name:var(--font-heading)]">
          {view.title}
        </h1>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          {view.projectType && <span>{view.projectType}</span>}
          {view.market && <span>{view.market}</span>}
          <span>Three paths: Minimum · Right · Premium</span>
        </div>
      </div>

      {/* Comparison strip */}
      <div className="grid grid-cols-3 gap-2">
        {PATH_STRIP_ORDER.map((key) => {
          const path = view.paths[key];
          const recommended = key === view.recommendedPath;
          return (
            <div
              key={key}
              className={`rounded border p-2.5 ${
                recommended
                  ? "border-steel bg-white/5"
                  : "border-card-border bg-card"
              }`}
            >
              <span className="block text-[9px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                {PATH_LABELS[key]}
              </span>
              <span className="mt-0.5 block text-sm font-bold tabular-nums text-white">
                {fmt(grandTotal(path.lineItems))}
              </span>
              {recommended && (
                <span className="mt-1 inline-block text-[8px] uppercase tracking-[0.2em] text-steel">
                  Recommended
                </span>
              )}
            </div>
          );
        })}
      </div>
      {view.recommendationReason && (
        <p className="text-[11px] text-muted leading-relaxed">
          {view.recommendationReason}
        </p>
      )}

      {/* Full path sections, recommended-first */}
      {PATH_DISPLAY_ORDER.map((key) => {
        const path = view.paths[key];
        return (
          <section key={key} className="border-t border-card-border pt-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-xs font-bold uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
                {PATH_LABELS[key]}
                {key === view.recommendedPath && (
                  <span className="ml-2 text-[9px] font-normal tracking-[0.2em] text-steel">
                    Recommended
                  </span>
                )}
              </h2>
              <span className="text-sm font-bold tabular-nums text-steel font-[family-name:var(--font-heading)]">
                {fmt(grandTotal(path.lineItems))}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              {path.shootDays > 0 && (
                <span>
                  {path.shootDays} shoot {path.shootDays === 1 ? "day" : "days"}
                </span>
              )}
              {path.crewShape && <span>{path.crewShape}</span>}
              {path.confidence && <span>Confidence: {path.confidence}</span>}
            </div>
            {path.summary && (
              <p className="mt-2 text-[11px] text-muted leading-relaxed">
                {path.summary}
              </p>
            )}

            <div className="mt-3">
              <LineItemGroups items={path.lineItems} />
            </div>

            {path.whyTheseNumbers && (
              <p className="mt-3 text-[11px] text-muted leading-relaxed">
                {path.whyTheseNumbers}
              </p>
            )}
            {path.notIncluded.length > 0 && (
              <div className="mt-3">
                <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-1.5">
                  Not included in this path
                </p>
                <ul className="space-y-1">
                  {path.notIncluded.map((item, index) => (
                    <li key={index} className="flex gap-2 text-[11px] text-muted">
                      <span className="text-steel/60 shrink-0">▸</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        );
      })}

      <ProseList heading="What moves the price" items={view.priceMovers} />
      <ProseList heading="Terms" items={view.terms} />
      <ProseList heading="Assumptions" items={view.assumptions} />
      <ProseList heading="Warnings" items={view.warnings} tone="warning" />
      <Disclaimer />
    </div>
  );
}

function NotFoundCard() {
  return (
    <main className="min-h-screen text-white px-6 py-16 flex items-center justify-center">
      <div className="max-w-md w-full bg-card border border-card-border rounded p-8 text-center">
        <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          Estimate not found
        </p>
        <h1 className="mt-3 text-xl font-bold uppercase tracking-wide font-[family-name:var(--font-heading)]">
          This estimate link isn&apos;t valid
        </h1>
        <a
          href="/estimator?from=share"
          className="inline-block mt-6 text-xs uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
        >
          Run your own brief
        </a>
      </div>
    </main>
  );
}

/** Shown when the lookup itself failed. Never names the underlying fault. */
function UnavailableCard() {
  return (
    <main className="min-h-screen text-white px-6 py-16 flex items-center justify-center">
      <div className="max-w-md w-full bg-card border border-card-border rounded p-8 text-center">
        <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          Shared estimate
        </p>
        <h1 className="mt-3 text-xl font-bold uppercase tracking-wide font-[family-name:var(--font-heading)]">
          This estimate can&apos;t be loaded right now
        </h1>
        <p className="mt-3 text-xs text-muted leading-relaxed">
          Refresh in a moment. The link is still good.
        </p>
      </div>
    </main>
  );
}

/** Shown when the stored payload cannot be read into a renderable estimate. */
function UnreadableCard() {
  return (
    <main className="min-h-screen text-white px-6 py-16 flex items-center justify-center">
      <div className="max-w-md w-full bg-card border border-card-border rounded p-8 text-center">
        <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          Shared estimate
        </p>
        <h1 className="mt-3 text-xl font-bold uppercase tracking-wide font-[family-name:var(--font-heading)]">
          This estimate can&apos;t be displayed
        </h1>
        <p className="mt-3 text-xs text-muted leading-relaxed">
          Ask whoever sent this link to share the estimate again.
        </p>
      </div>
    </main>
  );
}

function ExpiredCard() {
  return (
    <main className="min-h-screen text-white px-6 py-16 flex items-center justify-center">
      <div className="max-w-md w-full bg-card border border-card-border rounded p-8 text-center">
        <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          Shared estimate
        </p>
        <h1 className="mt-3 text-xl font-bold uppercase tracking-wide font-[family-name:var(--font-heading)]">
          This estimate link has expired
        </h1>
        <a
          href="/estimator?from=share"
          className="inline-block mt-6 text-xs uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
        >
          Run your own brief
        </a>
      </div>
    </main>
  );
}
