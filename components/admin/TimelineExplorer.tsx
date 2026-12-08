"use client";

import { copyText } from "@/lib/clipboard";
import { useMemo, useState } from "react";

type CategoryKey =
  | "foundation"
  | "site"
  | "crm"
  | "rentals"
  | "scope"
  | "production"
  | "portal"
  | "finance"
  | "ai"
  | "multitenant"
  | "ux";

interface CategoryMeta {
  label: string;
  color: string;
}

interface TimelineEvent {
  date: string;
  cat: CategoryKey;
  title: string;
  detail: string;
}

const CATEGORIES: Record<CategoryKey, CategoryMeta> = {
  foundation: { label: "Foundation", color: "#4a5560" },
  site: { label: "Marketing Site", color: "#6b7a87" },
  crm: { label: "CRM", color: "#5b4a6b" },
  rentals: { label: "Rentals", color: "#8a6228" },
  scope: { label: "Scope / AI Est", color: "#96522a" },
  production: { label: "Production", color: "#2f6b7a" },
  portal: { label: "Client Portal", color: "#7a6690" },
  finance: { label: "Finance / QB", color: "#3b654d" },
  ai: { label: "AI / KB", color: "#7e2f2f" },
  multitenant: { label: "Platform", color: "#6b5138" },
  ux: { label: "UX / Visual", color: "#4d3f5e" },
};

