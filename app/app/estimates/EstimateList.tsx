"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AdminPaperHeader, AdminPaperPage } from "@/components/admin/AdminPaper";
import { formatAdminDate } from "@/lib/dates";
import { dollarsToCents, formatCents, sumCents } from "@/lib/money";
import {
  ESTIMATE_STATUSES,
  OPEN_ESTIMATE_STATUSES,
  clientReplyLabel,
  clientReplyTone,
  estimateStatusBadgeClasses,
  estimateStatusLabel,
  hasUnreadClientReply,
  type ClientReplyTone,
} from "@/lib/estimate-status";
import { EmptyState } from "@/components/app/EmptyState";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";
import { isExampleRecordId } from "@/lib/example-project";

type EstimateRow = {
  id: string;
  estimateNumber: string;
  title: string;
  status: string;
  total: number;
  updatedAt: string;
  contact: { id: string; name: string; company: string | null } | null;
  clientRespondedAt: string | null;
  responseAcknowledged: boolean;
};

// Every status the Prisma enum can hold gets a pill, so no row is reachable
// only by scanning "All" and reading a raw enum. A pill renders when its status
// has rows or when it is the active filter: a permanent "Declined 0" pill would
// be a zero-value tile and a filter that leads nowhere.
//
// REPLIED is not a status, and that is the point. A client who approves or asks
// for a revision moves the estimate; a client who leaves a comment does not, so
// their question sat in a row reading "Sent", identical to one nobody had
// opened, and the only place in the product that ever mentioned it was the
// banner inside that one estimate. This pill is the doorbell for the
// acknowledge-response route that was already built.
const REPLIED = "Replied";
const FILTER_TABS = ["All", REPLIED, ...ESTIMATE_STATUSES] as const;

// Reply accents on the dark list. The paper builder maps the same three tones
// to its own palette; see ESTIMATE_STATUS_BADGE_CLASSES for the precedent.
const REPLY_TONE_CLASSES: Record<ClientReplyTone, string> = {
  positive: "text-green-400",
  attention: "text-amber-400",
  neutral: "text-blue-400",
};

