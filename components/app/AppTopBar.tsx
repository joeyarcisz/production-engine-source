"use client";

import { usePathname } from "next/navigation";
import { AppAccountMenu } from "./AppAccountMenu";
import type { AppSection } from "@/lib/section-permissions";
import type { TenantBranding } from "@/lib/tenant-branding";

/**
 * Route-derived breadcrumb for the tenant shell. There is no hardcoded tenant
 * or brand literal here: the crumb is built purely from the pathname under
 * /app. Known segments get friendly labels; dynamic id segments are skipped;
 * unknown segments are title-cased.
 */
const SEGMENT_LABELS: Record<string, string> = {
  contacts: "Contacts",
  people: "Contacts",
  crew: "Crew",
  pipeline: "Pipeline",
  production: "Production",
  projects: "Projects",
  callsheets: "Call Sheets",
  shotlists: "Shot Lists",
  shots: "Shots",
  "shoot-day-schedules": "Day Schedule",
  "creative-detail": "Creative",
  client_feedback: "Client Feedback",
  shot_list: "Shot List",
  dprs: "Daily Production Reports",
  schedule: "Schedule",
  tasks: "Tasks",
  cast: "Cast",
  "talent-callsheets": "Talent Call Sheets",
  deliverables: "Deliverables",
  board: "Board",
  gear: "Gear",
  items: "Items",
  categories: "Categories",
  quotes: "Quotes",
  estimates: "Estimates",
  catalog: "Rate Catalog",
  documents: "My documents",
  library: "Company Files",
  templates: "Templates",
  "crew-invoices": "Crew Invoices",
  vendors: "Vendors",
  blog: "Blog",
  estimator: "Estimator",
  settings: "Settings",
  financials: "Money",
  cashflow: "Cash",
  revenue: "Getting Paid",
  procurement: "Bills",
  payroll: "Crew Pay",
  "qb-reconcile": "QuickBooks",
  system: "Company Settings",
  workspace: "Company Profile",
  users: "Users",
  portal: "Portal",
  requests: "Client Requests",
  new: "New",
  traffic: "Post",
  "pre-pro": "Pre-Pro",
  "hot-costs": "Hot Costs",
  issues: "Set Issues",
  shoot: "Shoot",
  scope: "Scope",
  finance: "Finance",
  wrap: "Wrap",
  collections: "Chase Log",
  actualization: "Actuals",
  book: "Production Book",
  "project-engine": "Bids",
  qc: "QC",
  coi: "COI",
  "cinematography-ai": "Cinematography AI",
  "asset-identifiers": "Spot Codes",
  receipts: "Delivery Confirmations",
  packages: "Delivery Packages",
  "legal-copy": "Legal Supers",
  localizations: "Language Versions",
  "rights-windows": "Rights",
  startwork: "Start Paperwork",
};

const EXACT_PATH_LABELS: Record<string, string> = {
  "/project-engine/new": "Bids / New Job",
  "/wrap/issues": "Wrap / Issues",
};

const PROJECT_RECORD_SEGMENTS = new Set([
  "shotlists", "shots", "callsheets", "talent-callsheets", "schedule",
  "shoot-day-schedules", "blocks", "dprs", "versions", "invoicing",
  "change-orders", "creators",
]);

export function buildAppBreadcrumb(pathname: string): string {
  const segments = pathname
    .replace(/^\/app\/?/, "")
    .split("/")
    .filter(Boolean);
  if (segments.length === 0) return "Dashboard";

  const normalizedPath = `/${segments.join("/")}`;
  const exactLabel = EXACT_PATH_LABELS[normalizedPath];
  if (exactLabel) return exactLabel;

  const inProject = segments[0] === "production" && segments[1] === "projects";
  const labels = segments
    .filter(
      (s, index) =>
        // The project shell already renders the real project title. Dynamic
        // route positions are IDs even when they are short or not CUIDs.
        !(inProject && s !== "new" && (
          index === 2 || (index > 3 && PROJECT_RECORD_SEGMENTS.has(segments[index - 1]))
        )) &&
        !/^c[a-z0-9]{24}$/i.test(s) &&
        !/^[0-9a-f]{8}-/i.test(s) &&
        s.length < 40,
    )
    .map(
      (s) =>
        SEGMENT_LABELS[s] ??
        s
          .split("-")
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(" "),
    );

  return labels.join(" / ") || "Admin";
}

export function AppTopBar({
  onToggleDrawer,
  branding,
  userName,
  role,
  sections,
  platformOwner = false,
}: {
  onToggleDrawer: () => void;
  branding: TenantBranding;
  userName: string;
  role: string;
  sections: readonly AppSection[];
  platformOwner?: boolean;
}) {
  const pathname = usePathname() ?? "/app";
  const crumb = buildAppBreadcrumb(pathname);

  return (
    <header className="app-shell-topbar flex min-w-0 items-center justify-between px-4">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <button
          type="button"
          className="inline-flex shrink-0 items-center gap-2 rounded-sm p-2.5 text-white transition-colors hover:text-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 xl:hidden"
          aria-label="Open navigation menu"
          onClick={onToggleDrawer}
        >
          <svg
            viewBox="0 0 24 24"
            className="h-7 w-7"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
          </svg>
          <span className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest">Menu</span>
        </button>
        <span className="min-w-0 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-muted">
          <span className="block truncate sm:inline">{branding.companyName} Admin</span>
          <span className="mx-2 hidden sm:inline">/</span>
          <span className="block truncate text-chrome sm:inline" title={crumb}>{crumb}</span>
        </span>
      </div>
      <AppAccountMenu
        userName={userName}
        role={role}
        sections={sections}
        platformOwner={platformOwner}
      />
    </header>
  );
}