const EVENTS: TimelineEvent[] = [
  { date: "2026-03-02", cat: "foundation", title: "Initial commit: Create Next App", detail: "Repo bootstrapped. The whole thing starts here." },
  { date: "2026-03-03", cat: "site", title: "Complete marketing site shipped", detail: "B&W theme, SVG icons, showreel embed, 156-item filterable rentals catalog, /scope instant estimate tool. Day one was a full site." },
  { date: "2026-03-03", cat: "site", title: "Discovery form + Start Here modal", detail: "Lead capture wired to Resend with auto-reply." },
  { date: "2026-03-03", cat: "rentals", title: "Interactive gear-list builder", detail: "Multi-item quote flow on rentals page." },
  { date: "2026-03-04", cat: "rentals", title: "Multi-day quote pricing", detail: "Rental date pickers with day-count math and market-rate audit." },
  { date: "2026-03-04", cat: "site", title: "4 portfolio pages + SEO pass", detail: "Client-ready, four brand case studies." },
  { date: "2026-03-05", cat: "crm", title: "CRM system live", detail: "Dashboard, activity tracking, email, discovery form integration." },
  { date: "2026-03-06", cat: "site", title: "Blog system + brand guidelines", detail: "Markdown blog with frontmatter, gray-matter parsing, brand-applied design." },
  { date: "2026-03-06", cat: "scope", title: "Interactive production scope calculator", detail: "Replaced static estimate with multi-step wizard on /scope." },
  { date: "2026-03-06", cat: "ux", title: "Positioned as production company (not solo)", detail: 'Voice rewrite. No personal photos. "The company" not "I".' },
  { date: "2026-03-06", cat: "ux", title: "Product naming unified", detail: "Brand naming locked." },
  { date: "2026-03-06", cat: "ux", title: "Em dashes removed from all client copy", detail: "Rule that still stands across every surface." },
  { date: "2026-03-07", cat: "scope", title: "Scope Wizard wired as live Scope Engine", detail: "Old calculator retired. Mobile bugs and reliability hardened same day." },
  { date: "2026-03-07", cat: "ux", title: "Site-wide doctor pass: 40 files, 60+ fixes", detail: "Comprehensive polish before going public." },
  { date: "2026-03-09", cat: "foundation", title: "Claude PR Assistant + Code Review GitHub Actions", detail: "CI/automation foundation. First merged PR." },
  { date: "2026-03-12", cat: "production", title: "Complete production management system", detail: "Projects, call sheets, shot lists, schedule. The admin core." },
  { date: "2026-03-13", cat: "production", title: "Document management system", detail: "Internal docs + project documents." },
  { date: "2026-03-16", cat: "rentals", title: "Rental System Phase 1: DB + admin + catalog", detail: "Migrated rentals from static to RentalItem Prisma model with admin CRUD." },
  { date: "2026-03-16", cat: "rentals", title: "Rental System Phase 2: quote submission", detail: "Full quote workflow end-to-end." },
  { date: "2026-03-16", cat: "rentals", title: "Rental System Phase 3: renter onboarding", detail: "Renter accounts and verified-renter pathway." },
  { date: "2026-03-16", cat: "finance", title: "QuickBooks Phase 4.1: OAuth connection", detail: "First wiring into the QB sync that now powers AP/AR." },
  { date: "2026-03-18", cat: "production", title: "Production overhaul Phase 1", detail: "Schema links, types, navigation, breadcrumbs, equipment rates, cross-linking." },
  { date: "2026-03-20", cat: "portal", title: "Client Portal Phase 1", detail: "Tokenized public client view." },
  { date: "2026-03-20", cat: "portal", title: "Client Portal Phase 2: two-way tasks + assets", detail: "Asset library, notifications, bidirectional task flow." },
  { date: "2026-03-20", cat: "portal", title: "Client Portal Phase 3: Revision Theatre", detail: "Screening Room with revision-comment workflow and downloads." },
  { date: "2026-03-21", cat: "ux", title: "Dark Elevated visual overhaul", detail: "The current admin aesthetic locked in." },
  { date: "2026-03-28", cat: "foundation", title: "Pre-launch audit: 6 integration fixes", detail: "Cleared the runway." },

  { date: "2026-04-02", cat: "production", title: "Cast & Talent management system", detail: "5 models, 15 enums, badge components, roster + detail pages, booking automation." },
  { date: "2026-04-02", cat: "production", title: "Talent call sheets with PDF + email", detail: "Apply-cast automation, weather, PDF generation via Resend." },
  { date: "2026-04-02", cat: "production", title: "Deliverables dashboard", detail: "Brief cascade, auto metrics, overdue badge in sidebar." },
  { date: "2026-04-03", cat: "foundation", title: "Hardening pass: error boundary, Zod, secret detection", detail: "Loading states, .env.example, bundle analyzer, pre-commit secret scan." },
  { date: "2026-04-03", cat: "foundation", title: "57 tests: auth, CRM CRUD, Stripe webhooks", detail: "First major test coverage layer." },
  { date: "2026-04-03", cat: "ai", title: "Estimator KB expanded to 16 files + GIN index", detail: "Added tsvector full-text search alongside vectors." },
  { date: "2026-04-03", cat: "ai", title: "Hybrid vector + keyword search with RRF ranking", detail: "Reciprocal Rank Fusion combining semantic + BM25 retrieval." },
  { date: "2026-04-03", cat: "ai", title: "Cinematography-AI: 91-doc ingestion", detail: "5 directories ingested, 14k-token RAG budget, enhanced system prompt." },
  { date: "2026-04-04", cat: "production", title: "Project Data Flow + Shoot Day Schedule", detail: "Schema + types + LocationSelector + 8 production routes accept locationId." },
  { date: "2026-04-04", cat: "production", title: "ShootDaySchedule two-column timeline editor", detail: "Per-shot cast/equipment/creative-ref CRUD with expandable sections." },
  { date: "2026-04-05", cat: "site", title: "Portfolio upgrade: 9 shared components", detail: "Reordered by brand strength, restored one case study." },
  { date: "2026-04-05", cat: "scope", title: "Public AI Estimator on /scope (rate-limited)", detail: "PublicAIEstimator chat component with category-range output." },
  { date: "2026-04-05", cat: "scope", title: "Scope user auth (register/login/logout)", detail: "ScopeUser/Session models, guest rate limit, admin block/unblock/delete." },
  { date: "2026-04-05", cat: "scope", title: "AICP rate catalog: 25 categories x 11 rate types", detail: "Big expansion of estimator pricing surface." },
  { date: "2026-04-07", cat: "portal", title: "Estimates client portal", detail: "Tokenized public view + approve/revise flows + pending response badges." },
  { date: "2026-04-07", cat: "production", title: "Call sheet redesign + Vercel Blob logo upload", detail: "Industry-aligned printable + PDF layout." },
  { date: "2026-04-08", cat: "rentals", title: "LensRentals tier pricing: 7 tiers x 184 items", detail: "TierPricing JSON column, lookup function, admin editor, delivery zones." },
  { date: "2026-04-08", cat: "rentals", title: "Rental detail pages + Q&A + cross-sell", detail: "Hand-picked recommended add-ons, enrichment admin form." },
  { date: "2026-04-16", cat: "foundation", title: "Prisma migration history squashed", detail: "Single baseline. Ended the drift era. Reference incident closed." },
  { date: "2026-04-19", cat: "production", title: "Phases 5 to 8 plans: finance, shoot, traffic, wrap", detail: "Roadmap docs for the next layer of admin." },
  { date: "2026-04-23", cat: "ai", title: "Scheduled KB ingest via launchd", detail: "Monthly remote check-in. Knowledge refreshes itself now." },
  { date: "2026-04-25", cat: "multitenant", title: "Multi-tenant platform Stage 1: hostname gate", detail: "Hostname-aware brand swap and per-host OG image land, laying the multi-tenant serving foundation." },
  { date: "2026-04-26", cat: "production", title: "Admin overhaul PR #141", detail: "Phases 1+2+3 + cast pipeline + IA restructure. 30/30 spec sections. 1428 tests green." },
  { date: "2026-04-26", cat: "production", title: "IA spine locked: Pipeline / Define / Projects / Approvals / Financials / Resources / People / Rentals / System / Platform", detail: "The sidebar structure that still anchors the app." },

  { date: "2026-05-06", cat: "foundation", title: "System audit (PR #211)", detail: "Wide-angle pass before scaling the AI/KB layer." },
  { date: "2026-05-06", cat: "ai", title: "6 new KBs scaffolded (PR #212)", detail: "bid_intel, production_intel, executive_producer, production_documents, line_producer, etc." },
  { date: "2026-05-07", cat: "ai", title: "halfvec(1024) becomes the new KB default (PR #213)", detail: "~60% smaller, ~33% cheaper ingest. Locked in for every future KB." },
  { date: "2026-05-08", cat: "ai", title: "KB ecosystem post-Wave-E: 15 pgvector tables + Talent model", detail: "10 PRs (#215 to #223). Total -35,853 chunks. Talent moves to structured Postgres." },
  { date: "2026-05-08", cat: "multitenant", title: "Multi-tenant platform: Stages 1+2+3 shipped", detail: "12 numbered PRs. Public landing, signup + magic-link, per-tenant branding, Stripe billing, onboarding walkthrough live." },
  { date: "2026-05-10", cat: "ai", title: "Assistant Producer build-out", detail: 'Producer-action loop, prior-decisions feedback into next generation, autonomy doctrine ("fix vs suggest" test).' },
  { date: "2026-05-14", cat: "ai", title: "Continuity doctrine (PRs #278/#280)", detail: "Diagnostic / principle / test / pattern / guardrails. The meta-doctrine for any operational rule on this project." },
  { date: "2026-05-15", cat: "foundation", title: "OAuth vendor MCP setup hardened", detail: "Calendar + People API gotchas codified. Reference doc for any new vendor." },
  { date: "2026-05-18", cat: "foundation", title: "Production-only release lane documented", detail: "Preview deployments are disabled; each external release still requires named production confirmation." },
  { date: "2026-05-19", cat: "foundation", title: "Manual prod-promote fallback documented", detail: "Vercel webhook stalls on PRs #463/#464. vercel promote workflow added." },
  { date: "2026-05-20", cat: "production", title: "Locations catalog system", detail: "Marketplace integrations (Avvay, LocationsHub), monthly cron, 3 deferred items tracked." },
  { date: "2026-05-20", cat: "foundation", title: "Production Engine full audit", detail: "166 admin pages, 499 API routes, 236 Prisma models, 15 KBs, multi-tenant platform and desktop snapshot." },
  { date: "2026-05-21", cat: "production", title: "Calendar: shoot-day hold status + per-project color", detail: "Visual cohesion for crew/schedule view." },
  { date: "2026-05-21", cat: "finance", title: "Structured per-row line items on client invoice form (#479)", detail: "Real line-item editing for QB invoices." },
  { date: "2026-05-21", cat: "finance", title: "QuickBooks Bill (AP) pre-send validator (#478)", detail: "Catches bad payloads before they hit QB." },
  { date: "2026-05-21", cat: "finance", title: "Per-project Class tracking on invoice lines (#477)", detail: "QB Class dimension wired through to per-line invoicing." },
  { date: "2026-05-21", cat: "finance", title: "Nightly QuickBooks reconcile cron + drift alerts (#476)", detail: "Drift surface in admin. The books reconcile themselves now." },
];