export default function EstimateList() {
  const router = useRouter();
  const [estimates, setEstimates] = useState<EstimateRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string>("All");
  const [duplicating, setDuplicating] = useState<string | null>(null);
  // A failed load used to become an empty list, which rendered the new-user
  // "No estimates yet." welcome over a workspace full of bids.
  const [loadError, setLoadError] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [query, setQuery] = useState("");

  // No state is set before the first await, so the mount effect can call it.
  const loadEstimates = useCallback(async () => {
    try {
      const r = await fetch("/api/estimates");
      if (!r.ok) throw new Error(`GET /api/estimates ${r.status}`);
      const data = await r.json();
      setEstimates(Array.isArray(data) ? data : []);
      setLoadError(false);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
      setReloading(false);
    }
  }, []);

  useEffect(() => {
    // Loading on mount is the point of this effect; the state it sets lands
    // after the fetch, as in EstimateSearch's catalog load.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
    void loadEstimates();
  }, [loadEstimates]);

  const q = query.trim().toLowerCase();
  const matchesQuery = (e: EstimateRow) =>
    !q ||
    e.estimateNumber.toLowerCase().includes(q) ||
    e.title.toLowerCase().includes(q) ||
    (e.contact?.name.toLowerCase().includes(q) ?? false) ||
    (e.contact?.company?.toLowerCase().includes(q) ?? false);
  const statusFiltered =
    filter === "All"
      ? estimates
      : filter === REPLIED
        ? estimates.filter(hasUnreadClientReply)
        : estimates.filter((e) => e.status === filter);
  const filtered = statusFiltered.filter(matchesQuery);

  const statusCounts = estimates.reduce<Record<string, number>>((acc, e) => {
    acc[e.status] = (acc[e.status] ?? 0) + 1;
    return acc;
  }, {});
  statusCounts[REPLIED] = estimates.filter(hasUnreadClientReply).length;

  // Pipeline is work that can still close. ACCEPTED and APPROVED are already
  // won, EXPIRED, DECLINED and ARCHIVED are dead. The guided example's own
  // estimate is fixture money, not pipeline, so it is dropped here the same
  // way every other money aggregate drops it; the table below keeps the row
  // and tags it.
  const pipelineCents = sumCents(
    estimates
      .filter((e) => OPEN_ESTIMATE_STATUSES.has(e.status) && !isExampleRecordId(e.id))
      .map((e) => dollarsToCents(e.total)),
  );

  // The list payload carries donor-shape dollars (lib/estimate-dollars.ts).
  // Convert once at the display boundary so a half-dollar total prints
  // $37,342.50 instead of dropping the trailing zero to $37,342.5.
  function formatCurrency(dollars: number) {
    return formatCents(dollarsToCents(dollars));
  }

  function formatDate(iso: string) {
    return formatAdminDate(iso);
  }

  async function handleDuplicate(e: React.MouseEvent, estId: string) {
    e.stopPropagation();
    setDuplicating(estId);
    try {
      const res = await fetch(`/api/estimates/${estId}/duplicate`, { method: "POST" });
      if (res.ok) {
        const copy = (await res.json().catch(() => null)) as {
          id?: string;
          estimateNumber?: string;
        } | null;
        if (copy?.id) {
          const copyId = copy.id;
          toast.success(`Copy created as ${copy.estimateNumber ?? "a new estimate"}.`, {
            action: { label: "Open", onClick: () => router.push(`/app/estimates/${copyId}`) },
          });
        }
        const refreshRes = await fetch("/api/estimates");
        if (refreshRes.ok) {
          const refreshed = await refreshRes.json();
          setEstimates(Array.isArray(refreshed) ? refreshed : []);
        } else {
          // This used to fall back to [], so a duplicate that worked could
          // empty the entire list on screen. Keep what is displayed.
          toast.error("The copy was made. This list could not be refreshed, so reload to see it.");
        }
      } else {
        toast.error("The estimate could not be duplicated. Try again.");
      }
    } catch {
      toast.error("Could not reach the server. The estimate was not duplicated.");
    }
    setDuplicating(null);
  }

  return (
    <AdminPaperPage>
      <AdminPaperHeader
        title="Estimates"
        meta={`${estimates.length} total · Pipeline: ${formatCents(pipelineCents)}`}
        action={
          <Link
            href="/app/estimates/new"
            className="text-[10px] uppercase tracking-widest bg-steel text-black px-3 py-1.5 rounded hover:bg-white transition-colors"
          >
            + New Estimate
          </Link>
        }
      />

      {/* Status filter pills */}
      <div className="flex flex-wrap gap-2">
        {FILTER_TABS.filter(
          (tab) => tab === "All" || (statusCounts[tab] ?? 0) > 0 || filter === tab,
        ).map((tab) => (
          <button
            key={tab}
            onClick={() => setFilter(tab)}
            className={`text-[10px] uppercase tracking-widest px-3 py-1 rounded transition-colors ${
              filter === tab
                ? "bg-steel/20 text-white"
                : "text-muted hover:text-white hover:bg-white/5"
            }`}
          >
            {tab === "All" || tab === REPLIED ? tab : estimateStatusLabel(tab)}
            {tab !== "All" && (
              <span
                className={`ml-1.5 ${
                  tab === REPLIED && (statusCounts[REPLIED] ?? 0) > 0
                    ? "text-blue-400"
                    : "text-chrome"
                }`}
              >
                {statusCounts[tab] ?? 0}
              </span>
            )}
          </button>
        ))}
      </div>

      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search by number, title or client"
        aria-label="Search estimates"
        className="w-full sm:w-80 bg-card border border-card-border rounded px-3 py-1.5 text-xs text-white placeholder:text-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
      />

      {loadError ? (
        <LoadFailureNotice
          what="your estimates"
          retrying={reloading}
          onRetry={() => {
            setReloading(true);
            void loadEstimates();
          }}
          className="my-8"
        />
      ) : loading ? (
        <div className="text-muted text-sm py-12 text-center">Loading estimates...</div>
      ) : filtered.length === 0 ? (
        q ? (
          <div className="text-muted text-sm py-12 text-center">
            No estimates match &ldquo;{query.trim()}&rdquo;.
          </div>
        ) : filter === "All" ? (
          <div className="py-12">
            <EmptyState
              title="No estimates yet."
              detail="An estimate is the priced version of a job: line items pulled from the rate card, totalled, numbered, and sent to the client. Start one with New Estimate above, then track it here as it moves from draft to sent to approved."
              action={{ label: "New estimate", href: "/app/estimates/new" }}
              secondary={{ label: "Rate card", href: "/app/estimates/rate-card" }}
            />
          </div>
        ) : (
          <div className="text-muted text-sm py-12 text-center">
            {filter === REPLIED
              ? "No unread client replies. A reply lands here when a client approves, asks for a revision, or leaves a comment on an estimate you sent, and it clears once you mark it as read."
              : `No ${estimateStatusLabel(filter).toLowerCase()} estimates.`}
          </div>
        )
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-card-border text-[10px] uppercase tracking-widest text-muted">
                <th scope="col" className="py-2 px-3 font-normal">Number</th>
                <th scope="col" className="py-2 px-3 font-normal">Title / Client</th>
                <th scope="col" className="py-2 px-3 font-normal text-right">Total</th>
                <th scope="col" className="py-2 px-3 font-normal">Status</th>
                <th scope="col" className="py-2 px-3 font-normal text-right">Last edited</th>
                <th scope="col" className="py-2 px-1 w-8 font-normal"></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((est) => (
                <tr
                  key={est.id}
                  onClick={() => router.push(`/app/estimates/${est.id}`)}
                  className="border-b border-card-border hover:bg-white/5 cursor-pointer transition-colors"
                >
                  <td className="py-3 px-3 text-xs text-chrome font-mono">
                    {est.estimateNumber}
                  </td>
                  <td className="py-3 px-3">
                    {/* A real link, so the row is reachable by Tab, opens on
                        Enter, and Cmd-click opens a new tab. The row click
                        stays for the mouse. */}
                    <Link
                      href={`/app/estimates/${est.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="text-xs text-white hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 rounded-sm"
                    >
                      {est.title}
                    </Link>
                    <ExampleRecordTag recordId={est.id} />
                    {est.contact && (
                      <div className="text-[10px] text-muted">
                        {est.contact.name}
                        {est.contact.company ? ` · ${est.contact.company}` : ""}
                      </div>
                    )}
                    {hasUnreadClientReply(est) && (
                      <div
                        className={`mt-1 text-[10px] uppercase tracking-widest ${
                          REPLY_TONE_CLASSES[clientReplyTone(est.status)]
                        }`}
                      >
                        {clientReplyLabel(est.status)}
                        {est.clientRespondedAt
                          ? ` · ${formatDate(est.clientRespondedAt)}`
                          : ""}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-3 text-xs text-white text-right font-mono">
                    {formatCurrency(est.total)}
                  </td>
                  <td className="py-3 px-3">
                    <span
                      className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded ${estimateStatusBadgeClasses(
                        est.status,
                      )}`}
                    >
                      {estimateStatusLabel(est.status)}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-[10px] text-muted text-right">
                    {formatDate(est.updatedAt)}
                  </td>
                  <td className="py-3 px-1">
                    <button
                      onClick={(e) => handleDuplicate(e, est.id)}
                      disabled={duplicating === est.id}
                      title="Duplicate estimate"
                      aria-label="Duplicate estimate"
                      className="text-muted hover:text-white transition-colors disabled:opacity-50 p-1"
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="w-3.5 h-3.5">
                        <path d="M15.75 17.25v3.375c0 .621-.504 1.125-1.125 1.125h-9.75a1.125 1.125 0 01-1.125-1.125V7.875c0-.621.504-1.125 1.125-1.125H6.75a9.06 9.06 0 011.5.124m7.5 10.376h3.375c.621 0 1.125-.504 1.125-1.125V11.25c0-4.46-3.243-8.161-7.5-8.876a9.06 9.06 0 00-1.5-.124H9.375c-.621 0-1.125.504-1.125 1.125v3.5m7.5 10.375H9.375a1.125 1.125 0 01-1.125-1.125v-9.25m0 0a2.625 2.625 0 115.25 0H8.25z" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminPaperPage>
  );
}