EVENTS.sort((a, b) => a.date.localeCompare(b.date));

const ALL_CAT_KEYS = Object.keys(CATEGORIES) as CategoryKey[];
const TOTAL_COMMITS = 1842;

type MonthFilter = "all" | "2026-03" | "2026-04" | "2026-05";

interface PresetState {
  month: MonthFilter;
  categories: Set<CategoryKey>;
}

const PRESETS: Record<string, () => PresetState> = {
  all: () => ({ month: "all", categories: new Set(ALL_CAT_KEYS) }),
  "multitenant-story": () => ({ month: "all", categories: new Set<CategoryKey>(["multitenant", "foundation", "production"]) }),
  "ai-build": () => ({ month: "all", categories: new Set<CategoryKey>(["ai", "scope"]) }),
  "admin-spine": () => ({ month: "all", categories: new Set<CategoryKey>(["production", "portal", "crm"]) }),
  "march-sprint": () => ({ month: "2026-03", categories: new Set(ALL_CAT_KEYS) }),
  recent: () => ({ month: "2026-05", categories: new Set(ALL_CAT_KEYS) }),
};

const MONTH_LABEL: Record<MonthFilter, string> = {
  all: "March through May 2026",
  "2026-03": "March 2026",
  "2026-04": "April 2026",
  "2026-05": "May 2026",
};

export default function TimelineExplorer() {
  const [month, setMonth] = useState<MonthFilter>("all");
  const [categories, setCategories] = useState<Set<CategoryKey>>(
    () => new Set(ALL_CAT_KEYS),
  );
  const [copied, setCopied] = useState(false);

  const visible = useMemo(
    () =>
      EVENTS.filter((e) => {
        if (month !== "all" && !e.date.startsWith(month)) return false;
        if (!categories.has(e.cat)) return false;
        return true;
      }),
    [month, categories],
  );

  const grouped = useMemo(() => {
    const months: Record<string, TimelineEvent[]> = {
      "2026-03": [],
      "2026-04": [],
      "2026-05": [],
    };
    visible.forEach((e) => {
      const mk = e.date.substring(0, 7);
      if (months[mk]) months[mk].push(e);
    });
    return months;
  }, [visible]);

  const topCats = useMemo(() => {
    const byCat: Partial<Record<CategoryKey, number>> = {};
    visible.forEach((e) => {
      byCat[e.cat] = (byCat[e.cat] ?? 0) + 1;
    });
    return (Object.entries(byCat) as [CategoryKey, number][])
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
  }, [visible]);

  const promptText = useMemo(() => {
    const allCats = categories.size === ALL_CAT_KEYS.length;
    const catList = [...categories].map((k) => CATEGORIES[k].label).join(", ");
    const topCatLabels = topCats.slice(0, 3).map(([k]) => CATEGORIES[k].label);
    const headlineEvents = visible
      .slice(0, 12)
      .map((e) => `  • ${e.date}: ${e.title}`)
      .join("\n");

    let scope: string;
    if (allCats) scope = "every area";
    else if (categories.size === 1) scope = `the ${catList} layer`;
    else scope = `these areas: ${catList}`;

    const commitsInScope = Math.round(
      (TOTAL_COMMITS * visible.length) / EVENTS.length,
    );

    return `Write a retrospective on what Production Engine shipped in ${MONTH_LABEL[month]} across ${scope}.

In view: ${visible.length} of ${EVENTS.length} curated milestones.
${visible.length > 0 ? `Top focus: ${topCatLabels.join(", ")}.` : ""}

Lead with what changed for the workspace owner, their crew, and their clients, not the technical layers. Use plain language; no jargon dumps. Where a milestone touched real money, real production days, or real client surfaces, name that explicitly.

Reference these specific milestones:
${headlineEvents}${visible.length > 12 ? `\n  ...and ${visible.length - 12} more.` : ""}

Tone: confident but not boastful. The pace IS the story (~${commitsInScope} commits in scope across daily shipping). Don't pad. Don't editorialize what's already in the milestones.`;
  }, [month, categories, visible, topCats]);

  const toggleCategory = (k: CategoryKey) => {
    setCategories((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  const applyPreset = (key: string) => {
    const preset = PRESETS[key];
    if (!preset) return;
    const next = preset();
    setMonth(next.month);
    setCategories(next.categories);
  };

  const onCopy = async () => {
    if (await copyText(promptText)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    }
    // clipboard blocked: surface nothing rather than throw
  };

  const monthOrder: MonthFilter[] = ["2026-03", "2026-04", "2026-05"];

  return (
    <div className="space-y-6">
      {/* Stat strip */}
      <div className="flex flex-wrap gap-x-8 gap-y-2 text-xs text-muted font-mono">
        <span>
          <span className="text-steel text-sm">{TOTAL_COMMITS.toLocaleString()}</span> commits
        </span>
        <span>
          <span className="text-steel text-sm">80</span> active days
        </span>
        <span>
          <span className="text-steel text-sm">{EVENTS.length}</span> curated milestones
        </span>
        <span>
          <span className="text-steel text-sm">{visible.length}</span> in view
        </span>
        <span>2026-03-02 → 2026-05-22</span>
      </div>

      {/* Filters */}
      <div className="space-y-4 border border-card-border rounded-md p-4 bg-card">
        <div>
          <div className="text-[10px] uppercase tracking-[0.12em] text-chrome mb-2 font-[family-name:var(--font-heading)]">
            Month
          </div>
          <div className="flex flex-wrap gap-2">
            <FilterChip active={month === "all"} onClick={() => setMonth("all")}>
              All
            </FilterChip>
            {monthOrder.map((m) => (
              <FilterChip key={m} active={month === m} onClick={() => setMonth(m)}>
                {m === "2026-03" ? "March" : m === "2026-04" ? "April" : "May"}
              </FilterChip>
            ))}
          </div>
        </div>

        <div>
          <div className="text-[10px] uppercase tracking-[0.12em] text-chrome mb-2 font-[family-name:var(--font-heading)]">
            Category
          </div>
          <div className="flex flex-wrap gap-2">
            {ALL_CAT_KEYS.map((k) => (
              <FilterChip
                key={k}
                active={categories.has(k)}
                onClick={() => toggleCategory(k)}
              >
                <span
                  className="inline-block w-1.5 h-1.5 rounded-full mr-1.5 align-middle"
                  style={{ background: CATEGORIES[k].color }}
                />
                {CATEGORIES[k].label}
              </FilterChip>
            ))}
          </div>
        </div>

        <div>
          <div className="text-[10px] uppercase tracking-[0.12em] text-chrome mb-2 font-[family-name:var(--font-heading)]">
            Presets
          </div>
          <div className="flex flex-wrap gap-2">
            <PresetButton onClick={() => applyPreset("all")}>Everything</PresetButton>
            <PresetButton onClick={() => applyPreset("multitenant-story")}>
              Multi-tenant pivot story
            </PresetButton>
            <PresetButton onClick={() => applyPreset("ai-build")}>AI / KB build-out</PresetButton>
            <PresetButton onClick={() => applyPreset("admin-spine")}>
              Admin spine evolution
            </PresetButton>
            <PresetButton onClick={() => applyPreset("march-sprint")}>
              March: bootstrap to launch-ready
            </PresetButton>
            <PresetButton onClick={() => applyPreset("recent")}>Recent (May)</PresetButton>
          </div>
        </div>
      </div>

      {/* Top categories strip */}
      {topCats.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted font-mono">
          <span className="text-chrome uppercase tracking-[0.12em] text-[10px]">
            Top categories
          </span>
          {topCats.map(([k, n]) => (
            <span key={k} className="flex items-center gap-1.5">
              <span
                className="inline-block w-1.5 h-1.5 rounded-full"
                style={{ background: CATEGORIES[k].color }}
              />
              <span className="text-steel">{n}</span>
              <span>{CATEGORIES[k].label}</span>
            </span>
          ))}
        </div>
      )}

      {/* Timeline */}
      <div className="space-y-10">
        {visible.length === 0 && (
          <div className="text-center py-16 text-muted text-sm border border-card-border rounded-md">
            No milestones match this filter.
          </div>
        )}
        {monthOrder.map((mk) => {
          const list = grouped[mk];
          if (!list || list.length === 0) return null;
          const label = mk === "2026-03" ? "March" : mk === "2026-04" ? "April" : "May";
          return (
            <section key={mk}>
              <div className="flex items-baseline gap-3 mb-4 pb-2 border-b border-card-border">
                <h2 className="font-[family-name:var(--font-heading)] text-2xl font-bold tracking-tight uppercase text-white">
                  {label} 2026
                </h2>
                <span className="text-[11px] text-muted font-mono">
                  {list.length} milestones
                </span>
              </div>
              <ul className="space-y-2">
                {list.map((e, i) => (
                  <li
                    key={`${e.date}-${i}`}
                    className="grid gap-3 p-3 border border-card-border rounded-md bg-card hover:border-chrome/40 hover:bg-card/60 transition-colors"
                    style={{ gridTemplateColumns: "70px 3px 1fr" }}
                  >
                    <span className="text-[11px] text-chrome font-mono pt-0.5">
                      {e.date.substring(5)}
                    </span>
                    <span
                      className="rounded-sm"
                      style={{ background: CATEGORIES[e.cat].color, minHeight: "100%" }}
                    />
                    <div className="min-w-0">
                      <div className="text-sm text-steel font-medium leading-snug">
                        {e.title}
                      </div>
                      <div className="text-[11px] text-muted leading-snug mt-0.5">
                        {e.detail}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      {/* Prompt output */}
      <div className="border border-card-border rounded-md p-4 bg-card">
        <div className="flex items-center justify-between mb-3">
          <div className="text-[10px] uppercase tracking-[0.12em] text-chrome font-[family-name:var(--font-heading)]">
            Retrospective prompt (copy for a writeup)
          </div>
          <button
            type="button"
            onClick={onCopy}
            className={`text-[10px] uppercase tracking-[0.06em] font-semibold px-3 py-1.5 rounded transition-colors ${
              copied
                ? "bg-[#3b654d] text-black"
                : "bg-steel text-black hover:opacity-85"
            }`}
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <pre className="text-[11px] text-steel font-mono leading-relaxed whitespace-pre-wrap break-words bg-black border border-card-border rounded p-3 max-h-72 overflow-y-auto">
          {promptText}
        </pre>
      </div>
    </div>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`text-[11px] px-2.5 py-1.5 rounded border transition-colors ${
        active
          ? "bg-steel text-black border-steel"
          : "bg-transparent text-chrome border-card-border hover:text-steel hover:border-chrome/60"
      }`}
    >
      {children}
    </button>
  );
}

function PresetButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-[11px] px-3 py-1.5 rounded border border-card-border bg-transparent text-chrome hover:text-steel hover:border-chrome/60 hover:bg-white/[0.02] transition-colors"
    >
      {children}
    </button>
  );
}
