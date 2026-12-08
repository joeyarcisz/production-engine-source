"use client";
/* eslint-disable react-hooks/set-state-in-effect */

import { useState, useEffect, useRef, useCallback, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import DialogShell from "@/components/admin/DialogShell";
import { SourceRow, sheetActionClasses } from "@/components/admin/AddSheetParts";
import { adminJson, adminOk, AdminFetchError, adminErrorMessage } from "@/lib/admin-fetch";
import { todayIsoInBrowserZone } from "@/lib/dates";
import { ApiMessageError, displayErrorMessage } from "@/lib/safe-error";
import CastSelector, { type CastMemberOption } from "@/components/admin/production/CastSelector";
import { AdminDateInput } from "@/components/admin/AdminDateInput";
import { EmptyState } from "@/components/app/EmptyState";
import type { ProjectBudgetDetail, BudgetLineItemEntry } from "@/lib/production-types";
import { AICP_CATEGORIES, UNCATEGORIZED_DEPARTMENT_CODE } from "@/lib/production-types";
import { hasConfiguredTargetMargin } from "@/lib/finance-trust";
import {
  budgetSummary,
  lineSubtotal,
  lineEstimated,
  lineMarkupTotal,
  lineGrandTotal,
  lineVariance,
  formatCurrency,
  formatVariance,
  formatMarginPercent,
  categoryTotals,
  BUDGET_FIELD_HELP,
  BUDGET_FIELD_LABELS,
  type BudgetFieldKey,
  type BudgetSummary,
} from "@/lib/budget-utils";
import WhatIfPanel from "@/components/admin/finance/WhatIfPanel";
import ProjectBankActivityPanel from "@/components/admin/finance/ProjectBankActivityPanel";
import BillingActionsCard from "@/components/admin/billing/BillingActionsCard";
import ChangeOrderStatusChip from "@/components/admin/ChangeOrderStatusChip";
import FundingStatusPanel from "@/components/admin/FundingStatusPanel";
import FundingMilestoneList from "@/components/admin/FundingMilestoneList";
import OverageRequestForm from "@/components/admin/OverageRequestForm";
import OverageRequestCard from "@/components/admin/OverageRequestCard";
import ActualizationTable from "@/components/admin/ActualizationTable";
import GenerateActualizationButton from "@/components/admin/GenerateActualizationButton";
import VendorQuoteStatusChip from "@/components/admin/VendorQuoteStatusChip";
import { sourcingHref } from "@/lib/sourcing-scope";
import AssistRow, { type AssistItem } from "@/components/admin/ai/AssistRow";
import VendorCommitmentStatusChip from "@/components/admin/VendorCommitmentStatusChip";
import PurchaseOrderStatusChip from "@/components/admin/PurchaseOrderStatusChip";
import VendorPaymentStatusChip from "@/components/admin/VendorPaymentStatusChip";
import type { BurnReport, Pace } from "@/lib/burn-rate";
import type {
  ChangeOrderStatus,
  FundingMilestoneKind,
  VendorQuoteStatus,
  VendorCommitmentStatus,
  VendorPaymentState,
} from "@prisma/client";
type PurchaseOrderStatus = "issued" | "partially_invoiced" | "fully_invoiced" | "cancelled";
import type { ComponentProps } from "react";
import {
  buildBudgetRisks,
  buildClientBudgetView,
  computeBudgetFinanceMetrics,
  DEFAULT_TARGET_MARGIN_PERCENT,
  formatDateLabel,
  CREATOR_TEMPLATES,
  type BudgetFinanceMetrics,
  type BudgetRisk,
  type BudgetTemplate,
  type RiskCreatorPackage,
  type RiskDeliverable,
  type RiskRightsWindow,
} from "@/lib/budget-command-center";
import { MONEY_INPUT_PROPS, roundToCents } from "@/lib/money-input";
import { ShareBudgetPanel } from "@/components/admin/budget/ShareBudgetPanel";
import { GoogleSheetsMenu, type SheetsImportPreview } from "@/components/admin/budget/GoogleSheetsMenu";
import { SaturationUpdateButton } from "@/components/admin/budget/SaturationUpdateButton";

interface EstimateSummary {
  id: string;
  estimateNumber: string;
  title: string;
  total: number;
}

interface ChangeOrderListItem {
  id: string;
  number: string;
  title: string;
  status: ChangeOrderStatus;
  clientPriceDeltaCents: number | null;
  createdAt: string;
  requestedByUser: { id: string; name: string | null } | null;
  _count: { scopeChanges: number; costExposures: number };
}

interface FundingMilestoneData {
  id: string;
  kind: FundingMilestoneKind;
  label: string;
  amount: number | null;
  dueDate: string | null;
  triggered: boolean;
  triggeredAt: string | null;
}

interface FundingStatusData {
  poNumber: string | null;
  poCoveragePercent: number;
  depositReceived: boolean;
  depositAmount: number | null;
  retentionPercent: number;
  notes: string | null;
  milestones: FundingMilestoneData[];
}

interface CommitmentLedgerEntry {
  id: string;
  occurredAt: string;
  sourceType: string;
  department: string | null;
  label: string;
  amount: number;
}

interface VendorSuggestionsResponse {
  items: {
    vendorId: string;
    name: string;
    category: string | null;
    city: string | null;
    preferred: boolean;
    projectCount: number;
    reason: string;
  }[];
}

interface VendorPipelineData {
  quotes: Array<{
    id: string;
    status: VendorQuoteStatus;
    subtotal: number;
    vendor: { id: string; name: string };
  }>;
  commitments: Array<{
    id: string;
    status: VendorCommitmentStatus;
    rate: number | null;
    vendor: { id: string; name: string };
  }>;
  purchaseOrders: Array<{
    id: string;
    status: PurchaseOrderStatus;
    amount: number;
    commitment: { vendor: { id: string; name: string } };
  }>;
  invoices: Array<{
    id: string;
    amount: number;
    vendor: { id: string; name: string };
    paymentStatus: { state: VendorPaymentState } | null;
  }>;
}

type ActualizationEntryProp = ComponentProps<typeof ActualizationTable>["entries"][number];
type OverageCardProp = ComponentProps<typeof OverageRequestCard>["overage"];

interface BudgetWithCommandCenter extends ProjectBudgetDetail {
  commandCenter?: {
    project: CommandProject | null;
    deliverables: CommandDeliverable[];
    creatorPackages: CommandCreatorPackage[];
    rightsWindows: CommandRightsWindow[];
    commitmentEntries: CommandCommitmentEntry[];
    revenueEntries: CommandRevenueEntry[];
    /**
     * Unbounded sums by ledger stage (and department for commitments). The
     * entry lists above are capped at 200 rows for display; every total on
     * this tab reads these, never the lists.
     */
    ledgerTotals?: CommandLedgerTotals;
    fundingStatus: CommandFundingStatus | null;
    vendorQuotes: CommandVendorQuote[];
    actualizationEntries: CommandActualizationEntry[];
  };
}

interface CommandLedgerTotals {
  commitments: Array<{ department: string | null; lifecycleStage: string; amount: number }>;
  revenue: Array<{ lifecycleStage: string; amountCents: number }>;
}

const EMPTY_LEDGER_TOTALS: CommandLedgerTotals = { commitments: [], revenue: [] };

interface CommandProject {
  id: string;
  title: string;
  clientName: string | null;
  projectType: string | null;
  phase: string;
  status: string;
  startDate: string | null;
  endDate: string | null;
  deliverableNotes: string | null;
  producer: string | null;
  agency: string | null;
  poNumber: string | null;
}

interface CommandRightsWindow {
  id: string;
  deliverableId: string;
  mediaScope: string;
  territory: string;
  startsAt: string;
  endsAt: string;
  notes: string | null;
  deliverable?: { id: string; title: string; platform: string | null };
}

interface CommandDeliverable {
  id: string;
  title: string;
  format: string | null;
  duration: string | null;
  platform: string | null;
  status: string;
  dueDate: string | null;
  createdAt: string;
  rightsWindows?: CommandRightsWindow[];
  /** Newest cut first; the cut number is the revision round (v3 = two change requests). */
  versions?: Array<{ versionNumber: number }>;
  _count?: { versionVariants?: number };
}

interface CommandCreatorPackage {
  id: string;
  castMemberId: string;
  bookingStatus: string;
  roleType: string;
  paymentStructure: string;
  totalFeeCents: number | null;
  dayRateCents: number | null;
  paymentNotes: string | null;
  w9Status: string;
  hasDeliverables: boolean;
  contentApprovalRequired: boolean;
  maxRevisionRounds: number;
  usageTerritory: string | null;
  usageDuration: string | null;
  usageDurationStart: string | null;
  organicSocialAllowed: boolean;
  paidSocialAllowed: boolean;
  whitelistingPermitted: boolean;
  darkPostingPermitted: boolean;
  brandWebsiteAllowed: boolean;
  emailMarketingAllowed: boolean;
  oohAllowed: boolean;
  broadcastAllowed: boolean;
  modificationRights: string | null;
  contentOwnership: string;
  exclusivityType: string;
  exclusivityCategory: string | null;
  exclusivityWindow: string | null;
  exclusivityPlatformScope: string | null;
  releaseFormStatus: string;
  ftcDisclosureRequired: boolean;
  ndaRequired: boolean;
  ndaSigned: boolean;
  killFeeStructure: string | null;
  travelRequired: boolean;
  lodgingDetails: string | null;
  castMember: {
    id: string;
    name: string;
    instagramHandle: string | null;
    tiktokHandle: string | null;
    youtubeHandle: string | null;
    primaryPlatform: string | null;
    influencerTier: string;
    followerCount: number | null;
    engagementRate: number | null;
    contentNiche: string | null;
  };
  deliverables: Array<{
    id: string;
    platform: string;
    format: string;
    status: string;
    revisionCount: number;
    durationSpec?: string | null;
    draftDueDate?: string | null;
    goLiveDate?: string | null;
    captionApproved?: boolean;
    postUrl?: string | null;
  }>;
}

interface CommandCommitmentEntry {
  id: string;
  lifecycleStage: string;
  department: string | null;
  label: string;
  amount: number;
  dueDate: string | null;
  paidAt: string | null;
}

interface CommandRevenueEntry {
  id: string;
  lifecycleStage: string;
  label: string;
  amountCents: number;
  expectedAt: string | null;
}

interface CommandFundingStatus {
  milestones: Array<{
    id: string;
    kind: string;
    label: string;
    amount: number | null;
    dueDate: string | null;
    triggered: boolean;
  }>;
}

interface CommandVendorQuote {
  id: string;
  status: string;
  description: string;
  subtotal: number;
  vendor: { id: string; name: string };
}

interface CommandActualizationEntry {
  id: string;
  department: string;
  label: string;
  estimateAmount: number;
  actualAmount: number;
  variance: number;
  status: string;
}

type BudgetPanel = "scope" | "build" | "deliver" | "protect" | "close" | "client";
type CreatorDealTab = "overview" | "money" | "deliverables" | "rights" | "payments" | "contracts" | "aicp" | "risk";

interface NormalizedCreatorPackage extends RiskCreatorPackage {
  platforms: string[];
  creatorType: string;
  audienceEstimate: number | null;
  engagementEstimate: number | null;
  internalCost: number | null;
  clientPrice: number | null;
  margin: number | null;
  deliverables: CommandCreatorPackage["deliverables"];
  bookingStatus: string;
  paymentStatus: string;
  paymentStructure: string;
  dayRate: number | null;
  w9Status: string;
  releaseFormStatus: string;
  contentApprovalRequired: boolean;
  maxRevisionRounds: number;
  usageTerritory: string | null;
  usageDurationStart: string | null;
  darkPostingPermitted: boolean;
  brandWebsiteAllowed: boolean;
  emailMarketingAllowed: boolean;
  oohAllowed: boolean;
  broadcastAllowed: boolean;
  modificationRights: string | null;
  contentOwnership: string;
  exclusivityCategory: string | null;
  exclusivityWindow: string | null;
  exclusivityPlatformScope: string | null;
  ftcDisclosureRequired: boolean;
  ndaRequired: boolean;
  ndaSigned: boolean;
  killFeeStructure: string | null;
  travelRequired: boolean;
  lodgingDetails: string | null;
  paymentNotes: string | null;
}

const RATE_TYPES = [
  "DAY", "HOUR", "FLAT", "PER_MILE",
  "PERCENT_OF_TOTAL", "PERCENT_OF_BTL", "PERCENT_OF_PAYROLL", "PERCENT_OF_LINE",
  "PER_PERSON", "PER_OCCURRENCE", "WEEKLY",
] as const;

const RATE_TYPE_LABELS: Record<string, string> = {
  DAY: "/day", HOUR: "/hr", FLAT: "flat", PER_MILE: "/mi",
  PERCENT_OF_TOTAL: "% total", PERCENT_OF_BTL: "% BTL",
  PERCENT_OF_PAYROLL: "% payroll", PERCENT_OF_LINE: "% line",
  PER_PERSON: "/person", PER_OCCURRENCE: "/each", WEEKLY: "/week",
};

const COMMAND_LABEL_CLASSES = "text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]";
const COMMAND_BUTTON_CLASSES = "text-[10px] uppercase tracking-widest border border-card-border bg-black/30 text-muted px-3 py-2 rounded hover:border-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]";

// ── Reusable inline-edit cell ──

function NumericCell({
  value,
  onSave,
  className = "",
}: {
  value: number;
  onSave: (v: number) => void;
  className?: string;
}) {
  return (
    <input
      {...MONEY_INPUT_PROPS}
      defaultValue={value || ""}
      onBlur={(e) => {
        const parsed = roundToCents(parseFloat(e.target.value) || 0);
        if (parsed !== value) onSave(parsed);
      }}
      className={`w-full text-right text-[15px] text-white tabular-nums px-2 py-1.5 rounded-sm bg-black/30 border border-card-border/40 hover:border-card-border/70 hover:bg-black/40 focus:border-steel focus:bg-black/50 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 transition-colors ${className}`}
    />
  );
}

function TextCell({
  value,
  onSave,
}: {
  value: string;
  onSave: (v: string) => void;
}) {
  return (
    <input
      type="text"
      defaultValue={value}
      onBlur={(e) => {
        const trimmed = e.target.value.trim();
        if (trimmed && trimmed !== value) onSave(trimmed);
      }}
      className="w-full text-[15px] text-white px-2 py-1.5 rounded-sm bg-black/30 border border-card-border/40 hover:border-card-border/70 hover:bg-black/40 focus:border-steel focus:bg-black/50 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 transition-colors"
    />
  );
}

function parseBudgetDate(value: string, boundary: "start" | "end") {
  if (!value) return null;
  const suffix = boundary === "start" ? "T00:00:00.000Z" : "T23:59:59.000Z";
  const date = new Date(`${value}${suffix}`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function isInvalidBudgetDateRange(startsAt: string, endsAt: string) {
  const startDate = parseBudgetDate(startsAt, "start");
  const endDate = parseBudgetDate(endsAt, "end");
  return !startDate || !endDate || endDate < startDate;
}

// ── Main Component ──

/**
 * Returns true when the error indicates the producer is logged in but lacks
 * finance permission (HTTP 403 from any finance-gated endpoint). Several
 * BudgetTab fetches hit endpoints that require admin or finance permission
 * (e.g. /api/finance/[id]/commitments, /api/funding/[id], /api/burn-report).
 * For producer-role users the API correctly returns 403, we swallow the
 * error and degrade gracefully instead of stacking 9 red banners.
 */
function isForbidden(error: unknown): boolean {
  return error instanceof AdminFetchError && error.status === 403;
}

export default function BudgetTab({ projectId }: { projectId: string }) {
  const [budget, setBudget] = useState<BudgetWithCommandCenter | null>(null);
  const [loading, setLoading] = useState(true);
  const [noBudget, setNoBudget] = useState(false);
  const [budgetError, setBudgetError] = useState<string | null>(null);
  const [financeAccessDenied, setFinanceAccessDenied] = useState(false);
  const [estimates, setEstimates] = useState<EstimateSummary[]>([]);
  const [changeOrders, setChangeOrders] = useState<ChangeOrderListItem[]>([]);
  const [funding, setFunding] = useState<FundingStatusData | null>(null);
  const [burnReport, setBurnReport] = useState<BurnReport | null>(null);
  const [commitmentLedger, setCommitmentLedger] = useState<CommitmentLedgerEntry[]>([]);
  const [vendorPipeline, setVendorPipeline] = useState<VendorPipelineData | null>(null);
  const [overageRequests, setOverageRequests] = useState<OverageCardProp[]>([]);
  const [actuals, setActuals] = useState<ActualizationEntryProp[]>([]);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [addingCategory, setAddingCategory] = useState<string | null>(null);
  const [newDescription, setNewDescription] = useState("");
  const searchParams = useSearchParams();
  const panelFromUrl = ((): BudgetPanel | null => {
    const p = searchParams?.get("panel");
    if (!p) return null;
    return (["scope", "build", "deliver", "protect", "close", "client"] as const).includes(
      p as BudgetPanel,
    )
      ? (p as BudgetPanel)
      : null;
  })();
  const [activePanel, setActivePanel] = useState<BudgetPanel>(panelFromUrl ?? "scope");
  const [showCreatorPicker, setShowCreatorPicker] = useState(false);
  const [creatorEngineExpanded, setCreatorEngineExpanded] = useState(false);
  const [showDeliverableForm, setShowDeliverableForm] = useState(false);
  const [showRightsForm, setShowRightsForm] = useState(false);
  const [showTemplateImport, setShowTemplateImport] = useState(false);
  const [showBudgetShare, setShowBudgetShare] = useState(false);
  const [showImportExcel, setShowImportExcel] = useState(false);
  const [sheetsPreview, setSheetsPreview] = useState<SheetsImportPreview | null>(null);
  const [activeCreatorDealId, setActiveCreatorDealId] = useState<string | null>(null);
  const [activeCreatorDealTab, setActiveCreatorDealTab] = useState<CreatorDealTab>("overview");
  const [deliverableName, setDeliverableName] = useState("");
  const [deliverablePlatform, setDeliverablePlatform] = useState("");
  const [deliverableFormat, setDeliverableFormat] = useState("");
  const [deliverableDuration, setDeliverableDuration] = useState("");
  const [deliverableDueDate, setDeliverableDueDate] = useState("");
  const [rightsDeliverableId, setRightsDeliverableId] = useState("");
  const [rightsMediaScope, setRightsMediaScope] = useState("90-day paid social");
  const [rightsTerritory, setRightsTerritory] = useState("United States");
  // Seeded from the local day, not the UTC day. These two values are STORED as
  // the rights window's start and end, so a producer opening this form after
  // ~6pm Central used to pre-fill tomorrow and save it. Fixing only the places
  // that display a rights window would have left the window itself a day out.
  const [rightsStart, setRightsStart] = useState(() => todayIsoInBrowserZone());
  const [rightsEnd, setRightsEnd] = useState(() => {
    const date = new Date();
    date.setDate(date.getDate() + 90);
    return todayIsoInBrowserZone(date);
  });
  const addInputRef = useRef<HTMLInputElement>(null);

  const apiBase = `/api/production/projects/${projectId}/budget`;
  const { confirm, ConfirmDialogEl } = useConfirmDialog();

  async function fetchBudget() {
    setBudgetError(null);
    try {
      const res = await fetch(apiBase);
      if (res.status === 404) {
        setNoBudget(true);
        setBudget(null);
      } else if (res.status === 403) {
        setFinanceAccessDenied(true);
        setBudget(null);
      } else if (res.ok) {
        setBudget(await res.json());
        setNoBudget(false);
      } else {
        const body = await res.json().catch(() => null);
        setBudgetError(body?.error || "Unable to load budget");
      }
    } catch (error) {
      setBudgetError(displayErrorMessage(error, "The budget could not be loaded. Try again."));
    } finally {
      setLoading(false);
    }
  }

  async function fetchEstimates() {
    try {
      setEstimates(await adminJson(`/api/estimates?projectId=${projectId}`));
    } catch (error) {
      if (isForbidden(error)) {
        setFinanceAccessDenied(true);
        setEstimates([]);
        return;
      }
      setBudgetError(adminErrorMessage(error, "Estimates could not be loaded. Try again."));
    }
  }

  async function fetchChangeOrders() {
    try {
      setChangeOrders(await adminJson(`/api/change-orders?projectId=${projectId}`));
    } catch (error) {
      if (isForbidden(error)) {
        setFinanceAccessDenied(true);
        setChangeOrders([]);
        return;
      }
      setBudgetError(adminErrorMessage(error, "Change orders could not be loaded. Try again."));
    }
  }

  async function fetchFunding() {
    try {
      setFunding(await adminJson<FundingStatusData | null>(`/api/funding/${projectId}`));
    } catch (error) {
      if (isForbidden(error)) {
        setFinanceAccessDenied(true);
        setFunding(null);
        return;
      }
      setBudgetError(adminErrorMessage(error, "Funding status could not be loaded. Try again."));
    }
  }

  async function fetchBurnReport() {
    try {
      setBurnReport(
        await adminJson<BurnReport>(`/api/production/projects/${projectId}/burn-report`),
      );
    } catch (error) {
      if (isForbidden(error)) {
        setFinanceAccessDenied(true);
        setBurnReport(null);
        return;
      }
      setBudgetError(adminErrorMessage(error, "The burn report could not be loaded. Try again."));
    }
  }

  async function fetchCommitmentLedger() {
    try {
      setCommitmentLedger(
        await adminJson<CommitmentLedgerEntry[]>(`/api/finance/${projectId}/commitments`),
      );
    } catch (error) {
      if (isForbidden(error)) {
        setFinanceAccessDenied(true);
        setCommitmentLedger([]);
        return;
      }
      setBudgetError(adminErrorMessage(error, "Commitments could not be loaded. Try again."));
    }
  }

  async function fetchVendorPipeline() {
    try {
      setVendorPipeline(
        await adminJson<VendorPipelineData>(`/api/production/projects/${projectId}/vendor-pipeline`),
      );
    } catch (error) {
      if (isForbidden(error)) {
        setFinanceAccessDenied(true);
        setVendorPipeline(null);
        return;
      }
      setBudgetError(adminErrorMessage(error, "The vendor pipeline could not be loaded. Try again."));
    }
  }

  async function fetchOverageRequests() {
    try {
      setOverageRequests(
        await adminJson<OverageCardProp[]>(`/api/finance/overage-requests?projectId=${projectId}`),
      );
    } catch (error) {
      if (isForbidden(error)) {
        setFinanceAccessDenied(true);
        setOverageRequests([]);
        return;
      }
      setBudgetError(adminErrorMessage(error, "Overage requests could not be loaded. Try again."));
    }
  }

  async function fetchActuals() {
    try {
      const entries = await adminJson<Array<{
        id: string;
        department: string;
        label: string;
        estimateAmount: number;
        actualAmount: number;
        variance: number;
        status: string;
        reconciledAt: Date | string | null;
        varianceNote: string | null;
      }>>(`/api/finance/${projectId}/actualization`);
      setActuals(
        entries.map((e) => ({
          id: e.id,
          department: e.department,
          label: e.label,
          estimateAmount: e.estimateAmount,
          actualAmount: e.actualAmount,
          variance: e.variance,
          status: e.status,
          reconciledAt:
            e.reconciledAt instanceof Date
              ? e.reconciledAt.toISOString()
              : e.reconciledAt ?? null,
          varianceNote: e.varianceNote,
        })),
      );
    } catch (error) {
      if (isForbidden(error)) {
        setFinanceAccessDenied(true);
        setActuals([]);
        return;
      }
      setBudgetError(adminErrorMessage(error, "Actuals could not be loaded. Try again."));
    }
  }

  useEffect(() => {
    fetchBudget();
    fetchEstimates();
    fetchChangeOrders();
    fetchFunding();
    fetchBurnReport();
    fetchCommitmentLedger();
    fetchVendorPipeline();
    fetchOverageRequests();
    fetchActuals();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (addingCategory && addInputRef.current) {
      addInputRef.current.focus();
    }
  }, [addingCategory]);

  useEffect(() => {
    const firstDeliverableId = budget?.commandCenter?.deliverables?.[0]?.id;
    if (!rightsDeliverableId && firstDeliverableId) {
      setRightsDeliverableId(firstDeliverableId);
    }
  }, [budget, rightsDeliverableId]);

  async function handleCreateBudget() {
    setBudgetError(null);
    try {
      await adminOk(apiBase, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      setNoBudget(false);
      fetchBudget();
    } catch (error) {
      setBudgetError(adminErrorMessage(error, "The budget could not be created. Try again."));
    }
  }

  async function handleImportEstimate(estimateId: string) {
    setBudgetError(null);
    try {
      await adminOk(`${apiBase}/import`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ estimateId }),
      });
      setNoBudget(false);
      fetchBudget();
    } catch (error) {
      setBudgetError(adminErrorMessage(error, "The estimate could not be imported. Try again."));
    }
  }

  async function handleUpdateItem(itemId: string, field: string, value: unknown) {
    setBudgetError(null);
    try {
      await adminOk(`${apiBase}/items/${itemId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: value }),
      });
      fetchBudget();
    } catch (error) {
      setBudgetError(adminErrorMessage(error, "The budget line could not be saved. Try again."));
    }
  }

  async function handleAddItem(category: string) {
    if (!newDescription.trim()) return;
    setBudgetError(null);
    try {
      await adminOk(`${apiBase}/items`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, description: newDescription.trim() }),
      });
      setNewDescription("");
      setAddingCategory(null);
      fetchBudget();
    } catch (error) {
      setBudgetError(adminErrorMessage(error, "The budget line could not be added. Try again."));
    }
  }

  async function handleDeleteItem(itemId: string) {
    if (!await confirm({ message: "Delete this line item?", destructive: true })) return;
    setBudgetError(null);
    try {
      await adminOk(`${apiBase}/items/${itemId}`, { method: "DELETE" });
      fetchBudget();
    } catch (error) {
      setBudgetError(adminErrorMessage(error, "The budget line could not be deleted. Try again."));
    }
  }

  async function handleUpdateBudget(field: string, value: number | null) {
    setBudgetError(null);
    try {
      await adminOk(apiBase, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: value }),
      });
      fetchBudget();
    } catch (error) {
      setBudgetError(adminErrorMessage(error, "The budget could not be updated. Try again."));
    }
  }

  async function handleDeleteBudget() {
    if (!await confirm({ message: "Delete entire budget? This removes all line items.", destructive: true })) return;
    setBudgetError(null);
    try {
      await adminOk(apiBase, { method: "DELETE" });
      setBudget(null);
      setNoBudget(true);
    } catch (error) {
      setBudgetError(adminErrorMessage(error, "The budget could not be deleted. Try again."));
    }
  }

  async function handleAddCreatorPackage(castMember: CastMemberOption) {
    setBudgetError(null);
    try {
      await adminOk(`/api/production/projects/${projectId}/cast`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          castMemberId: castMember.id,
          roleType: "INFLUENCER",
          bookingStatus: "CONTACTED",
          bookingSource: "DIRECT",
          paymentStructure: "FLAT_FEE",
          hasDeliverables: true,
          contentApprovalRequired: true,
          releaseFormStatus: "NOT_SENT",
        }),
      });
      setShowCreatorPicker(false);
      setActivePanel("deliver");
      fetchBudget();
    } catch (error) {
      setBudgetError(adminErrorMessage(error, "The creator package could not be added. Try again."));
    }
  }

  function handleReviewCreatorDeal(creatorDealId: string) {
    setActiveCreatorDealId(creatorDealId);
    setActiveCreatorDealTab("overview");
  }

  async function handleRemoveCreatorPackage(creatorDealId: string, displayName: string) {
    if (!await confirm({
      message: `Remove ${displayName} from this project's creator deals? This deletes the cast entry too.`,
      destructive: true,
    })) return;
    setBudgetError(null);
    try {
      await adminOk(`/api/production/projects/${projectId}/cast/${creatorDealId}`, {
        method: "DELETE",
      });
      if (activeCreatorDealId === creatorDealId) setActiveCreatorDealId(null);
      fetchBudget();
    } catch (error) {
      setBudgetError(adminErrorMessage(error, "The creator deal could not be removed. Try again."));
    }
  }

  async function handleCreateDeliverable() {
    if (!deliverableName.trim()) return;
    setBudgetError(null);
    try {
      await adminOk(`/api/production/projects/${projectId}/deliverables`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: deliverableName.trim(),
          platform: deliverablePlatform.trim() || null,
          format: deliverableFormat.trim() || null,
          duration: deliverableDuration.trim() || null,
          dueDate: deliverableDueDate || null,
          status: "NOT_STARTED",
          deliverySpecs: { source: "budget_command_center" },
        }),
      });
      setDeliverableName("");
      setDeliverablePlatform("");
      setDeliverableFormat("");
      setDeliverableDuration("");
      setDeliverableDueDate("");
      setShowDeliverableForm(false);
      setActivePanel("deliver");
      fetchBudget();
    } catch (error) {
      setBudgetError(adminErrorMessage(error, "The deliverable could not be created. Try again."));
    }
  }

  async function handleCreateRightsWindow() {
    if (!rightsDeliverableId || !rightsMediaScope.trim() || !rightsTerritory.trim() || !rightsStart || !rightsEnd) return;
    if (isInvalidBudgetDateRange(rightsStart, rightsEnd)) return;
    setBudgetError(null);
    try {
      await adminOk("/api/traffic/rights-windows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deliverableId: rightsDeliverableId,
          projectId,
          mediaScope: rightsMediaScope.trim(),
          territory: rightsTerritory.trim(),
          // The picked days as they are. The server reads them as days in
          // the workspace's zone; UTC boundaries built here named the day
          // before for the start anywhere west of UTC.
          startsAt: rightsStart,
          endsAt: rightsEnd,
        }),
      });
      setShowRightsForm(false);
      setRightsMediaScope("90-day paid social");
      setRightsTerritory("United States");
      setActivePanel("protect");
      fetchBudget();
    } catch (error) {
      setBudgetError(adminErrorMessage(error, "The rights window could not be created. Try again."));
    }
  }

  async function handleAddSuggestedComponent(description: string) {
    if (!(await confirm({ message: `Add "${description}" as a $0 planning line item in Build?` }))) return;
    setBudgetError(null);
    try {
      await adminOk(`${apiBase}/items`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: "P",
          description,
          rateType: "FLAT",
          rate: 0,
        }),
      });
      fetchBudget();
    } catch (error) {
      setBudgetError(adminErrorMessage(error, "The planning line item could not be added. Try again."));
    }
  }

  function toggleCategory(code: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  }

  const labelClasses = "text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]";
  const thClasses = "px-3 py-2.5 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] text-right whitespace-nowrap font-semibold";

  if (loading) {
    return <div className="p-8 text-center text-muted text-sm">Loading budget...</div>;
  }

  // ── Finance access denied (producer role hits this tab) ──
  // Several finance endpoints correctly return 403 for non-finance roles.
  // Pre-fix this rendered as 9 stacked red error banners + the tab crashed
  // partway through. Now it's a single calm "no access" panel.
  if (financeAccessDenied) {
    return (
      <div className="dashboard-card">
        <div className="dashboard-card-body">
          <div className="text-center py-12 space-y-3">
            <p className="text-white text-sm font-[family-name:var(--font-heading)] uppercase tracking-widest">
              Finance access required
            </p>
            <p className="text-muted text-sm max-w-md mx-auto">
              Your role doesn&apos;t include finance access on this project.
              Ask your admin if you need to see the budget, change orders,
              invoices, or actuals.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // ── Empty State ──
  if (noBudget) {
    return (
      <div className="dashboard-card">
        <div className="dashboard-card-body">
          <div className="text-center py-12 space-y-4">
            {budgetError && (
              <div className="mx-auto max-w-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
                {budgetError}
              </div>
            )}
            <p className="text-muted text-sm">No budget yet for this project.</p>
            <p className="mx-auto max-w-xl text-xs leading-relaxed text-muted">
              The budget is the working number this project is run against:
              line items by department, what has been committed, and what has
              actually been spent. Import from Estimate copies the lines off an
              estimate you already priced, which is the usual start. Create
              Blank Budget gives you an empty sheet to type into instead.
            </p>
            <div className="flex items-center justify-center gap-3">
              <button
                onClick={handleCreateBudget}
                className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-4 py-2 rounded hover:bg-white transition-colors font-[family-name:var(--font-heading)]"
              >
                Create Blank Budget
              </button>
              {estimates.length > 0 && (
                <select
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) handleImportEstimate(e.target.value);
                  }}
                  className="bg-black/60 border border-card-border text-white text-[10px] uppercase tracking-widest px-3 py-2 font-[family-name:var(--font-heading)] focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
                >
                  <option value="">Import from Estimate...</option>
                  {estimates.map((est) => (
                    <option key={est.id} value={est.id}>
                      {est.estimateNumber}: {est.title} ({formatCurrency(est.total)})
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!budget) {
    return budgetError ? (
      <div className="border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
        {budgetError}
      </div>
    ) : null;
  }

  const summary = budgetSummary(budget, budget.burdenProfile);
  const commandCenter = budget.commandCenter;
  const project = commandCenter?.project ?? null;
  const deliverables = commandCenter?.deliverables ?? [];
  const creatorPackages = commandCenter?.creatorPackages ?? [];
  const rightsWindows = commandCenter?.rightsWindows ?? [];
  const commitmentEntries = commandCenter?.commitmentEntries ?? [];
  const revenueEntries = commandCenter?.revenueEntries ?? [];
  const ledgerTotals = commandCenter?.ledgerTotals ?? EMPTY_LEDGER_TOTALS;
  const fundingStatus = commandCenter?.fundingStatus ?? null;
  const vendorQuotes = commandCenter?.vendorQuotes ?? [];
  const actualizationEntries = commandCenter?.actualizationEntries ?? [];
  const forecastCost = summary.margin.isUnloaded
    ? summary.margin.costEstimate
    : summary.margin.costEstimateLoaded;
  const committedTotal = sumCommitments(ledgerTotals.commitments, ["committed", "invoiced"]);
  const actualTotal = Math.max(
    sumCommitments(ledgerTotals.commitments, ["paid"]),
    summary.hasAnyActuals ? summary.totalActual : 0,
  );
  const receivedTotal = sumReceivedRevenue(ledgerTotals.revenue);
  const metrics = computeBudgetFinanceMetrics({
    clientPrice: summary.margin.hasClientPrice ? summary.margin.clientPrice : null,
    forecastCost: forecastCost > 0 ? forecastCost : null,
    committedTotal,
    actualTotal,
    receivedTotal,
    targetMarginPercent: budget.marginTargetPercent ?? DEFAULT_TARGET_MARGIN_PERCENT,
  });
  const normalizedDeliverables = normalizeDeliverables(deliverables);
  const normalizedCreatorPackages = normalizeCreatorPackages(creatorPackages);
  const normalizedRightsWindows = normalizeRightsWindows(rightsWindows);
  const risks = buildBudgetRisks({
    metrics,
    deliverables: normalizedDeliverables,
    creatorPackages: normalizedCreatorPackages,
    rightsWindows: normalizedRightsWindows,
    campaignEndDate: project?.endDate ?? null,
  });
  const clientView = buildClientBudgetView({
    projectTitle: project?.title ?? "Campaign",
    totalPrice: metrics.clientPrice,
    deliverables: normalizedDeliverables,
    rightsWindows: normalizedRightsWindows,
  });
  const isClientView = activePanel === "client";

  // ── Budget Exists ──
  return (
    <div className="space-y-4">
      {budgetError && (
        <div className="border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          {budgetError}
        </div>
      )}
      {!isClientView && (
        <>
          <BudgetFinanceHeader metrics={metrics} />

          <BudgetActionToolbar
            projectId={projectId}
            onCreator={() => setShowCreatorPicker(true)}
            onImportTemplate={() => setShowTemplateImport(true)}
            onImportExcel={() => setShowImportExcel(true)}
            onDeliverable={() => setShowDeliverableForm(true)}
            onRights={() => setShowRightsForm(true)}
            onVendorQuote={() => setActivePanel("close")}
            onCrewDay={() => handleAddSuggestedComponent("Crew Day")}
            onEquipmentPackage={() => handleAddSuggestedComponent("Equipment Package")}
            onChangeOrder={() => setActivePanel("protect")}
            onReimbursable={() => handleAddSuggestedComponent("Reimbursable Expense")}
            onShareBudget={() => setShowBudgetShare(true)}
            onSaturationUpdated={() => {
              void fetchBudget();
              void fetchActuals();
            }}
            onSheetsPreview={(preview) => {
              setSheetsPreview(preview);
              setShowImportExcel(true);
            }}
          />

          {/* Surfaces the at-start deposit (and final balance) as a one-click
              action right where a producer opens the budget. Renders nothing
              when there is no smart action to take; the toolbar's "Invoice
              Client" link above remains the manual entry, so showManualEntry is
              false to avoid duplicating that destination. */}
          <div className="mt-3 print:hidden">
            <BillingActionsCard projectId={projectId} showManualEntry={false} />
          </div>
        </>
      )}

      {isClientView ? (
        <>
          <div className="flex justify-end print:hidden">
            <button onClick={() => setActivePanel("scope")} className={COMMAND_BUTTON_CLASSES}>
              Back to Budget
            </button>
          </div>
          <ClientCommandPanel clientView={clientView} project={project} />
        </>
      ) : (
        <>
          <BudgetCommandTabs activePanel={activePanel} onChange={setActivePanel} />

          <div className="space-y-4">
              {activePanel === "scope" && (
                <ScopeCommandPanel
                  project={project}
                  metrics={metrics}
                  deliverables={normalizedDeliverables}
                  rightsWindows={normalizedRightsWindows}
                />
              )}

              {activePanel === "deliver" && (
                <>
                  <DeliverCommandPanel
                    budgetLineItems={budget.lineItems}
                    creatorPackages={normalizedCreatorPackages}
                    deliverables={deliverables}
                    normalizedDeliverables={normalizedDeliverables}
                    normalizedRightsWindows={normalizedRightsWindows}
                    risks={risks}
                    targetMarginPercent={metrics.targetMarginPercent}
                    activeCreatorDealId={activeCreatorDealId}
                    activeCreatorDealTab={activeCreatorDealTab}
                    onReviewCreator={handleReviewCreatorDeal}
                    onCloseReview={() => setActiveCreatorDealId(null)}
                    onChangeCreatorTab={setActiveCreatorDealTab}
                    onAddDeliverable={() => setShowDeliverableForm(true)}
                    onExtendUsage={() => setShowRightsForm(true)}
                    onRemoveCreator={handleRemoveCreatorPackage}
                    expanded={creatorEngineExpanded}
                    onToggleExpanded={() => setCreatorEngineExpanded((v) => !v)}
                  />
                  <FundingSection
                    projectId={projectId}
                    fundingStatus={funding}
                    onActed={fetchFunding}
                  />
                </>
              )}

              {activePanel === "protect" && (
                <ProtectCommandPanel
                  rightsWindows={rightsWindows}
                  normalizedRightsWindows={normalizedRightsWindows}
                  creatorPackages={normalizedCreatorPackages}
                  risks={risks}
                />
              )}

              {activePanel === "close" && (
                <>
                  <CloseCommandPanel
                    projectId={projectId}
                    metrics={metrics}
                    budget={budget}
                    commitmentEntries={commitmentEntries}
                    revenueEntries={revenueEntries}
                    ledgerTotals={ledgerTotals}
                    fundingStatus={fundingStatus}
                    vendorQuotes={vendorQuotes}
                    actualizationEntries={actualizationEntries}
                  />
                  <ActualsSection
                    projectId={projectId}
                    entries={actuals}
                    onActed={fetchActuals}
                  />
                </>
              )}

          {activePanel === "build" && (
            <>
      {/* Deal Header: revenue side of the budget */}
      <DealHeader
        budget={budget}
        summary={summary}
        onSave={(field, value) => handleUpdateBudget(field, value)}
      />

      {/* What-If Calculator: model adds without committing */}
      <WhatIfPanel budget={budget} baseSummary={summary} projectId={projectId} />

      {/* Bank charges coded to this project and deposits matched to its invoices. */}
      <ProjectBankActivityPanel projectId={projectId} />

      {/* Category Sections */}
      {AICP_CATEGORIES.map((cat) => {
        const items = budget.lineItems.filter((i) => i.category === cat.code);
        const catTotals = categoryTotals(budget.lineItems, cat.code);
        const isCollapsed = collapsed.has(cat.code);
        const hasItems = items.length > 0;

        return (
          <div key={cat.code} className="dashboard-card overflow-hidden">
            {/* Category Header */}
            <button
              onClick={() => toggleCategory(cat.code)}
              className="w-full px-5 py-3.5 bg-black/40 flex items-center gap-4 hover:bg-black/60 transition-colors text-left"
            >
              <span className="text-muted text-sm w-3 flex-shrink-0">{isCollapsed ? "+" : "−"}</span>
              <span className="text-sm uppercase tracking-widest text-steel font-[family-name:var(--font-heading)] font-bold flex-shrink-0 w-8">
                {cat.code}
              </span>
              <span className="text-sm text-white font-[family-name:var(--font-heading)] uppercase tracking-wider flex-1 truncate">
                {cat.name}
              </span>
              <span className="text-[10px] uppercase tracking-widest text-muted/60 tabular-nums flex-shrink-0">
                {items.length} {items.length === 1 ? "item" : "items"}
              </span>
              {catTotals.hasActuals && (
                <span className="text-sm text-muted tabular-nums flex-shrink-0 hidden md:inline-block">
                  Working {formatCurrency(catTotals.actual)}
                </span>
              )}
              <span className={`text-base tabular-nums flex-shrink-0 ${hasItems ? "text-white font-semibold" : "text-muted"}`}>
                {formatCurrency(catTotals.grandTotal)}
              </span>
            </button>

            {/* Line Items Table */}
            {!isCollapsed && (
              <div
                role="region"
                aria-label="Budget line items, scroll horizontally to see all columns"
                tabIndex={0}
                className="overflow-x-auto"
              >
                <p className="md:hidden mb-2 px-2 text-[10px] uppercase tracking-widest text-chrome">
                  Swipe to see all columns &rarr;
                </p>
                <p className="sticky left-0 mb-2 px-2 text-[10px] leading-snug text-muted/70">
                  Mkup % is added on top of Estimated and lands in Grand Total,
                  the client-facing number. Mkup $ is the same markup in
                  dollars: type there instead and it works the percent out for
                  you.
                </p>
                <table className="w-full min-w-[1440px]">
                  <thead>
                    <tr className="border-b border-card-border/40 bg-black/20">
                      <th scope="col" className={`${thClasses} text-left sticky left-0 z-10 bg-card w-[240px]`}>Description</th>
                      <th scope="col" className={`${thClasses} w-[90px]`}>Rate</th>
                      <th scope="col" className={`${thClasses} w-[80px]`}>Type</th>
                      <th scope="col" className={`${thClasses} w-[70px]`}>Qty</th>
                      <th scope="col" className={`${thClasses} w-[70px]`}>Days</th>
                      <th scope="col" className={`${thClasses} w-[100px]`}>Subtotal</th>
                      <th scope="col" className={`${thClasses} w-[90px]`}>OT Rate</th>
                      <th scope="col" className={`${thClasses} w-[70px]`}>OT Hrs</th>
                      <th scope="col" className={`${thClasses} w-[100px]`}>Estimated</th>
                      <th scope="col" className={`${thClasses} w-[80px]`} title={BUDGET_FIELD_HELP.lineMarkupPercent}>Mkup %</th>
                      <th scope="col" className={`${thClasses} w-[90px]`} title={BUDGET_FIELD_HELP.lineMarkupDollars}>Mkup $</th>
                      <th scope="col" className={`${thClasses} w-[110px]`}>Grand Total</th>
                      <th scope="col" className={`${thClasses} w-[110px]`} title="Producer-entered. Realized cash shows on the Finance tab.">Actual So Far</th>
                      <th scope="col" className={`${thClasses} w-[100px]`}>Variance</th>
                      <th scope="col" className={`${thClasses} w-[40px]`}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {hasItems ? (
                      items.map((item) => (
                        <LineItemRow
                          key={item.id}
                          item={item}
                          projectId={projectId}
                          onUpdate={(field, value) => handleUpdateItem(item.id, field, value)}
                          onDelete={() => handleDeleteItem(item.id)}
                        />
                      ))
                    ) : (
                      <tr>
                        <td colSpan={15} className="px-5 py-4 text-sm text-muted/70">
                          No line items in this category yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>

                {/* Add Line Item: full-width dashed button inside the category */}
                <div className="px-3 pt-2 pb-3 sticky left-0">
                  {addingCategory === cat.code ? (
                    <div className="flex items-center gap-2 px-3 py-2 border border-steel/60 bg-black/40 rounded">
                      <input aria-label="Line item description..."
                        ref={addInputRef}
                        type="text"
                        value={newDescription}
                        onChange={(e) => setNewDescription(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleAddItem(cat.code);
                          if (e.key === "Escape") {
                            setAddingCategory(null);
                            setNewDescription("");
                          }
                        }}
                        placeholder="Line item description..."
                        className="flex-1 bg-transparent text-[15px] text-white px-1 py-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 placeholder:text-muted/40"
                      />
                      <button
                        onClick={() => handleAddItem(cat.code)}
                        className="text-[11px] uppercase tracking-widest bg-steel text-black px-3 py-1.5 rounded hover:bg-white transition-colors font-[family-name:var(--font-heading)]"
                      >
                        Add
                      </button>
                      <button
                        onClick={() => { setAddingCategory(null); setNewDescription(""); }}
                        className="text-[11px] uppercase tracking-widest text-muted hover:text-white transition-colors font-[family-name:var(--font-heading)]"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setAddingCategory(cat.code)}
                      className="w-full px-4 py-2.5 border border-dashed border-card-border/50 hover:border-steel hover:bg-white/[0.02] text-[12px] uppercase tracking-widest text-muted hover:text-steel transition-colors font-[family-name:var(--font-heading)] rounded text-left"
                    >
                      + Add line item to {cat.code}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}

      {/* Budget Summary Footer */}
      <div className="dashboard-card">
        <div className="dashboard-card-header">
          <h2 className={labelClasses}>Budget Summary</h2>
        </div>
        <div className="dashboard-card-body">
          <div className="space-y-2">
            <SummaryRow label={`Above-the-Line (${AICP_CATEGORIES.filter(c => c.lineType === "ATL").map(c => c.code).join(",")})`} value={formatCurrency(summary.atlSubtotal)} />
            <SummaryRow label={`Below-the-Line`} value={formatCurrency(summary.btlSubtotal)} />
            <p className="text-[10px] leading-snug text-muted/70">
              {BUDGET_FIELD_HELP.aicpCategory}
            </p>
            <div className="border-t border-card-border/30 my-2" />
            <SummaryRow label="Subtotal" value={formatCurrency(summary.subtotal)} bold />

            <PercentRow
              label="Insurance"
              fieldKey="insurancePercent"
              percent={budget.insurancePercent}
              amount={summary.insuranceAmount}
              onSave={(v) => handleUpdateBudget("insurancePercent", v)}
            />
            <PercentRow
              label="Contingency"
              fieldKey="contingencyPercent"
              percent={budget.contingencyPercent}
              amount={summary.contingencyAmount}
              onSave={(v) => handleUpdateBudget("contingencyPercent", v)}
            />
            <PercentRow
              label="Production Fee"
              fieldKey="productionFeePercent"
              percent={budget.productionFeePercent}
              amount={summary.productionFeeAmount}
              onSave={(v) => handleUpdateBudget("productionFeePercent", v)}
            />

            <div className="border-t border-card-border my-2" />
            <SummaryRow label="Grand Total" value={formatCurrency(summary.grandTotal)} bold />

            {summary.hasAnyActuals && (
              <>
                <SummaryRow label="Total Actual So Far" value={formatCurrency(summary.totalActual)} />
                <div className="flex items-center justify-between">
                  <span className={labelClasses}>Variance</span>
                  {(() => {
                    const v = formatVariance(summary.totalVariance);
                    return <span className={`text-sm font-semibold tabular-nums ${v.color}`}>{v.text}</span>;
                  })()}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Change Orders: formal scope shifts with cost exposure */}
      <ChangeOrdersPanel
        projectId={projectId}
        changeOrders={changeOrders}
      />

      {/* Burn: day-by-day pace, projected end-of-shoot, hot costs */}
      <BurnSection report={burnReport} />

      {/* Commitments: unified ledger plus vendor pipeline */}
      <CommitmentsSection
        projectId={projectId}
        ledger={commitmentLedger}
        pipeline={vendorPipeline}
      />

      {/* Overage: cost pressure through the 5-step disclosure ladder */}
      <OverageSection
        projectId={projectId}
        budgetLineItems={budget.lineItems}
        requests={overageRequests}
        onActed={fetchOverageRequests}
      />

      {/* Import + Delete actions */}
      <div className="flex items-center justify-between">
        {estimates.length > 0 && (
          <select
            defaultValue=""
            onChange={(e) => {
              if (e.target.value) handleImportEstimate(e.target.value);
            }}
            className="bg-black/60 border border-card-border text-muted text-[10px] uppercase tracking-widest px-3 py-1.5 font-[family-name:var(--font-heading)] focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
          >
            <option value="">Import from Estimate...</option>
            {estimates.map((est) => (
              <option key={est.id} value={est.id}>
                {est.estimateNumber}: {est.title}
              </option>
            ))}
          </select>
        )}
        <button
          onClick={handleDeleteBudget}
          className="text-muted hover:text-red-400 text-[10px] uppercase tracking-widest transition-colors font-[family-name:var(--font-heading)]"
        >
          Delete Budget
        </button>
      </div>
            </>
          )}
        </div>
        </>
      )}

	      {showCreatorPicker && (
	        <CastSelector
          excludeIds={creatorPackages.map((pkg) => pkg.castMemberId)}
          onSelect={handleAddCreatorPackage}
          onClose={() => setShowCreatorPicker(false)}
        />
      )}

      {showDeliverableForm && (
        <DeliverableQuickAddModal
          title={deliverableName}
          platform={deliverablePlatform}
          format={deliverableFormat}
          duration={deliverableDuration}
          dueDate={deliverableDueDate}
          onTitleChange={setDeliverableName}
          onPlatformChange={setDeliverablePlatform}
          onFormatChange={setDeliverableFormat}
          onDurationChange={setDeliverableDuration}
          onDueDateChange={setDeliverableDueDate}
          onClose={() => setShowDeliverableForm(false)}
          onSave={handleCreateDeliverable}
        />
      )}

      {showRightsForm && (
        <RightsQuickAddModal
          deliverables={deliverables}
          deliverableId={rightsDeliverableId}
          mediaScope={rightsMediaScope}
          territory={rightsTerritory}
          startsAt={rightsStart}
          endsAt={rightsEnd}
          onDeliverableChange={setRightsDeliverableId}
          onMediaScopeChange={setRightsMediaScope}
          onTerritoryChange={setRightsTerritory}
          onStartsAtChange={setRightsStart}
          onEndsAtChange={setRightsEnd}
          onClose={() => setShowRightsForm(false)}
          onSave={handleCreateRightsWindow}
        />
      )}

      {showBudgetShare && (
        <ShareBudgetPanel
          projectId={projectId}
          onClose={() => setShowBudgetShare(false)}
        />
      )}
      {showTemplateImport && (
        <TemplateImportModal
          onClose={() => setShowTemplateImport(false)}
          onAddComponent={(description) => {
            setShowTemplateImport(false);
            handleAddSuggestedComponent(description);
          }}
        />
      )}
      {showImportExcel && (
        <ImportExcelModal
          projectId={projectId}
          confirm={confirm}
          initialPreview={sheetsPreview}
          onClose={() => {
            setShowImportExcel(false);
            setSheetsPreview(null);
          }}
          onImported={() => {
            setShowImportExcel(false);
            setSheetsPreview(null);
            setNoBudget(false);
            fetchBudget();
          }}
        />
      )}
      {ConfirmDialogEl}
    </div>
  );
}

// Both sum the aggregate rows from ledgerTotals. Feeding them a capped entry
// list is how the margin used to describe 200 rows and call it the project.
function sumCommitments(totals: CommandLedgerTotals["commitments"], stages: string[]) {
  return totals
    .filter((row) => stages.includes(row.lifecycleStage))
    .reduce((sum, row) => sum + row.amount, 0);
}

function sumReceivedRevenue(totals: CommandLedgerTotals["revenue"]) {
  return totals
    .filter((row) => row.lifecycleStage === "paid")
    .reduce((sum, row) => sum + row.amountCents / 100, 0);
}

function normalizeDeliverables(deliverables: CommandDeliverable[]): RiskDeliverable[] {
  return deliverables.map((deliverable) => ({
    id: deliverable.id,
    name: deliverable.title,
    platform: deliverable.platform,
    owner: null,
    dueDate: deliverable.dueDate,
    status: deliverable.status,
    clientPrice: null,
    internalCost: null,
    rightsStatus:
      deliverable.rightsWindows && deliverable.rightsWindows.length > 0
        ? deliverable.rightsWindows.map((right) => right.mediaScope).join(", ")
        : null,
    revisionRound: deliverable.versions?.[0]?.versionNumber ?? null,
    includedRevisionRounds: 2,
  }));
}

function normalizeCreatorPackages(packages: CommandCreatorPackage[]): NormalizedCreatorPackage[] {
  return packages.map((pkg) => {
    const internalCost = pkg.totalFeeCents != null ? pkg.totalFeeCents / 100 : null;
    const platforms = Array.from(
      new Set([
        ...pkg.deliverables.map((deliverable) => deliverable.platform),
        pkg.castMember.primaryPlatform,
      ].filter(Boolean) as string[]),
    );
    return {
      id: pkg.id,
      creatorName: pkg.castMember.name,
      handle: pkg.castMember.instagramHandle ?? pkg.castMember.tiktokHandle ?? pkg.castMember.youtubeHandle,
      baseFee: internalCost,
      usageFee: null,
      whitelistingFee: null,
      exclusivityFee: null,
      rawFootageFee: null,
      paidSocialAllowed: pkg.paidSocialAllowed,
      organicSocialAllowed: pkg.organicSocialAllowed,
      whitelistingPermitted: pkg.whitelistingPermitted,
      rawFootageIncluded: pkg.contentOwnership === "WORK_FOR_HIRE",
      exclusivityType: pkg.exclusivityType,
      usageDuration: pkg.usageDuration,
      contractStatus: pkg.releaseFormStatus === "SIGNED" ? "SIGNED" : pkg.releaseFormStatus,
      deliverableCount: pkg.deliverables.length,
      platforms,
      creatorType: pkg.roleType === "INFLUENCER" ? "Creator / Influencer" : statusLabel(pkg.roleType),
      audienceEstimate: pkg.castMember.followerCount,
      engagementEstimate: pkg.castMember.engagementRate,
      internalCost,
      clientPrice: null,
      margin: null,
      deliverables: pkg.deliverables,
      bookingStatus: pkg.bookingStatus,
      paymentStatus: pkg.paymentNotes ? "Tracked" : "Not set",
      paymentStructure: pkg.paymentStructure,
      dayRate: pkg.dayRateCents != null ? pkg.dayRateCents / 100 : null,
      w9Status: pkg.w9Status,
      releaseFormStatus: pkg.releaseFormStatus,
      contentApprovalRequired: pkg.contentApprovalRequired,
      maxRevisionRounds: pkg.maxRevisionRounds,
      usageTerritory: pkg.usageTerritory,
      usageDurationStart: pkg.usageDurationStart,
      darkPostingPermitted: pkg.darkPostingPermitted,
      brandWebsiteAllowed: pkg.brandWebsiteAllowed,
      emailMarketingAllowed: pkg.emailMarketingAllowed,
      oohAllowed: pkg.oohAllowed,
      broadcastAllowed: pkg.broadcastAllowed,
      modificationRights: pkg.modificationRights,
      contentOwnership: pkg.contentOwnership,
      exclusivityCategory: pkg.exclusivityCategory,
      exclusivityWindow: pkg.exclusivityWindow,
      exclusivityPlatformScope: pkg.exclusivityPlatformScope,
      ftcDisclosureRequired: pkg.ftcDisclosureRequired,
      ndaRequired: pkg.ndaRequired,
      ndaSigned: pkg.ndaSigned,
      killFeeStructure: pkg.killFeeStructure,
      travelRequired: pkg.travelRequired,
      lodgingDetails: pkg.lodgingDetails,
      paymentNotes: pkg.paymentNotes,
    };
  });
}

function normalizeRightsWindows(windows: CommandRightsWindow[]): RiskRightsWindow[] {
  return windows.map((window) => {
    const scope = window.mediaScope.toLowerCase();
    return {
      id: window.id,
      deliverableId: window.deliverableId,
      deliverableName: window.deliverable?.title ?? null,
      mediaScope: window.mediaScope,
      territory: window.territory,
      startsAt: window.startsAt,
      endsAt: window.endsAt,
      paidUsage: scope.includes("paid") || scope.includes("ads"),
      whitelisting: scope.includes("whitelist") || scope.includes("spark") || scope.includes("partnership"),
      exclusivity: scope.includes("exclusive"),
      rawFootage: scope.includes("raw"),
      clientPrice: null,
      internalCost: null,
    };
  });
}

function money(value: number | null | undefined) {
  if (value == null) return "Not set";
  return formatCurrency(value);
}

function percent(value: number | null | undefined) {
  if (value == null) return "Not set";
  return `${value.toFixed(1)}%`;
}

function statusLabel(value: string | null | undefined) {
  if (!value) return "Not set";
  return value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (char) => char.toUpperCase());
}

function severityTone(severity: string) {
  if (severity === "critical" || severity === "high") return "border-red-500/40 bg-red-500/10";
  if (severity === "warning") return "border-amber-400/40 bg-amber-400/10";
  return "border-steel/40 bg-steel/10";
}

function BudgetFinanceHeader({ metrics }: { metrics: BudgetFinanceMetrics }) {
  return (
    <div className="sticky top-0 z-30 border-b border-card-border/80 bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/95 px-4 py-3">
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <HeaderMetric label="Contracted" value={money(metrics.clientPrice)} />
        <HeaderMetric label="Forecast" value={money(metrics.forecastCost)} />
        <HeaderMetric
          label="Margin"
          value={metrics.projectedMargin == null ? "Not set" : `${formatCurrency(metrics.projectedMargin)} / ${percent(metrics.marginPercent)}`}
          tone={!metrics.hasConfiguredTarget || metrics.marginPercent == null ? "neutral" : metrics.marginPercent < metrics.targetMarginPercent ? "warn" : "good"}
        />
        <HeaderMetric label="Committed" value={formatCurrency(metrics.committedTotal)} />
        <HeaderMetric label="Actuals" value={formatCurrency(metrics.actualTotal)} />
        <HeaderMetric label="Cash" value={money(metrics.cashPosition)} tone={metrics.cashPosition != null && metrics.cashPosition < 0 ? "warn" : "neutral"} />
      </div>
    </div>
  );
}

function HeaderMetric({ label, value, tone = "neutral" }: { label: string; value: string; tone?: "neutral" | "good" | "warn" }) {
  const toneClass = tone === "good" ? "text-green-300" : tone === "warn" ? "text-amber-300" : "text-white";
  return (
    <div className="min-w-0">
      <p className="text-[9px] uppercase tracking-widest text-muted/70 font-[family-name:var(--font-heading)]">{label}</p>
      <p className={`text-sm font-semibold tabular-nums truncate ${toneClass}`}>{value}</p>
    </div>
  );
}

/**
 * One door for everything you add to a budget.
 *
 * This used to be a row of buttons (Add Creator Deal, Invoice Client, Import
 * Template, Import from Excel) beside a "More" dropdown of eight, twelve add
 * affordances across one bar. Every action still runs exactly what it ran
 * before; only the trigger changed to a single Add sheet, the same
 * DialogShell + SourceRow pattern the list pages and the project shell use.
 *
 * Sharing a budget is not an add, so it stays its own button beside Add. The
 * per-category "+ Add line item" control inside the build table also stays: it
 * is the fast inline path, contextual to each category, not toolbar scatter.
 */
function BudgetActionToolbar({
  projectId,
  onCreator,
  onImportTemplate,
  onImportExcel,
  onDeliverable,
  onRights,
  onVendorQuote,
  onCrewDay,
  onEquipmentPackage,
  onChangeOrder,
  onReimbursable,
  onShareBudget,
  onSheetsPreview,
  onSaturationUpdated,
}: {
  projectId: string;
  onCreator: () => void;
  onImportTemplate: () => void;
  onImportExcel: () => void;
  onDeliverable: () => void;
  onRights: () => void;
  onVendorQuote: () => void;
  onCrewDay: () => void;
  onEquipmentPackage: () => void;
  onChangeOrder: () => void;
  onReimbursable: () => void;
  onShareBudget: () => void;
  onSheetsPreview: (preview: SheetsImportPreview) => void;
  onSaturationUpdated: () => void;
}) {
  const [open, setOpen] = useState(false);

  const sources: Array<{ name: string; detail: string; cta: string; run: () => void }> = [
    { name: "Creator deal", cta: "Add", detail: "Add a creator or influencer deal to the budget.", run: onCreator },
    { name: "Crew day", cta: "Add", detail: "Add a crew day line to the build.", run: onCrewDay },
    { name: "Equipment package", cta: "Add", detail: "Add an equipment package line to the build.", run: onEquipmentPackage },
    { name: "Reimbursable expense", cta: "Add", detail: "Add a pass-through cost you will bill back.", run: onReimbursable },
    { name: "Deliverable", cta: "Add", detail: "Add a finished asset the client is owed.", run: onDeliverable },
    { name: "Usage right", cta: "Add", detail: "Add a usage or licensing window.", run: onRights },
    { name: "Change order", cta: "Open", detail: "Open Protect to log a change to the approved budget.", run: onChangeOrder },
    { name: "Vendor cost", cta: "Open", detail: "Open Close to record what a vendor actually charged.", run: onVendorQuote },
    { name: "Template", cta: "Import", detail: "Start from a saved budget template.", run: onImportTemplate },
    { name: "Excel sheet", cta: "Import", detail: "Bring budget lines in from a spreadsheet.", run: onImportExcel },
  ];

  function fire(run: () => void) {
    setOpen(false);
    run();
  }

  return (
    <div className="flex flex-wrap gap-2 print:hidden">
      <button type="button" hidden data-project-add-door onClick={() => setOpen(true)} />
      <button onClick={onShareBudget} className={COMMAND_BUTTON_CLASSES}>Share Budget</button>
      <GoogleSheetsMenu projectId={projectId} buttonClassName={COMMAND_BUTTON_CLASSES} onImportPreview={onSheetsPreview} />
      <SaturationUpdateButton projectId={projectId} buttonClassName={COMMAND_BUTTON_CLASSES} onUpdated={onSaturationUpdated} />

      <DialogShell
        open={open}
        onClose={() => setOpen(false)}
        title="Add to this budget"
        description="Pick what you are adding. The line-item add on each category stays where it is."
      >
        <ul className="divide-y divide-card-border">
          {sources.map((source) => (
            <SourceRow
              key={source.name}
              name={source.name}
              detail={source.detail}
              action={
                <button type="button" onClick={() => fire(source.run)} className={sheetActionClasses}>
                  {source.cta}
                </button>
              }
            />
          ))}
          <SourceRow
            name="Client invoice"
            detail="Bill the client for work on this project."
            action={
              <Link
                href={`/app/documents/new?template=client-invoice&projectId=${projectId}`}
                onClick={() => setOpen(false)}
                className={sheetActionClasses}
              >
                Bill
              </Link>
            }
          />
        </ul>
      </DialogShell>
    </div>
  );
}

function BudgetCommandTabs({ activePanel, onChange }: { activePanel: BudgetPanel; onChange: (panel: BudgetPanel) => void }) {
  const panels: Array<{ id: BudgetPanel; label: string; helper: string }> = [
    { id: "scope", label: "Scope", helper: "What was sold" },
    { id: "build", label: "Build", helper: "What it costs" },
    { id: "deliver", label: "Deliver", helper: "Who owes what" },
    { id: "protect", label: "Protect", helper: "Rights and risk" },
    { id: "close", label: "Close", helper: "Actuals and cash" },
    { id: "client", label: "Client View", helper: "External package" },
  ];
  return (
    <div className="dashboard-card">
      <div className="dashboard-card-body py-2">
        <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
          {panels.map((panel) => (
            <button
              key={panel.id}
              onClick={() => onChange(panel.id)}
              className={`text-left border rounded px-3 py-2 transition-colors ${activePanel === panel.id ? "border-steel bg-steel/10 text-white" : "border-card-border bg-black/20 text-muted hover:text-white"}`}
            >
              <span className="block text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">{panel.label}</span>
              <span className="block text-[10px] mt-1">{panel.helper}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function CommandMetric({ label, value, subValue, toneClass }: { label: string; value: string; subValue?: string; toneClass?: string }) {
  return (
    <div className="dashboard-card">
      <div className="dashboard-card-body py-3">
        <p className={COMMAND_LABEL_CLASSES}>{label}</p>
        <p className={`text-white text-lg font-semibold tabular-nums mt-1 ${toneClass ?? ""}`}>{value}</p>
        {subValue && <p className="text-[10px] text-muted mt-1">{subValue}</p>}
      </div>
    </div>
  );
}

function ScopeCommandPanel({
  project,
  metrics,
  deliverables,
  rightsWindows,
}: {
  project: CommandProject | null;
  metrics: BudgetFinanceMetrics;
  deliverables: RiskDeliverable[];
  rightsWindows: RiskRightsWindow[];
}) {
  return (
    <div className="dashboard-card">
      <div className="dashboard-card-header">
        <h2 className={COMMAND_LABEL_CLASSES}>Scope</h2>
      </div>
      <div className="dashboard-card-body space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <CommandMetric label="Project" value={project?.title ?? "Untitled"} />
          <CommandMetric label="Client" value={project?.clientName ?? "Not set"} />
          <CommandMetric label="Campaign Type" value={statusLabel(project?.projectType ?? "commercial")} />
          <CommandMetric label="Production Window" value={`${formatDateLabel(project?.startDate)} to ${formatDateLabel(project?.endDate)}`} />
          <CommandMetric label="Phase" value={statusLabel(project?.phase)} />
          <CommandMetric label="Client Budget" value={money(metrics.clientPrice)} />
        </div>
        {deliverables.length === 0 ? (
          <EmptyState
            title="No deliverables yet."
            detail="A deliverable is one finished asset the client is owed: a hero cut, a cutdown, a stills set. The project's + Add starts one. Everything downstream hangs off them, so Post tracks versions, QC passes, and rights windows per deliverable and has nothing to track until they exist."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {deliverables.slice(0, 8).map((deliverable) => (
              <div key={deliverable.id} className="border border-card-border rounded p-3 bg-black/20">
                <p className="text-white text-sm font-semibold">{deliverable.name}</p>
                <p className="text-muted text-xs mt-1">{deliverable.platform ?? "Platform not set"} / {statusLabel(deliverable.status)} / {deliverable.rightsStatus ?? "Rights missing"}</p>
              </div>
            ))}
          </div>
        )}
        <div className="border border-card-border rounded p-3 bg-black/20">
          <p className={COMMAND_LABEL_CLASSES}>Usage Summary</p>
          <p className="text-muted text-sm mt-2">{rightsWindows.length > 0 ? rightsWindows.map((right) => right.mediaScope).join(", ") : "Usage rights not set yet."}</p>
        </div>
      </div>
    </div>
  );
}

function DeliverCommandPanel({
  budgetLineItems,
  creatorPackages,
  deliverables,
  normalizedDeliverables,
  normalizedRightsWindows,
  risks,
  targetMarginPercent,
  activeCreatorDealId,
  activeCreatorDealTab,
  onReviewCreator,
  onCloseReview,
  onChangeCreatorTab,
  onAddDeliverable,
  onExtendUsage,
  onRemoveCreator,
  expanded,
  onToggleExpanded,
}: {
  budgetLineItems: BudgetLineItemEntry[];
  creatorPackages: NormalizedCreatorPackage[];
  deliverables: CommandDeliverable[];
  normalizedDeliverables: RiskDeliverable[];
  normalizedRightsWindows: RiskRightsWindow[];
  risks: BudgetRisk[];
  targetMarginPercent: number;
  activeCreatorDealId: string | null;
  activeCreatorDealTab: CreatorDealTab;
  onReviewCreator: (creatorDealId: string) => void;
  onCloseReview: () => void;
  onChangeCreatorTab: (tab: CreatorDealTab) => void;
  onAddDeliverable: () => void;
  onExtendUsage: () => void;
  onRemoveCreator: (creatorDealId: string, displayName: string) => void;
  expanded: boolean;
  onToggleExpanded: () => void;
}) {
  const activeCreatorDeal = creatorPackages.find((pkg) => pkg.id === activeCreatorDealId) ?? null;
  const financeSummary = computeCreatorFinanceSummary(creatorPackages);
  return (
    <div className="space-y-4">
      <div className="dashboard-card">
        <div className="dashboard-card-header items-center">
          <button
            type="button"
            onClick={onToggleExpanded}
            aria-expanded={expanded}
            className="flex flex-1 items-center gap-3 text-left"
          >
            <span
              className={`inline-block text-muted transition-transform ${expanded ? "rotate-90" : ""}`}
              aria-hidden
            >
              ▸
            </span>
            <div>
              <h2 className={COMMAND_LABEL_CLASSES}>Creator Deals</h2>
              <p className="text-muted text-sm mt-1">
                {financeSummary.count} creator deals / {compactMoney(financeSummary.owed)} owed / {compactMoney(financeSummary.billable)} billable / {percent(financeSummary.marginPercent)} margin / {financeSummary.paymentItems} payment items / {financeSummary.rightsItems} rights items
              </p>
            </div>
          </button>
        </div>
        {expanded && (
          <div className="dashboard-card-body pt-0">
            {creatorPackages.length === 0 ? (
              <EmptyState
                title="No creator deals yet."
                detail="A creator deal is a package bought from an influencer or creator rather than paid as a crew day: their fee, the usage you get, and what they owe you. The project's + Add starts one: Creator deal from scratch, or Template to fill it from a package you have already agreed."
              />
            ) : (
              <div
                role="region"
                aria-label="Creator deals, scroll horizontally to see all columns"
                tabIndex={0}
                className="overflow-x-auto border border-card-border/70"
              >
                <p className="md:hidden mb-2 px-2 pt-2 text-[10px] uppercase tracking-widest text-chrome">
                  Swipe to see all columns &rarr;
                </p>
                <table className="w-full min-w-[1000px]">
                  <thead className="bg-black/30">
                    <tr>
                      {["Creator", "Deal", "Status", "Owed", "Billable", "Margin", "Rights", "Next", ""].map((header, idx) => (
                        <th scope="col" key={`${header}-${idx}`} className={`px-3 py-2 text-[9px] uppercase tracking-widest text-muted/60 font-[family-name:var(--font-heading)] ${header === "Creator" || header === "Deal" || header === "Status" ? "text-left" : "text-right"}`}>
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {creatorPackages.map((pkg) => {
                      const economics = computeCreatorDealEconomics(pkg);
                      const rights = creatorRightsVerdict(pkg);
                      const status = creatorDealStatus(pkg, rights);
                      const displayName = creatorDisplayName(pkg);
                      return (
                        <tr key={pkg.id} className="border-t border-card-border/30 hover:bg-white/[0.03]">
                          <td className="px-3 py-3 text-left align-middle">
                            <p className="text-white text-sm font-semibold">{displayName}</p>
                            <p className="text-muted text-[11px]">{pkg.audienceEstimate ? `${pkg.audienceEstimate.toLocaleString()} audience` : statusLabel(pkg.creatorType)}</p>
                          </td>
                          <td className="px-3 py-3 text-left align-middle text-muted text-sm">{creatorDealLabel(pkg)}</td>
                          <td className="px-3 py-3 text-left align-middle text-muted text-sm">{status}</td>
                          <td className="px-3 py-3 text-right align-middle text-white text-sm tabular-nums">{money(economics.creatorPayout)}</td>
                          <td className="px-3 py-3 text-right align-middle text-white text-sm tabular-nums">{money(economics.clientBillable)}</td>
                          <td className="px-3 py-3 text-right align-middle text-white text-sm tabular-nums">{percent(economics.marginPercent)}</td>
                          <td className="px-3 py-3 text-right align-middle">
                            <StatusChip label={rights.label} tone={rights.tone} />
                          </td>
                          <td className="px-3 py-3 text-right align-middle">
                            <button type="button" onClick={() => onReviewCreator(pkg.id)} className={COMMAND_BUTTON_CLASSES}>Review</button>
                          </td>
                          <td className="px-3 py-3 text-right align-middle">
                            <button
                              type="button"
                              onClick={() => onRemoveCreator(pkg.id, displayName)}
                              className="text-[10px] uppercase tracking-widest text-muted hover:text-red-400 transition-colors font-[family-name:var(--font-heading)]"
                              title={`Remove ${displayName}`}
                            >
                              Remove
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {activeCreatorDeal && (
        <CreatorDealDrawer
          creatorDeal={activeCreatorDeal}
          budgetLineItems={budgetLineItems}
          deliverables={deliverables}
          normalizedDeliverables={normalizedDeliverables}
          normalizedRightsWindows={normalizedRightsWindows}
          risks={risks}
          targetMarginPercent={targetMarginPercent}
          activeTab={activeCreatorDealTab}
          onChangeTab={onChangeCreatorTab}
          onClose={onCloseReview}
          onAddDeliverable={onAddDeliverable}
          onExtendUsage={onExtendUsage}
        />
      )}
    </div>
  );
}

function CreatorDealDrawer({
  creatorDeal,
  budgetLineItems,
  deliverables,
  normalizedDeliverables,
  normalizedRightsWindows,
  risks,
  targetMarginPercent,
  activeTab,
  onChangeTab,
  onClose,
  onAddDeliverable,
  onExtendUsage,
}: {
  creatorDeal: NormalizedCreatorPackage;
  budgetLineItems: BudgetLineItemEntry[];
  deliverables: CommandDeliverable[];
  normalizedDeliverables: RiskDeliverable[];
  normalizedRightsWindows: RiskRightsWindow[];
  risks: BudgetRisk[];
  targetMarginPercent: number;
  activeTab: CreatorDealTab;
  onChangeTab: (tab: CreatorDealTab) => void;
  onClose: () => void;
  onAddDeliverable: () => void;
  onExtendUsage: () => void;
}) {
  const economics = computeCreatorDealEconomics(creatorDeal);
  const rightsVerdict = creatorRightsVerdict(creatorDeal);
  const paymentVerdict = creatorPaymentVerdict(creatorDeal);
  const contractVerdict = creatorContractVerdict(creatorDeal);
  const creatorRisks = risksForCreator(creatorDeal, risks);
  const tabs: Array<{ id: CreatorDealTab; label: string }> = [
    { id: "overview", label: "Overview" },
    { id: "money", label: "Money" },
    { id: "deliverables", label: "Deliverables" },
    { id: "rights", label: "Usage Rights" },
    { id: "payments", label: "Payments" },
    { id: "contracts", label: "Contracts" },
    { id: "aicp", label: "AICP Mapping" },
    { id: "risk", label: "Risk" },
  ];

  return (
    <DialogShell
      open
      onClose={onClose}
      title={`Creator Deal: ${creatorDisplayName(creatorDeal)}`}
      variant="drawer"
      maxWidthClass="max-w-3xl"
    >
      <div className="bg-card h-full">
        <div className="sticky top-0 z-10 border-b border-card-border bg-card/95 backdrop-blur">
          <div className="flex items-start justify-between gap-4 p-5">
            <div>
              <p className={COMMAND_LABEL_CLASSES}>Creator Deal</p>
              <h3 className="mt-1 text-2xl font-semibold text-white">{creatorDisplayName(creatorDeal)}</h3>
              <p className="mt-1 text-sm text-muted">
                {creatorDealLabel(creatorDeal)} / Owed {money(economics.creatorPayout)} / Billable {money(economics.clientBillable)} / Margin {percent(economics.marginPercent)}
              </p>
            </div>
            <button onClick={onClose} className="text-muted hover:text-white transition-colors text-2xl leading-none" aria-label="Close creator deal drawer">&times;</button>
          </div>
          <div className="flex flex-wrap gap-1 px-5 pb-4">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => onChangeTab(tab.id)}
                className={`shrink-0 border px-3 py-2 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors ${activeTab === tab.id ? "border-steel bg-steel/10 text-white" : "border-card-border bg-black/20 text-muted hover:text-white"}`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-5">
          {activeTab === "overview" && (
            <CreatorOverviewTab
              creatorDeal={creatorDeal}
              economics={economics}
              rightsVerdict={rightsVerdict}
              paymentVerdict={paymentVerdict}
              contractVerdict={contractVerdict}
              riskCount={creatorRisks.length}
            />
          )}
          {activeTab === "money" && (
            <CreatorMoneyTab creatorDeal={creatorDeal} economics={economics} targetMarginPercent={targetMarginPercent} />
          )}
          {activeTab === "deliverables" && (
            <CreatorDeliverablesTab
              creatorDeal={creatorDeal}
              deliverables={deliverables}
              normalizedDeliverables={normalizedDeliverables}
              economics={economics}
              onAddDeliverable={onAddDeliverable}
            />
          )}
          {activeTab === "rights" && (
            <CreatorRightsTab
              creatorDeal={creatorDeal}
              normalizedRightsWindows={normalizedRightsWindows}
              rightsVerdict={rightsVerdict}
              onExtendUsage={onExtendUsage}
            />
          )}
          {activeTab === "payments" && (
            <CreatorPaymentsTab creatorDeal={creatorDeal} paymentVerdict={paymentVerdict} economics={economics} />
          )}
          {activeTab === "contracts" && (
            <CreatorContractsTab creatorDeal={creatorDeal} contractVerdict={contractVerdict} paymentVerdict={paymentVerdict} rightsVerdict={rightsVerdict} />
          )}
          {activeTab === "aicp" && (
            <CreatorAICPMappingTab creatorDeal={creatorDeal} budgetLineItems={budgetLineItems} targetMarginPercent={targetMarginPercent} />
          )}
          {activeTab === "risk" && (
            <CreatorRiskTab creatorDeal={creatorDeal} risks={creatorRisks} rightsVerdict={rightsVerdict} paymentVerdict={paymentVerdict} />
          )}
        </div>
      </div>
    </DialogShell>
  );
}

function CreatorOverviewTab({
  creatorDeal,
  economics,
  rightsVerdict,
  paymentVerdict,
  contractVerdict,
  riskCount,
}: {
  creatorDeal: NormalizedCreatorPackage;
  economics: ReturnType<typeof computeCreatorDealEconomics>;
  rightsVerdict: ReturnType<typeof creatorRightsVerdict>;
  paymentVerdict: ReturnType<typeof creatorPaymentVerdict>;
  contractVerdict: ReturnType<typeof creatorContractVerdict>;
  riskCount: number;
}) {
  return (
    <div className="space-y-5">
      <div className="border border-card-border bg-black/20 p-5">
        <p className="text-xl font-semibold text-white">{creatorDisplayName(creatorDeal)}</p>
        <p className="mt-1 text-sm text-muted">{creatorDealLabel(creatorDeal)}</p>
        <div className="mt-5 space-y-4">
          <DrawerSummaryLine label="Status" value={`${contractVerdict.label}. ${rightsVerdict.label}.`} />
          <DrawerSummaryLine label="Next action" value={creatorNextAction(creatorDeal, rightsVerdict, paymentVerdict, contractVerdict)} strong />
          <DrawerSummaryLine label="Financials" value={`Owed to creator: ${money(economics.creatorPayout)} / Billable to client: ${money(economics.clientBillable)} / Projected margin: ${percent(economics.marginPercent)}`} />
          <DrawerSummaryLine label="Rights" value={rightsOverviewCopy(creatorDeal, rightsVerdict)} />
          <DrawerSummaryLine label="Payment" value={paymentVerdict.label} />
          <DrawerSummaryLine label="Risk" value={riskCount === 0 ? "No active creator deal risks." : `${riskCount} active creator deal risk${riskCount === 1 ? "" : "s"}.`} />
          <DrawerSummaryLine label="Readiness" value={creatorReadinessSummary(creatorDeal, rightsVerdict, paymentVerdict, contractVerdict)} />
        </div>
      </div>
    </div>
  );
}

function CreatorMoneyTab({
  creatorDeal,
  economics,
  targetMarginPercent,
}: {
  creatorDeal: NormalizedCreatorPackage;
  economics: ReturnType<typeof computeCreatorDealEconomics>;
  targetMarginPercent: number;
}) {
  const deliverableAllocation = creatorDeal.deliverables.length > 0 && economics.creatorPayout != null
    ? Math.round(economics.creatorPayout / creatorDeal.deliverables.length)
    : null;
  const buckets: Array<{
    label: string;
    defaultOpen: boolean;
    rows: Array<[string, number | null] | [string, number | null, "percent"]>;
  }> = [
    {
      label: "Creator Compensation",
      defaultOpen: true,
      rows: [
        ["Base creator fee", economics.creatorPayout],
        ["Posting fee", deliverableAllocation],
        ["Appearance fee", creatorDeal.dayRate],
        ["Revision fee", null],
        ["Reshoot fee", null],
        ["Exclusivity fee", creatorDeal.exclusivityType !== "NONE" ? null : 0],
        ["Performance bonus", null],
        ["Kill fee", creatorDeal.killFeeStructure ? null : 0],
      ],
    },
    {
      label: "Creator Expenses",
      defaultOpen: false,
      rows: [
        ["Travel", creatorDeal.travelRequired ? null : 0],
        ["Hotel", creatorDeal.lodgingDetails ? null : 0],
        ["Per diem", null],
        ["Wardrobe", null],
        ["Props", null],
        ["Creator-side crew", null],
        ["Creator editor", null],
        ["Creator location", null],
      ],
    },
    {
      label: "Agency / Management",
      defaultOpen: false,
      rows: [
        ["Manager commission", null],
        ["Agency fee", null],
        ["Platform rep fee", null],
        ["Legal fee", null],
      ],
    },
    {
      label: "Rights / Media",
      defaultOpen: false,
      rows: [
        ["Organic usage", creatorDeal.organicSocialAllowed ? 0 : null],
        ["Paid media usage", creatorDeal.paidSocialAllowed ? null : 0],
        ["Whitelisting", creatorDeal.whitelistingPermitted ? null : 0],
        ["Boosting", creatorDeal.darkPostingPermitted ? null : 0],
        ["Spark Ads / Partnership Ads", creatorDeal.whitelistingPermitted ? null : 0],
        ["Exclusivity", creatorDeal.exclusivityType !== "NONE" ? null : 0],
        ["Territory", null],
        ["Duration", null],
        ["Renewal option", null],
      ],
    },
    {
      label: "Internal Production Costs",
      defaultOpen: false,
      rows: [
        ["Producer oversight", economics.internalProductionCost],
        ["Editing", null],
        ["Color", null],
        ["Sound", null],
        ["Graphics", null],
        ["Finishing", null],
        ["Revisions", null],
        ["PM labor", null],
      ],
    },
    {
      label: "Client Billing",
      defaultOpen: true,
      rows: [
        ["Contracted creator package price", economics.clientBillable],
        ["Rights markup", creatorDeal.paidSocialAllowed || creatorDeal.whitelistingPermitted ? null : 0],
        ["Production markup", economics.markup],
        ["Reimbursables markup", null],
        ["Change orders", null],
      ],
    },
    {
      label: "Margin",
      defaultOpen: true,
      rows: [
        ["Revenue", economics.clientBillable],
        ["Creator cost", economics.creatorPayout],
        ["Internal cost", economics.internalProductionCost],
        ["Reimbursables", economics.creatorExpenses],
        ["Net margin", economics.netMargin],
        [`Margin % target ${targetMarginPercent.toFixed(0)}%`, economics.marginPercent, "percent"],
      ],
    },
  ];

  return (
    <div className="border border-card-border bg-black/20">
      {buckets.map((bucket) => (
        <MoneyBucket key={bucket.label} label={bucket.label} defaultOpen={bucket.defaultOpen} rows={bucket.rows} />
      ))}
    </div>
  );
}

function CreatorDeliverablesTab({
  creatorDeal,
  deliverables,
  normalizedDeliverables,
  economics,
  onAddDeliverable,
}: {
  creatorDeal: NormalizedCreatorPackage;
  deliverables: CommandDeliverable[];
  normalizedDeliverables: RiskDeliverable[];
  economics: ReturnType<typeof computeCreatorDealEconomics>;
  onAddDeliverable: () => void;
}) {
  const normalizedById = new Map(normalizedDeliverables.map((item) => [item.id, item]));
  const allocation = creatorDeal.deliverables.length > 0 && economics.creatorPayout != null
    ? Math.round(economics.creatorPayout / creatorDeal.deliverables.length)
    : null;
  const linkedDeliverables = creatorDeal.deliverables;
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button onClick={onAddDeliverable} className={COMMAND_BUTTON_CLASSES}>Add Deliverable</button>
      </div>
      {linkedDeliverables.length === 0 ? (
        <EmptyState
          title="No creator deliverables."
          detail="These are the assets this creator owes under the deal: the posts, cuts, or stills the fee buys. Add Deliverable above links one to this deal, and the payout per deliverable is only computed once at least one exists."
        />
      ) : (
        <div
          role="region"
          aria-label="Creator deliverables, scroll horizontally to see all columns"
          tabIndex={0}
          className="overflow-x-auto border border-card-border"
        >
          <p className="md:hidden mb-2 px-2 pt-2 text-[10px] uppercase tracking-widest text-chrome">
            Swipe to see all columns &rarr;
          </p>
          <table className="w-full min-w-[760px]">
            <thead className="bg-black/30">
              <tr>
                {["Deliverable", "Platform", "Status", "Rights", "Fee", "Next"].map((header) => (
                  <th scope="col" key={header} className={`px-3 py-2 text-[9px] uppercase tracking-widest text-muted/60 font-[family-name:var(--font-heading)] ${header === "Deliverable" ? "text-left" : "text-right"}`}>
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {linkedDeliverables.map((deliverable) => {
                const projectDeliverable = deliverables.find((item) => item.platform === deliverable.platform && item.format === deliverable.format);
                const normalized = projectDeliverable ? normalizedById.get(projectDeliverable.id) : undefined;
                return (
                  <tr key={deliverable.id} className="border-t border-card-border/30">
                    <td className="px-3 py-3 text-left text-white text-sm">{statusLabel(deliverable.format)}</td>
                    <td className="px-3 py-3 text-right text-muted text-sm">{statusLabel(deliverable.platform)}</td>
                    <td className="px-3 py-3 text-right text-muted text-sm">{statusLabel(deliverable.status)}</td>
                    <td className="px-3 py-3 text-right text-muted text-sm">{normalized?.rightsStatus ?? (creatorDeal.organicSocialAllowed ? "Organic only" : "Usage missing")}</td>
                    <td className="px-3 py-3 text-right text-white text-sm tabular-nums">{money(allocation)}</td>
                    <td className="px-3 py-3 text-right text-muted text-sm">{deliverable.status === "POSTED" || deliverable.status === "CLOSED" ? "Close" : "Review"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function CreatorRightsTab({
  creatorDeal,
  normalizedRightsWindows,
  rightsVerdict,
  onExtendUsage,
}: {
  creatorDeal: NormalizedCreatorPackage;
  normalizedRightsWindows: RiskRightsWindow[];
  rightsVerdict: ReturnType<typeof creatorRightsVerdict>;
  onExtendUsage: () => void;
}) {
  const rows = [
    ["Organic usage", creatorDeal.organicSocialAllowed ? "Included" : "Not set"],
    ["Paid media usage", creatorDeal.paidSocialAllowed ? "Allowed" : "Not cleared"],
    ["Whitelisting", creatorDeal.whitelistingPermitted ? "Allowed" : "Not cleared"],
    ["Boosting", creatorDeal.darkPostingPermitted ? "Allowed" : "Not cleared"],
    ["Spark Ads / Partnership Ads", creatorDeal.whitelistingPermitted ? "Allowed" : "Not cleared"],
    ["Website usage", creatorDeal.brandWebsiteAllowed ? "Allowed" : "Not cleared"],
    ["Broadcast usage", creatorDeal.broadcastAllowed ? "Allowed" : "Not cleared"],
    ["Territory", creatorDeal.usageTerritory ?? "Not set"],
    ["Duration", creatorDeal.usageDuration ?? "Not set"],
    ["Exclusivity", creatorDeal.exclusivityType !== "NONE" ? statusLabel(creatorDeal.exclusivityType) : "None"],
    ["Renewal terms", "Not set"],
    ["Expiration date", normalizedRightsWindows[0]?.endsAt ? formatDateLabel(normalizedRightsWindows[0].endsAt) : "Not set"],
    ["Platform restrictions", creatorDeal.exclusivityPlatformScope ?? "Not set"],
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between border border-card-border bg-black/20 p-4">
        <div>
          <p className={COMMAND_LABEL_CLASSES}>Usage Rights</p>
          <p className="mt-1 text-xl font-semibold text-white">{rightsVerdict.label}</p>
        </div>
        <button onClick={onExtendUsage} className={COMMAND_BUTTON_CLASSES}>Add Usage Right</button>
      </div>
      <div className="border border-card-border bg-black/20">
        {rows.map(([label, value]) => (
          <DrawerTableLine key={label} label={label} value={value} />
        ))}
      </div>
    </div>
  );
}

function CreatorPaymentsTab({
  creatorDeal,
  paymentVerdict,
  economics,
}: {
  creatorDeal: NormalizedCreatorPackage;
  paymentVerdict: ReturnType<typeof creatorPaymentVerdict>;
  economics: ReturnType<typeof computeCreatorDealEconomics>;
}) {
  const finalAmount = economics.creatorPayout != null ? Math.round(economics.creatorPayout * 0.5) : null;
  const depositAmount = economics.creatorPayout != null ? economics.creatorPayout - (finalAmount ?? 0) : null;
  const milestones = [
    ["Deal approved", "Pending", null, "Approve creator deal"],
    ["Contract sent", creatorDeal.releaseFormStatus === "NOT_SENT" ? "Not sent yet" : "Done", null, creatorDeal.releaseFormStatus === "NOT_SENT" ? "Send agreement" : ""],
    ["Contract signed", creatorDeal.releaseFormStatus === "SIGNED" ? "Done" : "Pending", null, creatorDeal.releaseFormStatus === "SIGNED" ? "" : "Finalize creator agreement"],
    ["W9 received", creatorDeal.w9Status === "RECEIVED" ? "Done" : "Pending", null, creatorDeal.w9Status === "RECEIVED" ? "" : "Collect W9 before final payment"],
    ["Deposit invoice received", creatorDeal.paymentNotes ? "Tracked" : "Pending", depositAmount, creatorDeal.paymentNotes ? "" : "Request invoice"],
    ["Deposit paid", "Pending", depositAmount, creatorDeal.releaseFormStatus === "SIGNED" ? "Approve deposit" : "Waiting on contract"],
    ["Content delivered", creatorDeal.deliverables.some((item) => item.status === "DRAFT_SUBMITTED" || item.status === "CONTENT_APPROVED" || item.status === "POSTED") ? "Started" : "Pending", null, "Review creator delivery"],
    ["Client approved", creatorDeal.deliverables.some((item) => item.status === "CONTENT_APPROVED" || item.status === "POSTED") ? "Done" : "Pending", null, "Wait for client approval"],
    ["Usage confirmed", creatorRightsVerdict(creatorDeal).tone === "good" ? "Done" : "Needs usage note", null, creatorRightsVerdict(creatorDeal).tone === "good" ? "" : "Add paid usage rights"],
    ["Final payment released", "Pending", finalAmount, paymentVerdict.label === "Ready to Pay" ? "Release payment" : paymentVerdict.label],
    ["Rights expiration", "Open", null, creatorDeal.usageDuration ?? "Set expiration"],
  ] as const;

  return (
    <div className="space-y-4">
      <div className="border border-card-border bg-black/20 p-4">
        <p className={COMMAND_LABEL_CLASSES}>Payment Status</p>
        <p className="mt-1 text-xl font-semibold text-white">{paymentVerdict.label}</p>
      </div>
      <div className="border border-card-border bg-black/20">
        {milestones.map(([label, status, amount, blocker]) => (
          <div key={label} className="grid grid-cols-[1fr_100px_110px_1.2fr] gap-3 border-b border-card-border/30 px-4 py-3 last:border-b-0">
            <span className="text-sm text-white">{label}</span>
            <span className="text-sm text-muted">{status}</span>
            <span className="text-right text-sm text-white tabular-nums">{amount == null ? "" : money(amount)}</span>
            <span className="text-right text-xs text-muted">{blocker}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function CreatorContractsTab({
  creatorDeal,
  contractVerdict,
  paymentVerdict,
  rightsVerdict,
}: {
  creatorDeal: NormalizedCreatorPackage;
  contractVerdict: ReturnType<typeof creatorContractVerdict>;
  paymentVerdict: ReturnType<typeof creatorPaymentVerdict>;
  rightsVerdict: ReturnType<typeof creatorRightsVerdict>;
}) {
  const rows = [
    ["Contract status", statusLabel(creatorDeal.releaseFormStatus)],
    ["Signed agreement", creatorDeal.releaseFormStatus === "SIGNED" ? "Yes" : "No"],
    ["Usage language", rightsVerdict.tone === "good" ? "Ready" : "Needs language"],
    ["Exclusivity clause", creatorDeal.exclusivityType !== "NONE" ? statusLabel(creatorDeal.exclusivityType) : "None"],
    ["Payment terms", creatorDeal.paymentNotes ?? statusLabel(creatorDeal.paymentStructure)],
    ["Kill fee", creatorDeal.killFeeStructure ?? "Not set"],
    ["Reshoot clause", "Not set"],
    ["Revision clause", `${creatorDeal.maxRevisionRounds} rounds included`],
    ["Raw footage rights", creatorDeal.rawFootageIncluded ? "Included" : "Not included"],
    ["FTC compliance", creatorDeal.ftcDisclosureRequired ? "Required" : "Not required"],
    ["W9", statusLabel(creatorDeal.w9Status)],
    ["Invoice", creatorDeal.paymentNotes ? "Tracked" : "Not set"],
    ["Insurance if needed", creatorDeal.travelRequired ? "Check travel coverage" : "Not flagged"],
  ];

  return (
    <div className="space-y-4">
      <div className="border border-card-border bg-black/20 p-4">
        <p className={COMMAND_LABEL_CLASSES}>Contract Check</p>
        <p className="mt-1 text-xl font-semibold text-white">{contractVerdict.label}</p>
        <p className="mt-2 text-sm text-muted">{paymentVerdict.label}</p>
      </div>
      <div className="border border-card-border bg-black/20">
        {rows.map(([label, value]) => (
          <DrawerTableLine key={label} label={label} value={value} />
        ))}
      </div>
    </div>
  );
}

function CreatorAICPMappingTab({
  creatorDeal,
  budgetLineItems,
  targetMarginPercent,
}: {
  creatorDeal: NormalizedCreatorPackage;
  budgetLineItems: BudgetLineItemEntry[];
  targetMarginPercent: number;
}) {
  const rows = buildCreatorAICPMappingRows(creatorDeal, budgetLineItems, targetMarginPercent);
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Creator deals translate creator money into AICP-style budget lines. Amounts are linked back to the creator deal source when no budget line exists yet.
      </p>
      <div
        role="region"
        aria-label="Creator deals budget rollup, scroll horizontally to see all columns"
        tabIndex={0}
        className="overflow-x-auto border border-card-border"
      >
        <p className="md:hidden mb-2 px-2 pt-2 text-[10px] uppercase tracking-widest text-chrome">
          Swipe to see all columns &rarr;
        </p>
        <table className="w-full min-w-[920px]">
          <thead className="bg-black/30">
            <tr>
              {["Cost Type", "AICP Category", "AICP Line Item", "Estimate", "Committed", "Actual", "Markup", "Client Billing", "Margin Impact"].map((header) => (
                <th scope="col" key={header} className={`px-3 py-2 text-[9px] uppercase tracking-widest text-muted/60 font-[family-name:var(--font-heading)] ${header === "Cost Type" || header === "AICP Category" || header === "AICP Line Item" ? "text-left" : "text-right"}`}>
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.costType}-${row.aicpLineItem}`} className="border-t border-card-border/30">
                <td className="px-3 py-3 text-left text-white text-sm">{row.costType}</td>
                <td className="px-3 py-3 text-left text-muted text-sm">{row.aicpCategory}</td>
                <td className="px-3 py-3 text-left text-muted text-sm">{row.aicpLineItem}</td>
                <td className="px-3 py-3 text-right text-white text-sm tabular-nums">{money(row.estimateAmount)}</td>
                <td className="px-3 py-3 text-right text-muted text-sm tabular-nums">{money(row.committedAmount)}</td>
                <td className="px-3 py-3 text-right text-muted text-sm tabular-nums">{money(row.actualAmount)}</td>
                <td className="px-3 py-3 text-right text-muted text-sm tabular-nums">{percent(row.markup)}</td>
                <td className="px-3 py-3 text-right text-white text-sm tabular-nums">{money(row.clientBillingAmount)}</td>
                <td className="px-3 py-3 text-right text-white text-sm tabular-nums">{money(row.marginImpact)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CreatorRiskTab({
  creatorDeal,
  risks,
  rightsVerdict,
  paymentVerdict,
}: {
  creatorDeal: NormalizedCreatorPackage;
  risks: BudgetRisk[];
  rightsVerdict: ReturnType<typeof creatorRightsVerdict>;
  paymentVerdict: ReturnType<typeof creatorPaymentVerdict>;
}) {
  const currentRisk = risks[0];
  return (
    <div className="space-y-4">
      <div className="border border-card-border bg-black/20 p-4">
        <p className={COMMAND_LABEL_CLASSES}>Current Risk</p>
        <p className="mt-1 text-xl font-semibold text-white">{currentRisk?.title ?? rightsVerdict.label}</p>
        <DrawerSummaryLine label="Why it matters" value={currentRisk?.explanation ?? "Rights, payment, and posting states are not fully locked."} />
        <DrawerSummaryLine label="Next action" value={currentRisk?.suggestedAction ?? creatorNextAction(creatorDeal, rightsVerdict, paymentVerdict, creatorContractVerdict(creatorDeal))} strong />
      </div>
      <div className="border border-card-border bg-black/20">
        {risks.length === 0 ? (
          <p className="p-4 text-sm text-muted">No active creator deal risks.</p>
        ) : (
          risks.map((risk) => (
            <details key={risk.id} className="border-b border-card-border/30 px-4 py-3 last:border-b-0">
              <summary className="cursor-pointer text-sm text-white">{risk.title}</summary>
              <p className="mt-2 text-xs text-muted">{risk.explanation}</p>
              <p className="mt-2 text-xs text-white">{risk.suggestedAction}</p>
            </details>
          ))
        )}
      </div>
    </div>
  );
}

function DrawerSummaryLine({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <p className={COMMAND_LABEL_CLASSES}>{label}</p>
      <p className={`mt-1 text-sm ${strong ? "text-white font-semibold" : "text-muted"}`}>{value}</p>
    </div>
  );
}

function DrawerTableLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[190px_1fr] gap-4 border-b border-card-border/30 px-4 py-3 last:border-b-0">
      <span className={COMMAND_LABEL_CLASSES}>{label}</span>
      <span className="text-sm text-white">{value}</span>
    </div>
  );
}

function MoneyBucket({ label, rows, defaultOpen }: { label: string; rows: Array<[string, number | null] | [string, number | null, "percent"]>; defaultOpen: boolean }) {
  const subtotal = rows.reduce((sum, row) => sum + (row[2] === "percent" ? 0 : typeof row[1] === "number" ? row[1] : 0), 0);
  return (
    <details open={defaultOpen} className="border-b border-card-border/30 last:border-b-0">
      <summary className="flex cursor-pointer items-center justify-between px-4 py-3 text-sm text-white">
        <span>{label}</span>
        <span className="text-muted tabular-nums">{money(subtotal)}</span>
      </summary>
      <div>
        {rows.map(([rowLabel, amount, kind]) => (
          <div key={rowLabel} className="grid grid-cols-[1fr_140px] gap-4 border-t border-card-border/20 px-4 py-2 text-sm">
            <span className="text-muted">{rowLabel}</span>
            <span className="text-right text-white tabular-nums">{amount == null ? "Not set" : kind === "percent" ? percent(amount) : typeof amount === "number" && amount === 0 ? "$0" : money(amount)}</span>
          </div>
        ))}
      </div>
    </details>
  );
}

function creatorDisplayName(pkg: NormalizedCreatorPackage) {
  return pkg.handle ? `@${pkg.handle.replace(/^@/, "")}` : pkg.creatorName;
}

function creatorDealLabel(pkg: NormalizedCreatorPackage) {
  const platformSummary = pkg.platforms.length > 0 ? pkg.platforms.map(statusLabel).join(" + ") : "Platform not set";
  if (pkg.deliverables.length === 0) return `${platformSummary} Package`;
  const formats = Array.from(new Set(pkg.deliverables.map((item) => statusLabel(item.format)))).slice(0, 2).join(" + ");
  return `${platformSummary} / ${formats}`;
}

function computeCreatorDealEconomics(pkg: NormalizedCreatorPackage) {
  const creatorPayout = pkg.internalCost;
  const creatorExpenses = pkg.travelRequired ? 0 : 0;
  const rightsCost = 0;
  const internalProductionCost = pkg.deliverables.length > 0 ? pkg.deliverables.length * 250 : 0;
  const totalCreatorRelatedCost = creatorPayout == null ? null : creatorPayout + creatorExpenses + rightsCost + internalProductionCost;
  // Creator packages carry no client price (normalizeCreatorPackages sets it
  // null), so do NOT synthesize a billable from cost / target margin: that
  // produced a fabricated "contracted price" and a margin that always equaled
  // the target (finance-trust: real numbers or nothing). Use only a real price.
  const clientBillable = pkg.clientPrice;
  const grossMargin = clientBillable != null && creatorPayout != null ? clientBillable - creatorPayout : null;
  const netMargin = clientBillable != null && totalCreatorRelatedCost != null ? clientBillable - totalCreatorRelatedCost : null;
  const marginPercent = clientBillable != null && clientBillable > 0 && netMargin != null ? (netMargin / clientBillable) * 100 : null;
  const markup = clientBillable != null && totalCreatorRelatedCost != null ? clientBillable - totalCreatorRelatedCost : null;
  return {
    creatorPayout,
    creatorExpenses,
    agencyManagementCost: 0,
    rightsCost,
    internalProductionCost,
    totalCreatorRelatedCost,
    clientBillable,
    markup,
    grossMargin,
    netMargin,
    marginPercent,
  };
}

function computeCreatorFinanceSummary(packages: NormalizedCreatorPackage[]) {
  const totals = packages.reduce(
    (acc, pkg) => {
      const economics = computeCreatorDealEconomics(pkg);
      const rights = creatorRightsVerdict(pkg);
      const payment = creatorPaymentVerdict(pkg);
      acc.owed += economics.creatorPayout ?? 0;
      acc.billable += economics.clientBillable ?? 0;
      acc.cost += economics.totalCreatorRelatedCost ?? 0;
      if (rights.tone !== "good") acc.rightsItems += 1;
      if (payment.label !== "Ready to Pay") acc.paymentItems += 1;
      return acc;
    },
    { owed: 0, billable: 0, cost: 0, rightsItems: 0, paymentItems: 0 },
  );
  const margin = totals.billable > 0 ? ((totals.billable - totals.cost) / totals.billable) * 100 : null;
  return { count: packages.length, ...totals, marginPercent: margin };
}

function creatorRightsVerdict(pkg: NormalizedCreatorPackage): { label: string; tone: "neutral" | "good" | "warn" } {
  if (pkg.paidSocialAllowed && !pkg.usageDuration) return { label: "PAID MEDIA NOT CLEARED", tone: "warn" };
  if (pkg.whitelistingPermitted && pkg.releaseFormStatus !== "SIGNED") return { label: "USAGE BLOCKED", tone: "warn" };
  if (!pkg.organicSocialAllowed && !pkg.paidSocialAllowed && !pkg.brandWebsiteAllowed) return { label: "USAGE INCOMPLETE", tone: "warn" };
  if (pkg.paidSocialAllowed || pkg.whitelistingPermitted) return { label: "READY FOR PAID USAGE", tone: "good" };
  if (pkg.organicSocialAllowed) return { label: "SAFE TO POST", tone: "good" };
  return { label: "USAGE INCOMPLETE", tone: "warn" };
}

function creatorPaymentVerdict(pkg: NormalizedCreatorPackage): { label: string; tone: "neutral" | "good" | "warn" } {
  if (pkg.releaseFormStatus !== "SIGNED") return { label: "Waiting on Contract", tone: "warn" };
  if (pkg.w9Status !== "RECEIVED") return { label: "Collect W9", tone: "warn" };
  if (pkg.contentApprovalRequired && !pkg.deliverables.some((item) => item.status === "CONTENT_APPROVED" || item.status === "POSTED" || item.status === "CLOSED")) {
    return { label: "Waiting on Client Approval", tone: "warn" };
  }
  if (!pkg.paymentNotes) return { label: "Waiting on Invoice", tone: "neutral" };
  return { label: "Ready to Pay", tone: "good" };
}

function creatorContractVerdict(pkg: NormalizedCreatorPackage): { label: string; tone: "neutral" | "good" | "warn" } {
  if (pkg.releaseFormStatus !== "SIGNED") return { label: "Contract Pending", tone: "warn" };
  if (creatorRightsVerdict(pkg).tone !== "good") return { label: "Contract Missing Rights Language", tone: "warn" };
  if (creatorPaymentVerdict(pkg).label === "Waiting on Contract") return { label: "Contract Blocks Payment", tone: "warn" };
  return { label: "Contract Ready", tone: "good" };
}

function creatorDealStatus(pkg: NormalizedCreatorPackage, rights: ReturnType<typeof creatorRightsVerdict>) {
  if (pkg.releaseFormStatus !== "SIGNED") return "Contract pending";
  if (rights.tone !== "good") return "Usage incomplete";
  if (creatorPaymentVerdict(pkg).tone !== "good") return creatorPaymentVerdict(pkg).label;
  return "Ready";
}

function creatorNextAction(
  pkg: NormalizedCreatorPackage,
  rights: ReturnType<typeof creatorRightsVerdict>,
  payment: ReturnType<typeof creatorPaymentVerdict>,
  contract: ReturnType<typeof creatorContractVerdict>,
) {
  if (contract.label === "Contract Pending") return "Finalize creator agreement.";
  if (rights.label === "PAID MEDIA NOT CLEARED" || rights.label === "USAGE BLOCKED" || rights.label === "USAGE INCOMPLETE") return "Add paid usage rights.";
  if (payment.label === "Collect W9") return "Collect W9 before final payment.";
  if (payment.label === "Waiting on Invoice") return "Request creator invoice.";
  if (payment.label === "Waiting on Client Approval") return "Wait for client approval.";
  return "Close creator deal.";
}

function rightsOverviewCopy(pkg: NormalizedCreatorPackage, rights: ReturnType<typeof creatorRightsVerdict>) {
  if (rights.label === "SAFE TO POST") return "Organic posting included. Paid usage missing.";
  if (rights.label === "READY FOR PAID USAGE") return `Paid usage cleared for ${pkg.usageDuration ?? "current term"}.`;
  return "Usage rights incomplete.";
}

function creatorReadinessSummary(
  pkg: NormalizedCreatorPackage,
  rights: ReturnType<typeof creatorRightsVerdict>,
  payment: ReturnType<typeof creatorPaymentVerdict>,
  contract: ReturnType<typeof creatorContractVerdict>,
) {
  const contractState = contract.tone === "good" ? "Contract ready" : "Contract not ready yet";
  const shootState = pkg.bookingStatus === "BOOKED" || pkg.bookingStatus === "CONFIRMED" ? "Shoot ready" : "Shoot pending";
  const postState = rights.label === "SAFE TO POST" || rights.label === "READY FOR PAID USAGE" ? "Post ready" : "Post needs usage review";
  const paidState = rights.label === "READY FOR PAID USAGE" ? "Paid usage ready" : "Paid usage not ready yet";
  const invoiceState = payment.label === "Ready to Pay" || payment.label === "Waiting on Invoice" ? "Invoice ready" : "Invoice not ready yet";
  const payState = payment.label === "Ready to Pay" ? "Pay ready" : "Pay not ready yet";
  const closeState = payment.label === "Ready to Pay" && rights.tone === "good" ? "Close ready" : "Close not ready yet";
  return [contractState, shootState, postState, paidState, invoiceState, payState, closeState].join(" / ");
}

function risksForCreator(pkg: NormalizedCreatorPackage, risks: BudgetRisk[]) {
  return risks.filter((risk) => {
    if (risk.relatedEntityId === pkg.id) return true;
    const text = `${risk.title} ${risk.explanation} ${risk.suggestedAction}`.toLowerCase();
    return text.includes(pkg.creatorName.toLowerCase()) || Boolean(pkg.handle && text.includes(pkg.handle.replace(/^@/, "").toLowerCase()));
  });
}

function compactMoney(value: number | null | undefined) {
  if (value == null) return "Not set";
  if (Math.abs(value) >= 1000) {
    const compact = value / 1000;
    return `$${Number.isInteger(compact) ? compact.toFixed(0) : compact.toFixed(1)}k`;
  }
  return money(value);
}

function findCreatorBudgetLines(pkg: NormalizedCreatorPackage, budgetLineItems: BudgetLineItemEntry[]) {
  const needles = [pkg.creatorName, pkg.handle?.replace(/^@/, "")]
    .filter(Boolean)
    .map((value) => String(value).toLowerCase());
  if (needles.length === 0) return [];
  return budgetLineItems.filter((item) => {
    const description = item.description.toLowerCase();
    return needles.some((needle) => description.includes(needle));
  });
}

function buildCreatorAICPMappingRows(pkg: NormalizedCreatorPackage, budgetLineItems: BudgetLineItemEntry[], targetMarginPercent: number) {
  const economics = computeCreatorDealEconomics(pkg);
  const linkedLines = findCreatorBudgetLines(pkg, budgetLineItems);
  const committed = linkedLines.length > 0 ? linkedLines.reduce((sum, item) => sum + lineGrandTotal(item), 0) : null;
  const actual = linkedLines.length > 0 && linkedLines.some((item) => item.actual != null)
    ? linkedLines.reduce((sum, item) => sum + (item.actual ?? 0), 0)
    : null;
  const billableFrom = (amount: number | null) => amount == null ? null : Math.round(amount / (1 - Math.min(Math.max(targetMarginPercent, 1), 80) / 100));
  const row = (
    costType: string,
    aicpCategory: string,
    aicpLineItem: string,
    amount: number | null,
    billable = true,
  ) => {
    const clientBillingAmount = billable ? billableFrom(amount) : amount;
    return {
      costType,
      aicpCategory,
      aicpLineItem,
      estimateAmount: amount,
      committedAmount: costType === "Creator base fee" ? committed : null,
      actualAmount: costType === "Creator base fee" ? actual : null,
      variance: amount != null && actual != null ? actual - amount : null,
      markup: billable ? targetMarginPercent : 0,
      clientBillingAmount,
      marginImpact: clientBillingAmount != null && amount != null ? clientBillingAmount - amount : null,
    };
  };

  return [
    row("Creator base fee", "C / Cast / Talent", "Talent / Principal / Influencer Fee", economics.creatorPayout),
    row("Creator posting fee", "C / Cast / Talent", "Talent / Usage / Social Posting Fee", pkg.deliverables.length > 0 && economics.creatorPayout != null ? Math.round(economics.creatorPayout / pkg.deliverables.length) : null),
    row("Paid media usage", "I / Insurance / Fees / Other", "Rights / Usage / Paid Social", pkg.paidSocialAllowed ? null : 0),
    row("Whitelisting", "I / Insurance / Fees / Other", "Rights / Usage / Creator Handle Authorization", pkg.whitelistingPermitted ? null : 0),
    row("Creator travel", "D / Travel & Living", "Travel / Talent Travel", pkg.travelRequired ? null : 0),
    row("Creator-side production expenses", "A / Pre-Production & Wrap", "Production / Talent-Side Production", null),
    row("Manager commission", "C / Cast / Talent", "Talent / Agency or Management Fee", null),
    row("Internal editing", "H / Post-Production", "Post Production / Editorial", economics.internalProductionCost),
  ];
}

function ProtectCommandPanel({
  rightsWindows,
  normalizedRightsWindows,
  creatorPackages,
  risks,
}: {
  rightsWindows: CommandRightsWindow[];
  normalizedRightsWindows: RiskRightsWindow[];
  creatorPackages: NormalizedCreatorPackage[];
  risks: BudgetRisk[];
}) {
  const [rightsExpanded, setRightsExpanded] = useState(false);
  const [risksExpanded, setRisksExpanded] = useState(false);
  const organic = creatorPackages.some((pkg) => pkg.organicSocialAllowed) || normalizedRightsWindows.some((right) => right.mediaScope.toLowerCase().includes("organic"));
  const paid = normalizedRightsWindows.find((right) => right.paidUsage);
  const whitelisting = normalizedRightsWindows.find((right) => right.whitelisting);
  const exclusivity = normalizedRightsWindows.find((right) => right.exclusivity);
  const raw = normalizedRightsWindows.find((right) => right.rawFootage);
  return (
    <div className="space-y-4">
      <div className="dashboard-card">
        <div className="dashboard-card-header items-center">
          <button
            type="button"
            onClick={() => setRightsExpanded((v) => !v)}
            aria-expanded={rightsExpanded}
            className="flex flex-1 items-center gap-3 text-left"
          >
            <span
              className={`inline-block text-muted transition-transform ${rightsExpanded ? "rotate-90" : ""}`}
              aria-hidden
            >
              ▸
            </span>
            <h2 className={COMMAND_LABEL_CLASSES}>Protect / Rights and Usage</h2>
          </button>
        </div>
        {rightsExpanded && (
          <div className="dashboard-card-body space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
              <RightsBadge label="Organic Included" value={organic ? "Yes" : "Not set"} />
              <RightsBadge label="Paid Usage" value={paid ? paid.mediaScope : "Not included"} tone={paid ? "warn" : "neutral"} />
              <RightsBadge label="Whitelisting" value={whitelisting ? "Yes" : "No"} tone={whitelisting ? "warn" : "neutral"} />
              <RightsBadge label="Exclusivity" value={exclusivity ? "Yes" : "No"} tone={exclusivity ? "warn" : "neutral"} />
              <RightsBadge label="Raw Footage" value={raw ? "Included" : "Not Included"} tone={raw ? "warn" : "neutral"} />
              <RightsBadge label="Perpetual" value={normalizedRightsWindows.some((right) => right.mediaScope.toLowerCase().includes("perpetual")) ? "Yes" : "No"} />
            </div>
            {rightsWindows.length === 0 ? (
              <EmptyState
                title="No usage rights yet."
                detail="A usage right is one window: which deliverable, which media scope, which territory, and the date it ends. Every badge above reads Not set until one exists, and Post cannot warn you before a window expires. Add one with Usage Right at the top of this card. It attaches to a deliverable, so add the deliverable first."
              />
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {rightsWindows.map((right) => (
                  <div key={right.id} className="border border-card-border rounded p-3 bg-black/20">
                    <p className="text-white text-sm font-semibold">{right.mediaScope}</p>
                    <p className="text-muted text-xs mt-1">{right.deliverable?.title ?? "Deliverable not linked"} / {right.territory} / {formatDateLabel(right.endsAt)}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="dashboard-card">
        <div className="dashboard-card-header items-center">
          <button
            type="button"
            onClick={() => setRisksExpanded((v) => !v)}
            aria-expanded={risksExpanded}
            className="flex flex-1 items-center gap-3 text-left"
          >
            <span
              className={`inline-block text-muted transition-transform ${risksExpanded ? "rotate-90" : ""}`}
              aria-hidden
            >
              ▸
            </span>
            <h2 className={COMMAND_LABEL_CLASSES}>Risk Warnings</h2>
            {risks.length > 0 && (
              <span className="text-muted text-[11px] uppercase tracking-widest">
                {risks.length} active
              </span>
            )}
          </button>
        </div>
        {risksExpanded && (
          <div className="dashboard-card-body">
            {risks.length === 0 ? <p className="text-sm text-muted">No active budget risks.</p> : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">{risks.map((risk) => <RiskCard key={risk.id} risk={risk} />)}</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function RightsBadge({ label, value, tone = "neutral" }: { label: string; value: string; tone?: "neutral" | "good" | "warn" }) {
  return (
    <div className="border border-card-border rounded p-3 bg-black/20">
      <p className={COMMAND_LABEL_CLASSES}>{label}</p>
      <StatusChip label={value} tone={tone} />
    </div>
  );
}

function RiskCard({ risk }: { risk: BudgetRisk }) {
  return (
    <div className={`border rounded p-4 ${severityTone(risk.severity)}`}>
      <p className="text-white text-sm font-semibold">{risk.title}</p>
      <p className="text-muted text-xs mt-1">{risk.explanation}</p>
      <p className="text-white text-xs mt-3">{risk.suggestedAction}</p>
    </div>
  );
}

function CloseCommandPanel({
  projectId,
  metrics,
  budget,
  commitmentEntries,
  revenueEntries,
  ledgerTotals,
  fundingStatus,
  vendorQuotes,
  actualizationEntries,
}: {
  projectId: string;
  metrics: BudgetFinanceMetrics;
  budget: BudgetWithCommandCenter;
  commitmentEntries: CommandCommitmentEntry[];
  revenueEntries: CommandRevenueEntry[];
  ledgerTotals: CommandLedgerTotals;
  fundingStatus: CommandFundingStatus | null;
  vendorQuotes: CommandVendorQuote[];
  actualizationEntries: CommandActualizationEntry[];
}) {
  const rows = AICP_CATEGORIES.map((cat) => {
    const forecast = categoryTotals(budget.lineItems, cat.code).grandTotal;
    const inCategory = ledgerTotals.commitments.filter((row) => departmentMatches(row.department, cat));
    const committed = sumCommitments(inCategory, ["committed", "invoiced"]);
    const actual = Math.max(
      sumCommitments(inCategory, ["paid"]),
      actualizationEntries.filter((entry) => departmentMatches(entry.department, cat)).reduce((sum, entry) => sum + entry.actualAmount, 0),
    );
    return { label: `${cat.code} ${cat.name}`, forecast, committed, actual, variance: forecast - Math.max(committed, actual) };
  }).filter((row) => row.forecast > 0 || row.committed > 0 || row.actual > 0);
  return (
    <div className="space-y-4">
      <div className="dashboard-card">
        <div className="dashboard-card-header">
          <h2 className={COMMAND_LABEL_CLASSES}>Close / Actuals, Commitments, and Cash</h2>
        </div>
        <div className="dashboard-card-body space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <CommandMetric label="Forecast" value={money(metrics.forecastCost)} />
            <CommandMetric label="Committed" value={formatCurrency(metrics.committedTotal)} />
            <CommandMetric label="Actual" value={formatCurrency(metrics.actualTotal)} />
            <CommandMetric label="Variance" value={money(metrics.variance)} toneClass={formatVariance(metrics.variance).color} />
          </div>
          <div
            role="region"
            aria-label="Forecast versus actuals, scroll horizontally to see all columns"
            tabIndex={0}
            className="overflow-x-auto border border-card-border rounded"
          >
            <p className="md:hidden mb-2 px-2 pt-2 text-[10px] uppercase tracking-widest text-chrome">
              Swipe to see all columns &rarr;
            </p>
            <table className="w-full min-w-[720px]">
              <thead className="bg-black/30"><tr>{["Category", "Forecast", "Committed", "Actual", "Variance"].map((head) => <th scope="col" key={head} className="px-3 py-2 text-[9px] uppercase tracking-widest text-muted/60 text-right">{head}</th>)}</tr></thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={5} className="px-3 py-6 text-center text-muted text-sm">No forecast, commitment, or actual rows yet.</td></tr>
                ) : rows.map((row) => (
                  <tr key={row.label} className="border-t border-card-border/30">
                    <td className="px-3 py-2 text-white text-sm text-left">{row.label}</td>
                    <td className="px-3 py-2 text-muted text-sm text-right">{formatCurrency(row.forecast)}</td>
                    <td className="px-3 py-2 text-muted text-sm text-right">{formatCurrency(row.committed)}</td>
                    <td className="px-3 py-2 text-white text-sm text-right">{formatCurrency(row.actual)}</td>
                    <td className={`px-3 py-2 text-sm text-right ${formatVariance(row.variance).color}`}>{formatCurrency(row.variance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <CrewPayrollList projectId={projectId} />
        <CloseList title="Payment Schedule" empty="No payment schedule is tracked yet." emptyDetail="A payment milestone is when the client owes a slice of the fee: deposit, mid-shoot, on delivery. Milestones are written in the Funding card on this tab, and triggering one there is what puts it into Cash In below." rows={(fundingStatus?.milestones ?? []).map((m) => ({ id: m.id, title: m.label, meta: `${statusLabel(m.kind)} / ${formatDateLabel(m.dueDate)}`, amount: m.amount != null ? formatCurrency(m.amount) : "Not set" }))} />
        <CloseList title="Vendor Quotes" empty="No vendor quotes are linked yet." emptyDetail="Quotes are logged in the Quotes tab under Contacts and tagged to a project. Ones tagged to this project appear here so the price you were quoted sits next to what you committed and what you actually paid." rows={vendorQuotes.map((q) => ({ id: q.id, href: sourcingHref(projectId), title: q.vendor.name, meta: `${statusLabel(q.status)} / ${q.description}`, amount: formatCurrency(q.subtotal) }))} />
        <CloseList title="Cash In" empty="No revenue ledger entries yet." emptyDetail="Nothing is typed into this list. An entry is written when money is promised or received: a client invoice recorded against this project, or a funding milestone triggered in the Funding card on this tab." rows={revenueEntries.slice(0, 8).map((entry) => ({ id: entry.id, title: entry.label, meta: `${statusLabel(entry.lifecycleStage)} / ${formatDateLabel(entry.expectedAt)}`, amount: formatCurrency(entry.amountCents / 100) }))} />
      </div>
    </div>
  );
}

function departmentMatches(department: string | null, cat: { code: string; name: string }) {
  if (!department) return false;
  const value = department.toLowerCase();
  return value === cat.code.toLowerCase() || value.includes(cat.name.toLowerCase());
}

function CrewPayrollList({ projectId }: { projectId: string }) {
  return (
    <div className="dashboard-card">
      <div className="dashboard-card-header">
        <h2 className={COMMAND_LABEL_CLASSES}>Crew Payroll</h2>
      </div>
      <div className="dashboard-card-body space-y-3">
        <p className="text-sm text-muted">
          Track hired crew payment status, then finish payroll closeout from Wrap.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/app/production/projects/${projectId}?tab=crew`}
            className="border border-card-border px-3 py-2 text-[10px] uppercase tracking-widest text-steel transition-colors hover:border-steel hover:bg-white/5 font-[family-name:var(--font-heading)]"
          >
            Crew roster
          </Link>
          <Link
            href={`/app/production/projects/${projectId}/wrap/closeouts`}
            className="border border-steel bg-steel px-3 py-2 text-[10px] uppercase tracking-widest text-black transition-colors hover:bg-white font-[family-name:var(--font-heading)]"
          >
            Payroll closeout
          </Link>
        </div>
      </div>
    </div>
  );
}

// `emptyDetail` is required for the same reason EmptyState makes `detail`
// required: all three of these lists are filled from somewhere other than this
// card, and "No vendor quotes are linked yet." on its own never said where.
function CloseList({ title, rows, empty, emptyDetail }: { title: string; rows: Array<{ id: string; title: string; meta: string; amount: string; href?: string }>; empty: string; emptyDetail: string }) {
  return (
    <div className="dashboard-card">
      <div className="dashboard-card-header"><h2 className={COMMAND_LABEL_CLASSES}>{title}</h2></div>
      <div className="dashboard-card-body">
        {rows.length === 0 ? <EmptyState title={empty} detail={emptyDetail} /> : (
          <div className="space-y-3">{rows.map((row) => (
            row.href ? (
              <Link
                key={row.id}
                href={row.href}
                className="flex items-start justify-between gap-3 border-b border-card-border/30 pb-3 transition-colors hover:text-steel last:border-0 last:pb-0"
              >
                <div><p className="text-white text-sm">{row.title}</p><p className="text-muted text-xs mt-1">{row.meta}</p></div>
                <p className="text-white text-sm tabular-nums">{row.amount}</p>
              </Link>
            ) : (
              <div key={row.id} className="flex items-start justify-between gap-3 border-b border-card-border/30 pb-3 last:border-0 last:pb-0">
                <div><p className="text-white text-sm">{row.title}</p><p className="text-muted text-xs mt-1">{row.meta}</p></div>
                <p className="text-white text-sm tabular-nums">{row.amount}</p>
              </div>
            )
          ))}</div>
        )}
      </div>
    </div>
  );
}

function ClientCommandPanel({ clientView, project }: { clientView: ReturnType<typeof buildClientBudgetView>; project: CommandProject | null }) {
  return (
    <div className="dashboard-card">
      <div className="dashboard-card-header">
        <h2 className={COMMAND_LABEL_CLASSES}>Client View</h2>
      </div>
      <div className="dashboard-card-body space-y-5">
        <div>
          <p className={COMMAND_LABEL_CLASSES}>{project?.clientName ?? "Client"}</p>
          <h2 className="text-white text-2xl font-semibold mt-1">{clientView.packageTitle} {clientView.totalPrice != null ? `- ${formatCurrency(clientView.totalPrice)}` : ""}</h2>
        </div>
        <ClientBox title="Includes">{clientView.deliverables.length === 0 ? <p className="text-muted text-sm">Deliverables to be confirmed.</p> : <ul className="space-y-2">{clientView.deliverables.map((item) => <li key={item.name} className="text-muted text-sm"><span className="text-white">{item.name}</span>{item.platform ? ` / ${item.platform}` : ""}{item.rights ? ` / ${item.rights}` : ""}</li>)}</ul>}</ClientBox>
        <ClientBox title="Rights Included"><ul className="space-y-2">{clientView.rightsIncluded.map((item) => <li key={item} className="text-muted text-sm">{item}</li>)}</ul></ClientBox>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <ClientList title="Payment Schedule" items={clientView.paymentSchedule} />
          <ClientList title="Assumptions" items={clientView.assumptions} />
          <ClientList title="Excludes" items={clientView.exclusions} />
        </div>
      </div>
    </div>
  );
}

function ClientBox({ title, children }: { title: string; children: ReactNode }) {
  return <div className="border border-card-border rounded p-4 bg-black/20"><p className={COMMAND_LABEL_CLASSES}>{title}</p><div className="mt-3">{children}</div></div>;
}

function ClientList({ title, items }: { title: string; items: string[] }) {
  return <div className="border border-card-border rounded p-4 bg-black/20"><p className={COMMAND_LABEL_CLASSES}>{title}</p><ul className="space-y-2 mt-3">{items.map((item) => <li key={item} className="text-muted text-sm">{item}</li>)}</ul></div>;
}

function TemplateImportModal({ onClose, onAddComponent }: { onClose: () => void; onAddComponent: (description: string) => void }) {
  const templateAddOns: BudgetTemplate[] = [
    {
      name: "Paid Social Whitelisting Package",
      description: "Paid creator-handle usage with contract and media clearance.",
      deliverables: ["Whitelisting authorization", "Paid social usage window", "Handle access notes"],
      rightsAssumptions: ["Paid media and creator handle authorization required"],
      costComponents: ["Whitelisting fee", "Paid media usage", "Legal review"],
      exclusions: ["Media spend", "Perpetual rights", "Broadcast"],
      riskChecks: ["Add paid usage language", "Confirm platform permissions", "Set expiration"],
    },
    {
      name: "Multi-Platform Creator Bundle",
      description: "One creator package across TikTok, Instagram, and YouTube Shorts.",
      deliverables: ["TikTok video", "Instagram Reel", "YouTube Short", "Caption set"],
      rightsAssumptions: ["Organic posting by platform unless paid usage is priced"],
      costComponents: ["Creator package fee", "Posting fees", "Producer oversight"],
      exclusions: ["Whitelisting", "Exclusivity", "Affiliate commission"],
      riskChecks: ["Confirm platform list", "Confirm revision count", "Confirm usage term"],
    },
    {
      name: "Organic Only Creator Package",
      description: "Low-risk organic creator posting without paid usage grant.",
      deliverables: ["Organic post", "Caption", "Metrics screenshot"],
      rightsAssumptions: ["Organic posting included", "Paid usage excluded"],
      costComponents: ["Creator fee", "Posting fee"],
      exclusions: ["Paid media", "Whitelisting", "Boosting"],
      riskChecks: ["Mark paid usage excluded", "Confirm FTC disclosure"],
    },
    {
      name: "Paid Usage Extension",
      description: "Extends existing creator rights into a new paid media window.",
      deliverables: ["Usage amendment", "Expiration event", "Billing line"],
      rightsAssumptions: ["Paid usage must be signed before media launch"],
      costComponents: ["Usage extension fee", "Rights markup"],
      exclusions: ["New deliverables", "Whitelisting unless listed"],
      riskChecks: ["Set expiration", "Map to AICP rights line"],
    },
    {
      name: "Exclusivity Add-On",
      description: "Category or competitor restriction layered onto a creator deal.",
      deliverables: ["Exclusivity clause", "Category list", "Window"],
      rightsAssumptions: ["Restriction must carry a separate fee"],
      costComponents: ["Exclusivity fee", "Legal review"],
      exclusions: ["Full exclusivity unless priced"],
      riskChecks: ["Confirm category", "Confirm territory", "Confirm expiration"],
    },
    {
      name: "Affiliate / Performance Bonus Add-On",
      description: "Bonus or commission layer tied to approved performance terms.",
      deliverables: ["Tracking link", "Promo code", "Bonus schedule"],
      rightsAssumptions: ["FTC and reporting terms required"],
      costComponents: ["Performance bonus", "Affiliate commission", "Reporting labor"],
      exclusions: ["Guaranteed media performance"],
      riskChecks: ["Set cap", "Confirm reporting source", "Confirm payout trigger"],
    },
  ];
  const templates = [...CREATOR_TEMPLATES, ...templateAddOns];

  return (
    <CommandModal title="Import Template" onClose={onClose}>
      <div className="space-y-3">
        {templates.map((template) => (
          <button
            key={template.name}
            onClick={() => onAddComponent(`Template: ${template.name}`)}
            className="block w-full border border-card-border bg-black/20 p-3 text-left hover:border-steel hover:bg-black/40 transition-colors"
          >
            <span className="block text-sm font-semibold text-white">{template.name}</span>
            <span className="mt-1 block text-xs text-muted">{template.description}</span>
            <span className="mt-2 block text-[10px] uppercase tracking-widest text-muted/70 font-[family-name:var(--font-heading)]">
              {template.deliverables.slice(0, 3).join(" / ")}
            </span>
          </button>
        ))}
      </div>
    </CommandModal>
  );
}

interface ImportPreviewRow {
  category: string;
  sectionLabel: string;
  description: string;
  rate: number;
  rateType: string;
  quantity: number;
  days: number;
  sheetTotal: number;
  computedTotal: number;
  reconciles: boolean;
  needsReview: boolean;
  warnings: string[];
  _key?: string;
}

/**
 * Import a production budget from an .xlsx / .csv spreadsheet. Upload parses on
 * the server (no write) and returns a preview; the producer reviews / fixes
 * categories and amounts, then commits. Mirrors the additive get-or-create
 * pattern of Import from Estimate. Money is whole dollars end to end.
 */
function ImportExcelModal({
  projectId,
  onClose,
  onImported,
  confirm,
  initialPreview = null,
}: {
  projectId: string;
  initialPreview?: SheetsImportPreview | null;
  onClose: () => void;
  onImported: () => void;
  confirm: ReturnType<typeof useConfirmDialog>["confirm"];
}) {
  const apiUrl = `/api/production/projects/${projectId}/budget/import-excel`;
  const inputClass =
    "w-full bg-black/60 border border-card-border text-white text-sm px-2 py-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel";

  const [fileName, setFileName] = useState<string | null>(initialPreview?.fileName ?? null);
  const [rows, setRows] = useState<ImportPreviewRow[] | null>(() =>
    initialPreview
      ? (initialPreview.rows as ImportPreviewRow[]).map((r) => ({ ...r, _key: crypto.randomUUID() }))
      : null,
  );
  const [parseErrors, setParseErrors] = useState<string[]>(initialPreview?.errors ?? []);
  const [mode, setMode] = useState<"append" | "replace">("append");
  const [status, setStatus] = useState<"idle" | "parsing" | "importing">("idle");
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File) {
    setError(null);
    setRows(null);
    setStatus("parsing");
    setFileName(file.name);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch(apiUrl, { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new ApiMessageError(data.error || "The spreadsheet could not be read. Try again.");
      const previewRows = ((data.rows as ImportPreviewRow[]) ?? []).map((r) => ({
        ...r,
        _key: crypto.randomUUID(),
      }));
      setRows(previewRows);
      setParseErrors((data.errors as string[]) ?? []);
    } catch (e) {
      setError(displayErrorMessage(e, "The spreadsheet could not be read. Try again."));
    } finally {
      setStatus("idle");
    }
  }

  function patchRow(index: number, patch: Partial<ImportPreviewRow>) {
    setRows((prev) =>
      prev
        ? prev.map((row, i) =>
            i === index
              ? { ...row, ...patch, needsReview: (patch.category ?? row.category) === "" }
              : row,
          )
        : prev,
    );
  }

  function removeRow(index: number) {
    setRows((prev) => (prev ? prev.filter((_, i) => i !== index) : prev));
  }

  const importable = rows?.filter((r) => r.category !== "") ?? [];
  const hasUnassigned = rows?.some((r) => r.category === "") ?? false;
  const importTotal = importable.reduce(
    (sum, r) => sum + Math.round(r.rate * r.quantity * r.days),
    0,
  );

  async function handleImport() {
    if (!rows || importable.length === 0 || hasUnassigned) return;
    if (mode === "replace") {
      const ok = await confirm({
        message: `Replace will delete the existing budget lines on this project (crew-synced lines are kept) and replace them with these ${importable.length} imported line${importable.length === 1 ? "" : "s"}. This cannot be undone. Continue?`,
        destructive: true,
      });
      if (!ok) return;
    }
    setError(null);
    setStatus("importing");
    try {
      const res = await fetch(apiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          rows: importable.map((r) => ({
            category: r.category,
            description: r.description,
            rate: Math.round(r.rate),
            rateType: r.rateType,
            quantity: r.quantity,
            days: r.days,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new ApiMessageError(data.error || "The budget could not be imported. Try again.");
      onImported();
    } catch (e) {
      setError(displayErrorMessage(e, "The budget could not be imported. Try again."));
      setStatus("idle");
    }
  }

  return (
    <CommandModal title="Import Budget from Spreadsheet" onClose={onClose}>
      <div className="space-y-4">
        {!rows && (
          <FormField label="Budget spreadsheet (.xlsx or .csv)">
            <input
              type="file"
              accept=".xlsx,.xls,.csv,.tsv"
              aria-label="Budget spreadsheet"
              disabled={status === "parsing"}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFile(f);
              }}
              className="w-full text-sm text-muted file:mr-3 file:border file:border-card-border file:bg-black/60 file:text-steel file:px-3 file:py-1.5 file:text-[10px] file:uppercase file:tracking-widest file:cursor-pointer file:font-[family-name:var(--font-heading)]"
            />
            <p className="mt-2 text-xs text-muted">
              Reads an AICP-sectioned budget (sections like &quot;A. PRE-PRODUCTION&quot; with
              Description / Rate / Days / Total). Nothing is saved until you review and confirm.
            </p>
          </FormField>
        )}

        {status === "parsing" && <p className="text-sm text-muted">Reading {fileName}…</p>}
        {error && (
          <p className="text-sm text-red-400 border border-red-400/40 bg-red-400/10 px-3 py-2">{error}</p>
        )}

        {rows && (
          <>
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-muted">
                {fileName}: {rows.length} line{rows.length === 1 ? "" : "s"} parsed
                {parseErrors.length ? `, ${parseErrors.length} skipped` : ""}.
              </p>
              <button
                onClick={() => {
                  setRows(null);
                  setError(null);
                  setParseErrors([]);
                }}
                className="text-[10px] uppercase tracking-widest text-muted hover:text-white font-[family-name:var(--font-heading)]"
              >
                Choose another file
              </button>
            </div>

            {parseErrors.length > 0 && (
              <details className="text-xs border border-amber-400/40 bg-amber-400/10 px-3 py-2">
                <summary className="cursor-pointer text-amber-300">
                  {parseErrors.length} row{parseErrors.length === 1 ? "" : "s"} skipped (not imported), click to review
                </summary>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-muted max-h-32 overflow-auto">
                  {parseErrors.map((msg, i) => (
                    <li key={i}>{msg}</li>
                  ))}
                </ul>
              </details>
            )}
            {hasUnassigned && (
              <p className="text-xs text-amber-300 border border-amber-400/40 bg-amber-400/10 px-3 py-2">
                Some rows have no category. Assign an AICP category to each highlighted row, or remove it, before importing.
              </p>
            )}

            <p className="text-[10px] leading-snug text-muted/70">
              {BUDGET_FIELD_HELP.aicpCategory}
            </p>
            <div className="max-h-80 overflow-auto border border-card-border">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-card">
                  <tr className="text-muted uppercase tracking-widest text-[10px] font-[family-name:var(--font-heading)]">
                    <th className="px-2 py-1.5 text-left">Cat</th>
                    <th className="px-2 py-1.5 text-left">Description</th>
                    <th className="px-2 py-1.5 text-right">Rate $</th>
                    <th className="px-2 py-1.5 text-right">Qty</th>
                    <th className="px-2 py-1.5 text-right">Days</th>
                    <th className="px-2 py-1.5 text-right">Total</th>
                    <th className="px-2 py-1.5" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, i) => (
                    <tr key={row._key ?? i} className={`border-t border-card-border/60 ${row.needsReview ? "bg-amber-400/5" : ""}`}>
                      <td className="px-2 py-1 align-top">
                        <select
                          aria-label={`AICP category for ${row.description}`}
                          value={row.category}
                          onChange={(e) => patchRow(i, { category: e.target.value })}
                          className={`${inputClass} ${row.needsReview ? "border-amber-400/60" : ""}`}
                        >
                          <option value="">--</option>
                          {AICP_CATEGORIES.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.code} · {c.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-1 align-top min-w-[14rem]">
                        <input
                          aria-label="Line description"
                          value={row.description}
                          onChange={(e) => patchRow(i, { description: e.target.value })}
                          className={inputClass}
                        />
                        {row.warnings.length > 0 && (
                          <span className="mt-0.5 block text-[10px] text-muted/80">{row.warnings[0]}</span>
                        )}
                      </td>
                      <td className="px-2 py-1 align-top w-24">
                        <input
                          aria-label="Rate in dollars"
                          {...MONEY_INPUT_PROPS}
                          min={0}
                          value={row.rate}
                          onChange={(e) => patchRow(i, { rate: Math.max(0, roundToCents(Number(e.target.value) || 0)) })}
                          className={`${inputClass} text-right`}
                        />
                      </td>
                      <td className="px-2 py-1 align-top w-16">
                        <input
                          aria-label="Quantity"
                          type="number"
                          min={0}
                          value={row.quantity}
                          onChange={(e) => patchRow(i, { quantity: Math.max(0, Number(e.target.value) || 0) })}
                          className={`${inputClass} text-right`}
                        />
                      </td>
                      <td className="px-2 py-1 align-top w-16">
                        <input
                          aria-label="Days"
                          type="number"
                          min={0}
                          value={row.days}
                          onChange={(e) => patchRow(i, { days: Math.max(0, Number(e.target.value) || 0) })}
                          className={`${inputClass} text-right`}
                        />
                      </td>
                      <td className="px-2 py-1 align-top text-right text-white whitespace-nowrap">
                        {formatCurrency(Math.round(row.rate * row.quantity * row.days))}
                      </td>
                      <td className="px-2 py-1 align-top text-center">
                        <button
                          onClick={() => removeRow(i)}
                          aria-label={`Remove ${row.description}`}
                          className="text-muted hover:text-red-400 transition-colors"
                        >
                          ×
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="radio" name="budget-import-mode" checked={mode === "append"} onChange={() => setMode("append")} />
                  Add to budget
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="radio" name="budget-import-mode" checked={mode === "replace"} onChange={() => setMode("replace")} />
                  Replace budget lines
                </label>
              </div>
              <p className="text-sm text-white">
                {importable.length} line{importable.length === 1 ? "" : "s"} ·{" "}
                <span className="font-semibold">{formatCurrency(importTotal)}</span>
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 pt-1">
              <button
                onClick={onClose}
                className="text-[10px] text-muted hover:text-white transition-colors uppercase tracking-widest font-[family-name:var(--font-heading)]"
              >
                Cancel
              </button>
              <button
                onClick={handleImport}
                disabled={importable.length === 0 || hasUnassigned || status === "importing"}
                className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-4 py-2 rounded hover:bg-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors font-[family-name:var(--font-heading)]"
              >
                {status === "importing"
                  ? "Importing…"
                  : `Import ${importable.length} line${importable.length === 1 ? "" : "s"}`}
              </button>
            </div>
          </>
        )}
      </div>
    </CommandModal>
  );
}

function StatusChip({ label, tone = "neutral" }: { label: string; tone?: "neutral" | "good" | "warn" }) {
  const toneClass = tone === "good" ? "border-green-400/40 text-green-300 bg-green-400/10" : tone === "warn" ? "border-amber-400/40 text-amber-300 bg-amber-400/10" : "border-card-border text-muted bg-black/20";
  return <span className={`inline-flex items-center rounded border px-2 py-1 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] ${toneClass}`}>{label}</span>;
}

function DeliverableQuickAddModal({
  title,
  platform,
  format,
  duration,
  dueDate,
  onTitleChange,
  onPlatformChange,
  onFormatChange,
  onDurationChange,
  onDueDateChange,
  onClose,
  onSave,
}: {
  title: string;
  platform: string;
  format: string;
  duration: string;
  dueDate: string;
  onTitleChange: (value: string) => void;
  onPlatformChange: (value: string) => void;
  onFormatChange: (value: string) => void;
  onDurationChange: (value: string) => void;
  onDueDateChange: (value: string) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  return (
    <CommandModal title="+ Add Deliverable" onClose={onClose}>
      <div className="space-y-4">
        <FormField label="Basic Info"><input aria-label="Title" value={title} onChange={(e) => onTitleChange(e.target.value)} placeholder="2 TikTok videos" className="w-full bg-black/60 border border-card-border text-white text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel" autoFocus /></FormField>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <FormField label="Platform"><input aria-label="Platform" value={platform} onChange={(e) => onPlatformChange(e.target.value)} placeholder="TikTok, Instagram, Meta Ads" className="w-full bg-black/60 border border-card-border text-white text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel" /></FormField>
          <FormField label="Format"><input aria-label="Format" value={format} onChange={(e) => onFormatChange(e.target.value)} placeholder="9:16, Reel, Story, Still" className="w-full bg-black/60 border border-card-border text-white text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel" /></FormField>
          <FormField label="Duration"><input aria-label="Duration" value={duration} onChange={(e) => onDurationChange(e.target.value)} placeholder="15s, 30s, 20 stills" className="w-full bg-black/60 border border-card-border text-white text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel" /></FormField>
          <FormField label="Due Date"><AdminDateInput aria-label="Due date" value={dueDate} onChange={(e) => onDueDateChange(e.target.value)} className="w-full bg-black/60 border border-card-border text-white text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel" /></FormField>
        </div>
        <ModalActions onClose={onClose} onSave={onSave} saveLabel="Add Deliverable" disabled={!title.trim()} />
      </div>
    </CommandModal>
  );
}

function RightsQuickAddModal({
  deliverables,
  deliverableId,
  mediaScope,
  territory,
  startsAt,
  endsAt,
  onDeliverableChange,
  onMediaScopeChange,
  onTerritoryChange,
  onStartsAtChange,
  onEndsAtChange,
  onClose,
  onSave,
}: {
  deliverables: CommandDeliverable[];
  deliverableId: string;
  mediaScope: string;
  territory: string;
  startsAt: string;
  endsAt: string;
  onDeliverableChange: (value: string) => void;
  onMediaScopeChange: (value: string) => void;
  onTerritoryChange: (value: string) => void;
  onStartsAtChange: (value: string) => void;
  onEndsAtChange: (value: string) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  return (
    <CommandModal title="+ Add Usage Right" onClose={onClose}>
      <div className="space-y-4">
        <FormField label="Deliverable"><select aria-label="Deliverable" value={deliverableId} onChange={(e) => onDeliverableChange(e.target.value)} className="w-full bg-black/60 border border-card-border text-white text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel">{deliverables.length === 0 && <option value="">Add a deliverable first</option>}{deliverables.map((deliverable) => <option key={deliverable.id} value={deliverable.id}>{deliverable.title}</option>)}</select></FormField>
        <FormField label="Usage Type"><input aria-label="Usage type" value={mediaScope} onChange={(e) => onMediaScopeChange(e.target.value)} placeholder="90-day paid social, Spark Ads, organic repost" className="w-full bg-black/60 border border-card-border text-white text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel" /></FormField>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <FormField label="Territory"><input aria-label="Territory" value={territory} onChange={(e) => onTerritoryChange(e.target.value)} placeholder="United States" className="w-full bg-black/60 border border-card-border text-white text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel" /></FormField>
          <FormField label="Start Date"><AdminDateInput aria-label="Start date" value={startsAt} onChange={(e) => onStartsAtChange(e.target.value)} className="w-full bg-black/60 border border-card-border text-white text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel" /></FormField>
          <FormField label="End Date"><AdminDateInput aria-label="End date" value={endsAt} onChange={(e) => onEndsAtChange(e.target.value)} className="w-full bg-black/60 border border-card-border text-white text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel" /></FormField>
        </div>
        <ModalActions
          onClose={onClose}
          onSave={onSave}
          saveLabel="Add Usage Right"
          disabled={!deliverableId || deliverables.length === 0 || !mediaScope.trim() || !territory.trim() || isInvalidBudgetDateRange(startsAt, endsAt)}
        />
      </div>
    </CommandModal>
  );
}

function CommandModal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  return (
    <DialogShell
      open
      onClose={onClose}
      title={title}
      closeLabel={`Close ${title}`}
      maxWidthClass="max-w-2xl"
    >
      {children}
    </DialogShell>
  );
}

function FormField({ label, helpText, children }: { label: string; helpText?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className={COMMAND_LABEL_CLASSES}>{label}</span>
      <div className="mt-1">{children}</div>
      {helpText && <p className="mt-1 text-[10px] leading-snug text-muted/70">{helpText}</p>}
    </label>
  );
}

function ModalActions({ onClose, onSave, saveLabel, disabled }: { onClose: () => void; onSave: () => void; saveLabel: string; disabled?: boolean }) {
  return (
    <div className="flex items-center justify-end gap-3 pt-2">
      <button onClick={onClose} className="text-[10px] text-muted hover:text-white transition-colors uppercase tracking-widest font-[family-name:var(--font-heading)]">Cancel</button>
      <button onClick={onSave} disabled={disabled} className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-4 py-2 rounded hover:bg-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors font-[family-name:var(--font-heading)]">{saveLabel}</button>
    </div>
  );
}

// ── Line Item Row ──

function LineItemRow({
  item,
  projectId,
  onUpdate,
  onDelete,
}: {
  item: BudgetLineItemEntry;
  projectId: string;
  onUpdate: (field: string, value: unknown) => void;
  onDelete: () => void;
}) {
  const sub = lineSubtotal(item);
  const est = lineEstimated(item);
  const mkup = lineMarkupTotal(item);
  const grand = lineGrandTotal(item);
  const variance = lineVariance(item);
  const varDisplay = formatVariance(variance);

  const tdBase = "px-2 py-2.5";
  const tdMoney = "px-3 py-2.5 text-right tabular-nums";
  return (
    <tr className="border-b border-card-border/30 group hover:bg-white/[0.015]">
      <td className="sticky left-0 z-10 bg-card px-3 py-2.5">
        <TextCell value={item.description} onSave={(v) => onUpdate("description", v)} />
        {item.sourceProjectCrewId && (
          <Link
            href={`/app/production/projects/${projectId}?tab=crew`}
            className="mt-1 inline-flex items-center gap-1 text-[9px] uppercase tracking-widest text-muted hover:text-steel transition-colors font-[family-name:var(--font-heading)]"
            aria-label="View this crew member on the Crew tab"
          >
            <span aria-hidden="true">↳</span>
            <span>From Crew</span>
          </Link>
        )}
      </td>
      <td className={tdBase}>
        <NumericCell value={item.rate} onSave={(v) => onUpdate("rate", Math.round(v * 100) / 100)} />
      </td>
      <td className={tdBase}>
        <select
          value={item.rateType}
          onChange={(e) => onUpdate("rateType", e.target.value)}
          className="w-full bg-black/30 border border-card-border/40 text-[13px] text-muted text-right rounded-sm px-2 py-1.5 hover:border-card-border/70 hover:text-white focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel focus:text-white cursor-pointer transition-colors"
        >
          {RATE_TYPES.map((rt) => (
            <option key={rt} value={rt}>{RATE_TYPE_LABELS[rt]}</option>
          ))}
        </select>
      </td>
      <td className={tdBase}>
        <NumericCell value={item.quantity} onSave={(v) => onUpdate("quantity", v)} />
      </td>
      <td className={tdBase}>
        <NumericCell value={item.days} onSave={(v) => onUpdate("days", v)} />
      </td>
      <td className={`${tdMoney} text-[15px] text-white`}>
        {formatCurrency(sub)}
      </td>
      <td className={tdBase}>
        <NumericCell value={item.otRate} onSave={(v) => onUpdate("otRate", Math.round(v * 100) / 100)} className="text-muted/70" />
      </td>
      <td className={tdBase}>
        <NumericCell value={item.otHours} onSave={(v) => onUpdate("otHours", v)} className="text-muted/70" />
      </td>
      <td className={`${tdMoney} text-[15px] text-white`}>
        {formatCurrency(est)}
      </td>
      <td className={tdBase}>
        <NumericCell value={item.markupPercent} onSave={(v) => onUpdate("markupPercent", v)} className="text-muted/70" />
      </td>
      <td className={tdBase}>
        {/*
          Mkup $ is bidirectional with Mkup %. Producers think in dollars
          ("this markup adds $4,300 to my line"), not percentages, so the
          $ column needs to look editable. Typing a dollar amount back-
          calculates a percent against the line's estimated total and saves
          markupPercent. If estimated is 0 (no rate / qty / days yet) we
          fall back to saving 0% because there is no base to compute against.
        */}
        <NumericCell
          value={mkup}
          onSave={(v) => {
            const estimated = lineEstimated(item);
            if (estimated <= 0) {
              onUpdate("markupPercent", 0);
              return;
            }
            const newPercent = Math.round((v / estimated) * 10000) / 100;
            onUpdate("markupPercent", newPercent);
          }}
          className="text-muted/70"
        />
      </td>
      <td className={`${tdMoney} text-[15px] text-white font-semibold`}>
        {formatCurrency(grand)}
      </td>
      <td className={tdBase}>
        <NumericCell
          value={item.actual ?? 0}
          onSave={(v) => onUpdate("actual", v > 0 ? Math.round(v * 100) / 100 : null)}
          className="text-amber-300"
        />
      </td>
      <td className={`${tdMoney} text-[14px] ${varDisplay.color}`}>
        {varDisplay.text}
      </td>
      <td className="px-2 py-2.5 text-center">
        <button
          onClick={onDelete}
          className="text-muted hover:text-red-400 text-sm opacity-0 group-hover:opacity-100 transition-opacity"
          aria-label={`Delete ${item.description}`}
        >
          ×
        </button>
      </td>
    </tr>
  );
}

// ── Summary Helpers ──

function CollapsibleCard({
  title,
  count,
  action,
  defaultExpanded,
  children,
}: {
  title: string;
  count?: string | number;
  action?: ReactNode;
  defaultExpanded?: boolean;
  children?: ReactNode;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded ?? false);
  const hasBody = children !== undefined && children !== null && children !== false;
  return (
    <section className="dashboard-card overflow-hidden">
      <div className="flex items-center gap-3 px-5 py-3 bg-black/40">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="flex flex-1 items-center gap-3 text-left"
        >
          <span
            className={`inline-block text-muted transition-transform ${expanded ? "rotate-90" : ""}`}
            aria-hidden
          >
            ▸
          </span>
          <h3 className="text-sm uppercase tracking-widest text-white font-[family-name:var(--font-heading)] font-bold">
            {title}
          </h3>
          {count !== undefined && count !== "" && (
            <span className="text-[10px] uppercase tracking-widest text-muted">{count}</span>
          )}
        </button>
        {action ? <div className="flex items-center gap-2">{action}</div> : null}
      </div>
      {expanded && hasBody ? <div>{children}</div> : null}
    </section>
  );
}

function ChangeOrdersPanel({
  projectId,
  changeOrders,
}: {
  projectId: string;
  changeOrders: ChangeOrderListItem[];
}) {
  const newHref = `/app/production/projects/${projectId}/change-orders/new`;
  const action = (
    <Link
      href={newHref}
      className="px-3 py-1.5 bg-steel text-black rounded text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] hover:bg-white transition-colors"
    >
      New change order
    </Link>
  );
  return (
    <CollapsibleCard
      title="Change Orders"
      count={changeOrders.length === 0 ? "None yet" : changeOrders.length}
      action={action}
      defaultExpanded={changeOrders.length > 0}
    >
      {changeOrders.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-chrome border-b border-card-border/40 bg-black/20">
                <th scope="col" className="py-2 px-5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">Number</th>
                <th scope="col" className="py-2 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">Title</th>
                <th scope="col" className="py-2 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">Status</th>
                <th scope="col" className="py-2 text-right text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">Amount</th>
                <th scope="col" className="py-2 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">Requested by</th>
                <th scope="col" className="py-2 pr-5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">Created</th>
              </tr>
            </thead>
            <tbody>
              {changeOrders.map((co) => (
                <tr key={co.id} className="border-b border-card-border/40 hover:bg-white/5">
                  <td className="py-2 px-5">
                    <Link
                      href={`/app/production/projects/${projectId}/change-orders/${co.id}`}
                      className="text-steel hover:underline"
                    >
                      {co.number}
                    </Link>
                  </td>
                  <td className="py-2 text-white">{co.title}</td>
                  <td className="py-2">
                    <ChangeOrderStatusChip status={co.status} />
                  </td>
                  <td className="py-2 text-right text-chrome tabular-nums">
                    {co.clientPriceDeltaCents != null
                      ? formatChangeOrderDelta(co.clientPriceDeltaCents)
                      : ""}
                  </td>
                  <td className="py-2 text-chrome text-xs">
                    {co.requestedByUser?.name ?? ""}
                  </td>
                  <td className="py-2 text-muted text-xs pr-5">
                    {co.createdAt.slice(0, 10)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </CollapsibleCard>
  );
}

function FundingSection({
  projectId,
  fundingStatus,
  onActed,
}: {
  projectId: string;
  fundingStatus: FundingStatusData | null;
  onActed: () => void;
}) {
  const milestoneCount = fundingStatus?.milestones?.length ?? 0;
  const hasPO = Boolean(fundingStatus?.poNumber);
  const populated = hasPO || milestoneCount > 0;
  return (
    <CollapsibleCard
      title="Funding"
      count={
        populated
          ? milestoneCount > 0
            ? `${milestoneCount} milestone${milestoneCount === 1 ? "" : "s"}`
            : "PO set"
          : "Not set"
      }
      defaultExpanded={!populated || milestoneCount > 0}
    >
      <div className="px-5 py-4 space-y-5">
        <FundingStatusPanel
          projectId={projectId}
          initial={{
            poNumber: fundingStatus?.poNumber ?? "",
            poCoveragePercent: fundingStatus?.poCoveragePercent ?? 0,
            depositReceived: fundingStatus?.depositReceived ?? false,
            depositAmount: fundingStatus?.depositAmount ?? null,
            retentionPercent: fundingStatus?.retentionPercent ?? 0,
            notes: fundingStatus?.notes ?? "",
          }}
        />
        <FundingMilestoneList
          projectId={projectId}
          milestones={(fundingStatus?.milestones ?? []).map((m) => ({
            id: m.id,
            kind: m.kind,
            label: m.label,
            amount: m.amount,
            dueDate: m.dueDate,
            triggered: m.triggered,
            triggeredAt: m.triggeredAt,
          }))}
          onActed={onActed}
        />
      </div>
    </CollapsibleCard>
  );
}

function BurnSection({ report }: { report: BurnReport | null }) {
  if (!report) return null;
  const noData = report.daysTotal === 0 && report.daysCompleted === 0;
  if (noData) return null;
  const fmt = (n: number) => {
    const sign = n < 0 ? "-" : "";
    return `${sign}$${Math.abs(Math.round(n)).toLocaleString()}`;
  };
  const paceTone: Record<Pace, string> = {
    under: "text-green-300",
    on: "text-steel",
    over: "text-red-300",
  };
  const paceLabel: Record<Pace, string> = {
    under: "Under pace",
    on: "On pace",
    over: "Over pace",
  };
  const paceSignal = (
    <span className={`text-[10px] uppercase tracking-widest ${paceTone[report.pace]}`}>
      {paceLabel[report.pace]}
    </span>
  );
  return (
    <CollapsibleCard title="Burn" action={paceSignal} defaultExpanded={report.pace === "over"}>
      <div className="dashboard-card-body">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div>
            <p className="text-[10px] uppercase tracking-widest text-muted">Day</p>
            <p className="mt-1 text-2xl font-[family-name:var(--font-heading)] text-steel">
              {report.daysCompleted + report.daysInProgress} / {report.daysTotal}
            </p>
            <p className="text-[10px] text-muted/70 mt-0.5">{report.daysRemaining} remaining</p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-widest text-muted">Spend To Date</p>
            <p className="mt-1 text-2xl font-[family-name:var(--font-heading)] text-steel">
              {fmt(report.spendToDate)}
            </p>
            <p className="text-[10px] text-muted/70 mt-0.5">{fmt(report.avgDailyBurn)}/day avg</p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-widest text-muted">Projected End-of-Shoot</p>
            <p className={`mt-1 text-2xl font-[family-name:var(--font-heading)] ${paceTone[report.pace]}`}>
              {fmt(report.projectedEndOfShoot)}
            </p>
            <p className="text-[10px] text-muted/70 mt-0.5">vs budget {fmt(report.budgetGrandTotal)}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-widest text-muted">Pace</p>
            <p className={`mt-1 text-2xl font-[family-name:var(--font-heading)] ${paceTone[report.pace]}`}>
              {paceLabel[report.pace]}
            </p>
            <p className={`text-[10px] mt-0.5 ${paceTone[report.pace]}`}>
              {report.variance >= 0 ? "+" : ""}{fmt(report.variance)} ({(report.variancePercent * 100).toFixed(1)}%)
            </p>
          </div>
        </div>
        {report.insufficientData && (
          <p className="mt-4 pt-4 border-t border-card-border/30 text-[11px] text-muted/70">
            Need at least one wrapped day before pace projections become meaningful.
          </p>
        )}
        {report.byDepartment.length > 0 && (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-card-border">
                  <th scope="col" className="py-2 px-4 text-left text-[10px] uppercase tracking-widest text-muted">Category</th>
                  <th scope="col" className="py-2 px-2 text-right text-[10px] uppercase tracking-widest text-muted">Estimate</th>
                  <th scope="col" className="py-2 px-2 text-right text-[10px] uppercase tracking-widest text-muted">Paid</th>
                  <th scope="col" className="py-2 px-2 text-right text-[10px] uppercase tracking-widest text-muted">Committed</th>
                  <th scope="col" className="py-2 px-2 text-right text-[10px] uppercase tracking-widest text-muted">Forecast</th>
                  <th scope="col" className="py-2 px-2 text-left text-[10px] uppercase tracking-widest text-muted">Pace</th>
                </tr>
              </thead>
              <tbody>
                {report.byDepartment.map((dept) => (
                  <tr key={dept.code} className="border-b border-card-border/40">
                    <td className="py-2 px-4">
                      {dept.code !== UNCATEGORIZED_DEPARTMENT_CODE && (
                        <span className="text-[10px] uppercase tracking-widest text-muted/60 mr-2">{dept.code}</span>
                      )}
                      <span className="text-steel">{dept.name}</span>
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums text-chrome">{fmt(dept.estimate)}</td>
                    <td className="py-2 px-2 text-right tabular-nums text-chrome">{fmt(dept.actual)}</td>
                    <td className="py-2 px-2 text-right tabular-nums text-chrome">{fmt(dept.committed)}</td>
                    <td className={`py-2 px-2 text-right tabular-nums font-semibold ${paceTone[dept.pace]}`}>{fmt(dept.forecast)}</td>
                    <td className={`py-2 px-2 ${paceTone[dept.pace]}`}>
                      <span className="text-[10px] uppercase tracking-widest">
                        {dept.pace === "over" ? "Over" : dept.pace === "under" ? "Under" : "On"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </CollapsibleCard>
  );
}

// Raw DB enum -> what a producer calls it. Exhaustive against
// LedgerSourceType (prisma/schema.prisma), so a screen never shows a
// snake_case value; an unrecognized future value still falls back to itself
// rather than crashing.
const SOURCE_TYPE_LABELS: Record<string, string> = {
  vendor_commitment: "Vendor booking",
  purchase_order: "PO",
  vendor_invoice: "Vendor invoice",
  booking: "Resource booking",
  crew_call: "Crew",
  rental_quote: "Rental quote",
  change_order: "Change order",
  hot_cost: "Hot cost",
  crew_invoice: "Crew invoice",
  project_crew: "Crew",
  manual: "Manual entry",
};

function sourceTypeLabel(sourceType: string): string {
  return SOURCE_TYPE_LABELS[sourceType] ?? sourceType;
}

function CommitmentsSection({
  projectId,
  ledger,
  pipeline,
}: {
  projectId: string;
  ledger: CommitmentLedgerEntry[];
  pipeline: VendorPipelineData | null;
}) {
  const fmt = (n: number) => (n < 0 ? "-$" : "$") + Math.abs(n).toLocaleString();
  const ledgerPage = ledger.slice(0, 100);

  // Vendor suggestions row: the vendors this workspace books most for a
  // project like this one. An aid, not a record, so a non-ok response or a
  // network failure just leaves the row empty rather than surfacing an
  // error. The request counter guards against an in-flight response
  // landing after a newer one already resolved.
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [suggestItems, setSuggestItems] = useState<AssistItem[]>([]);
  const suggestRequestRef = useRef(0);

  const loadVendorSuggestions = useCallback(async () => {
    const requestId = ++suggestRequestRef.current;
    setSuggestLoading(true);
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/vendors/suggestions`,
        { credentials: "include" },
      );
      if (!res.ok) {
        if (suggestRequestRef.current === requestId) setSuggestItems([]);
        return;
      }
      const data: VendorSuggestionsResponse = await res.json();
      if (suggestRequestRef.current !== requestId) return;
      const rawItems = Array.isArray(data?.items) ? data.items : [];
      const items: AssistItem[] = rawItems.slice(0, 6).map((suggestion) => {
        const location = [suggestion.category, suggestion.city]
          .filter(Boolean)
          .join(" · ");
        const hint =
          location.length > 0
            ? location
            : suggestion.projectCount > 1
              ? `${suggestion.projectCount} jobs`
              : undefined;
        return {
          key: `vendor:${suggestion.vendorId}`,
          label: suggestion.name,
          hint,
          reason: suggestion.reason,
          onApply: () => {
            window.location.assign(sourcingHref(projectId, suggestion.vendorId));
          },
        };
      });
      setSuggestItems(items);
    } catch {
      // failure-honesty: silent because the suggestion row is an aid, not a
      // record; an empty row is its honest state and the pipeline is
      // untouched.
      if (suggestRequestRef.current === requestId) setSuggestItems([]);
    } finally {
      if (suggestRequestRef.current === requestId) setSuggestLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadVendorSuggestions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, pipeline?.quotes.length, pipeline?.commitments.length]);
  const pipelineTotal = pipeline
    ? pipeline.quotes.length +
      pipeline.commitments.length +
      pipeline.purchaseOrders.length +
      pipeline.invoices.length
    : 0;
  const hasAny = ledger.length > 0 || pipelineTotal > 0;
  if (!hasAny) return null;
  return (
    <CollapsibleCard
      title="Committed costs"
      count={`${ledger.length} booked · ${pipelineTotal} pending`}
      defaultExpanded={false}
    >
      <div className="dashboard-card-body space-y-6">
        <div>
          <h4 className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-2">
            Committed costs
          </h4>
          {ledgerPage.length === 0 ? (
            <EmptyState
              title="No costs booked yet."
              detail="This list is written for you, not typed. Each row is stamped when money moves through the pipeline below: a quote accepted, a commitment approved, a purchase order raised, an invoice recorded. The pipeline has rows and this list does not, so those rows have not reached a stage that writes one yet."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-chrome">
                <thead>
                  <tr className="border-b border-card-border">
                    <th scope="col" className="py-2 pr-4 text-left text-[10px] uppercase tracking-widest text-muted">Occurred</th>
                    <th scope="col" className="py-2 pr-4 text-left text-[10px] uppercase tracking-widest text-muted">Source</th>
                    <th scope="col" className="py-2 pr-4 text-left text-[10px] uppercase tracking-widest text-muted">Department</th>
                    <th scope="col" className="py-2 pr-4 text-left text-[10px] uppercase tracking-widest text-muted">Label</th>
                    <th scope="col" className="py-2 text-right text-[10px] uppercase tracking-widest text-muted">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {ledgerPage.map((entry) => (
                    <tr key={entry.id} className="border-b border-card-border/50">
                      <td className="py-2 pr-4 whitespace-nowrap">{new Date(entry.occurredAt).toLocaleDateString()}</td>
                      <td className="py-2 pr-4">{sourceTypeLabel(entry.sourceType)}</td>
                      <td className="py-2 pr-4 text-muted">{entry.department ?? ""}</td>
                      <td className="py-2 pr-4 text-steel">{entry.label}</td>
                      <td className={`py-2 text-right font-[family-name:var(--font-heading)] ${entry.amount < 0 ? "text-red-300" : "text-chrome"}`}>{fmt(entry.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {ledger.length > 100 && (
                <p className="mt-2 text-[10px] text-muted uppercase tracking-widest">
                  Showing first 100 of {ledger.length} entries
                </p>
              )}
            </div>
          )}
        </div>
        {pipeline && (
          <div>
            <h4 className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-2">
              Vendor pipeline
            </h4>
            <AssistRow
              label="Suggested"
              items={suggestItems}
              loading={suggestLoading}
              // className replaces AssistRow's default row classes, so the
              // flex layout and chip gap have to be restated here; only the
              // side padding and the rule below differ from the default.
              className="flex flex-wrap items-center gap-1.5 px-0 pb-3"
            />
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <PipelineColumn title="Quotes" count={pipeline.quotes.length}>
                {pipeline.quotes.map((q) => (
                  <PipelineCard
                    key={q.id}
                    href={sourcingHref(projectId)}
                    vendor={q.vendor.name}
                    amount={q.subtotal}
                    chip={<VendorQuoteStatusChip status={q.status} />}
                  />
                ))}
              </PipelineColumn>
              <PipelineColumn title="Commitments" count={pipeline.commitments.length}>
                {pipeline.commitments.map((c) => (
                  <PipelineCard
                    key={c.id}
                    href="/app/vendors/commitments"
                    vendor={c.vendor.name}
                    amount={c.rate ?? 0}
                    chip={<VendorCommitmentStatusChip status={c.status} />}
                  />
                ))}
              </PipelineColumn>
              <PipelineColumn title="Purchase orders" count={pipeline.purchaseOrders.length}>
                {pipeline.purchaseOrders.map((p) => (
                  <PipelineCard
                    key={p.id}
                    href="/app/vendors/purchase-orders"
                    vendor={p.commitment.vendor.name}
                    amount={p.amount}
                    chip={<PurchaseOrderStatusChip status={p.status} />}
                  />
                ))}
              </PipelineColumn>
              <PipelineColumn title="Invoices" count={pipeline.invoices.length}>
                {pipeline.invoices.map((i) => (
                  <PipelineCard
                    key={i.id}
                    href="/app/vendors/invoices"
                    vendor={i.vendor.name}
                    amount={i.amount}
                    chip={i.paymentStatus ? <VendorPaymentStatusChip state={i.paymentStatus.state} /> : null}
                  />
                ))}
              </PipelineColumn>
            </div>
          </div>
        )}
      </div>
    </CollapsibleCard>
  );
}

function PipelineColumn({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <section className="border border-card-border rounded-md bg-card">
      <header className="px-3 py-2 border-b border-card-border flex items-center justify-between">
        <h5 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel">{title}</h5>
        <span className="text-[10px] text-muted">{count}</span>
      </header>
      <div className="p-2 space-y-2 min-h-[8rem]">{children}</div>
    </section>
  );
}

function PipelineCard({ href, vendor, amount, chip }: { href: string; vendor: string; amount: number; chip: ReactNode }) {
  return (
    <Link href={href} className="block border border-card-border rounded p-2 hover:bg-white/5">
      <div className="flex items-center justify-between">
        <span className="text-xs text-steel">{vendor}</span>
        {chip}
      </div>
      <div className="text-[10px] text-muted mt-1">${amount.toLocaleString()}</div>
    </Link>
  );
}

function OverageSection({
  projectId,
  budgetLineItems,
  requests,
  onActed,
}: {
  projectId: string;
  budgetLineItems: BudgetLineItemEntry[];
  requests: OverageCardProp[];
  onActed: () => void;
}) {
  const openCount = requests.filter((r) => !r.resolvedAt).length;
  return (
    <CollapsibleCard
      title="Overage"
      count={
        requests.length === 0
          ? "None yet"
          : openCount > 0
            ? `${openCount} open / ${requests.length} total`
            : `${requests.length} resolved`
      }
      defaultExpanded={openCount > 0}
    >
      <div className="dashboard-card-body space-y-5">
        <div>
          <h4 className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-3">
            New overage request
          </h4>
          <OverageRequestForm
            projectId={projectId}
            budgetLineItems={budgetLineItems.map((i) => ({
              id: i.id,
              category: i.category,
              description: i.description,
            }))}
            onActed={onActed}
          />
        </div>
        {requests.length > 0 && (
          <div>
            <h4 className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-3">
              Existing requests
            </h4>
            <div className="space-y-4">
              {requests.map((o) => (
                <OverageRequestCard key={o.id} overage={o} onActed={onActed} />
              ))}
            </div>
          </div>
        )}
      </div>
    </CollapsibleCard>
  );
}

function ActualsSection({
  projectId,
  entries,
  onActed,
}: {
  projectId: string;
  entries: ActualizationEntryProp[];
  onActed: () => void;
}) {
  const openCount = entries.filter((e) => e.status === "open").length;
  return (
    <CollapsibleCard
      title="Actuals"
      count={
        entries.length === 0
          ? "Not generated"
          : openCount > 0
            ? `${openCount} open / ${entries.length} total`
            : `${entries.length} reconciled`
      }
      action={<GenerateActualizationButton projectId={projectId} onActed={onActed} />}
      defaultExpanded={entries.length > 0}
    >
      {entries.length > 0 ? (
        <div className="dashboard-card-body">
          <ActualizationTable entries={entries} onActed={onActed} />
        </div>
      ) : (
        // This card defaults to collapsed when empty, so the blank body only
        // showed to whoever opened it on purpose, which is exactly the producer
        // who wanted to know why there was nothing in it.
        <div className="dashboard-card-body">
          <EmptyState
            title="No actuals generated yet."
            detail="Generating actuals compares each budget line against what was really committed and paid, and it is a run, not a form. Nothing appears here until you press Generate from budget at the top of this card, and it reads the numbers as they stand the moment you press it."
          />
        </div>
      )}
    </CollapsibleCard>
  );
}

function formatChangeOrderDelta(cents: number): string {
  const dollars = cents / 100;
  const sign = dollars < 0 ? "-" : "";
  return `${sign}$${Math.abs(dollars).toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

function SummaryRow({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
        {label}
      </span>
      <span className={`text-sm tabular-nums ${bold ? "text-white font-semibold" : "text-muted"}`}>
        {value}
      </span>
    </div>
  );
}

function PercentRow({
  label,
  fieldKey,
  percent,
  amount,
  onSave,
}: {
  label: string;
  fieldKey: BudgetFieldKey;
  percent: number;
  amount: number;
  onSave: (v: number) => void;
}) {
  const helpId = `budget-${fieldKey}-help`;
  return (
    <div>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
            {label}
          </span>
          <input
            aria-label={BUDGET_FIELD_LABELS[fieldKey]}
            aria-describedby={helpId}
            type="number"
            defaultValue={percent || ""}
            onBlur={(e) => {
              const v = parseFloat(e.target.value) || 0;
              if (v !== percent) onSave(v);
            }}
            className="w-14 bg-transparent text-right text-xs text-muted border-b border-card-border/30 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 px-1"
            placeholder="0"
          />
          <span className="text-[10px] text-muted">%</span>
        </div>
        <span className="text-sm text-muted tabular-nums">
          {amount > 0 ? formatCurrency(amount) : ""}
        </span>
      </div>
      <p id={helpId} className="mt-0.5 text-[10px] leading-snug text-muted/70">
        {BUDGET_FIELD_HELP[fieldKey]}
      </p>
    </div>
  );
}

// ── Deal Header ──

function DealHeader({
  budget,
  summary,
  onSave,
}: {
  budget: ProjectBudgetDetail;
  summary: BudgetSummary;
  onSave: (field: string, value: number | null) => void;
}) {
  const m = summary.margin;
  const labelClasses = "text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]";

  // Phase 7: when burden is enabled, show loaded margin everywhere; else fall back to unloaded.
  const burdenEnabled = !m.isUnloaded;
  const displayMarginAmount = burdenEnabled ? m.marginEstimateLoaded : m.marginEstimate;
  const displayMarginPercent = burdenEnabled ? m.marginPercentEstimateLoaded : m.marginPercentEstimate;
  const displayMeetsTarget = burdenEnabled ? m.meetsTargetLoaded : m.meetsTarget;
  const displayCostForecast = burdenEnabled ? m.costEstimateLoaded : m.costEstimate;
  const marginLabel = burdenEnabled ? "Margin (estimate, loaded)" : "Margin (estimate, unloaded)";
  const costForecastLabel = burdenEnabled ? "Cost Forecast (Grand Total, loaded)" : "Cost Forecast (Grand Total, unloaded)";

  // Color the margin tile based on target performance.
  let toneClass = "text-steel";
  if (m.hasClientPrice) {
    if (displayMarginAmount < 0) toneClass = "text-red-400";
    else if (displayMeetsTarget === false) toneClass = "text-amber-300";
    else if (displayMeetsTarget === true) toneClass = "text-green-400";
  }

  const hasChangeOrders = m.approvedChanges !== 0 || m.pendingChanges !== 0;

  return (
    <div className="dashboard-card">
      <div className="dashboard-card-header">
        <h2 className={labelClasses}>Deal</h2>
        {!m.hasClientPrice ? (
          <span className="ml-auto text-[10px] text-muted/60">
            Set contracted base to compute margin
          </span>
        ) : burdenEnabled ? (
          <span className="ml-auto text-[10px] text-muted/60">
            Loaded with fringes ({(m.burdenAmount).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })})
          </span>
        ) : (
          <span className="ml-auto text-[10px] text-muted/60">Margin shown is unloaded (before fringes)</span>
        )}
      </div>
      <div className="dashboard-card-body">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {/* Contracted Base: original signed contract */}
          <div>
            <p className={labelClasses}>Contracted Base</p>
            <DollarsInput
              fieldKey="contractedBase"
              valueCents={budget.contractedBaseCents}
              onSaveCents={(c) => onSave("contractedBaseCents", c)}
            />
            {hasChangeOrders && m.hasClientPrice && (
              <p className="text-[10px] text-muted/70 mt-1">
                Current price{" "}
                <span className="text-steel">{formatCurrency(m.clientPrice)}</span>
              </p>
            )}
            <p
              id="budget-contractedBase-help"
              className="mt-1 text-[10px] leading-snug text-muted/70"
            >
              {BUDGET_FIELD_HELP.contractedBase}
            </p>
          </div>

          {/* Agency Fee */}
          <div>
            <p className={labelClasses}>Agency Fee %</p>
            <PercentInput
              fieldKey="agencyFeePercent"
              value={budget.agencyFeePercent}
              onSave={(v) => onSave("agencyFeePercent", v)}
              tone={m.agencyFee > 0 ? "muted" : "muted-faint"}
              suffix={m.agencyFee > 0 ? `(${formatCurrency(m.agencyFee)})` : ""}
            />
            <p
              id="budget-agencyFeePercent-help"
              className="mt-1 text-[10px] leading-snug text-muted/70"
            >
              {BUDGET_FIELD_HELP.agencyFeePercent}
            </p>
          </div>

          {/* Internal Budget: derived display */}
          <div>
            <p className={labelClasses}>Internal Budget</p>
            <p className="text-white text-lg font-semibold tabular-nums mt-1">
              {m.hasClientPrice ? formatCurrency(m.internalBudget) : ""}
            </p>
            <p className="text-[10px] text-muted mt-0.5">
              {m.hasClientPrice && m.agencyFee > 0
                ? "current price minus agency fee"
                : "= current client price"}
            </p>
          </div>

          {/* Margin */}
          <div>
            <p className={labelClasses}>{marginLabel}</p>
            <p className={`text-lg font-semibold tabular-nums mt-1 ${toneClass}`}>
              {m.hasClientPrice ? formatCurrency(displayMarginAmount) : ""}
            </p>
            <p className={`text-[10px] mt-0.5 ${toneClass}`}>
              {m.hasClientPrice ? formatMarginPercent(displayMarginPercent) : ""}
              {hasConfiguredTargetMargin(budget.marginTargetPercent) && (
                <span className="text-muted/60 ml-1">
                  / target {budget.marginTargetPercent.toFixed(0)}%
                </span>
              )}
            </p>
            {burdenEnabled && m.burdenAmount > 0 && (
              <p className="text-[9px] text-muted/60 mt-0.5">
                +{formatCurrency(m.burdenAmount)} fringes incl
              </p>
            )}
          </div>
        </div>

        {/* Change order strip (only when relevant) */}
        {hasChangeOrders && m.hasClientPrice && (
          <div className="mt-3 pt-3 border-t border-card-border/30">
            <p className="text-[10px] text-muted/80">
              <span className={labelClasses}>Change orders</span>
              <span className="ml-3">Base {formatCurrency(m.contractedBase)}</span>
              {m.approvedChanges !== 0 && (
                <span className="ml-3">
                  Approved{" "}
                  <span className={m.approvedChanges > 0 ? "text-green-400" : "text-red-400"}>
                    {m.approvedChanges > 0 ? "+" : ""}
                    {formatCurrency(m.approvedChanges)}
                  </span>
                </span>
              )}
              {m.pendingChanges !== 0 && (
                <span className="ml-3 text-amber-300">
                  Pending{" "}
                  {m.pendingChanges > 0 ? "+" : ""}
                  {formatCurrency(m.pendingChanges)}
                </span>
              )}
            </p>
          </div>
        )}

        {/* Second row: target + cost summary + actual margin if any */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mt-4 pt-4 border-t border-card-border/30">
          <div>
            <p className={labelClasses}>Margin Target %</p>
            <PercentInput
              fieldKey="marginTargetPercent"
              value={budget.marginTargetPercent}
              onSave={(v) => onSave("marginTargetPercent", v)}
              tone="muted"
            />
            <p
              id="budget-marginTargetPercent-help"
              className="mt-1 text-[10px] leading-snug text-muted/70"
            >
              {BUDGET_FIELD_HELP.marginTargetPercent}
            </p>
          </div>
          <div className="md:col-span-3">
            <p className={labelClasses}>{costForecastLabel}</p>
            <p className="text-white text-sm font-semibold tabular-nums mt-1">
              {formatCurrency(displayCostForecast)}
            </p>
            {burdenEnabled && m.burdenAmount > 0 && (
              <p className="text-[10px] text-muted/70 mt-0.5">
                Before fringes {formatCurrency(m.costEstimate)} + fringes{" "}
                {formatCurrency(m.burdenAmount)}
              </p>
            )}
            {summary.hasAnyActuals && m.hasClientPrice && (
              <p className="text-[10px] text-muted/70 mt-0.5">
                Actual margin:{" "}
                <span className={toneClass}>
                  {m.marginActual != null ? formatCurrency(m.marginActual) : ""}
                </span>
                {m.marginPercentActual != null && (
                  <span className="ml-1">({formatMarginPercent(m.marginPercentActual)})</span>
                )}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function DollarsInput({
  fieldKey,
  valueCents,
  onSaveCents,
}: {
  fieldKey: BudgetFieldKey;
  valueCents: number | null;
  onSaveCents: (cents: number | null) => void;
}) {
  // Display as dollars; persist as cents.
  const dollars = valueCents != null ? valueCents / 100 : "";
  return (
    <div className="flex items-center gap-1 mt-1">
      <span className="text-muted text-sm">$</span>
      <input
        aria-label={BUDGET_FIELD_LABELS[fieldKey]}
        aria-describedby={`budget-${fieldKey}-help`}
        {...MONEY_INPUT_PROPS}
        defaultValue={dollars === "" ? "" : dollars}
        onBlur={(e) => {
          const raw = e.target.value.trim();
          if (raw === "") {
            if (valueCents != null) onSaveCents(null);
            return;
          }
          const parsed = parseFloat(raw);
          if (Number.isNaN(parsed)) return;
          const cents = Math.round(parsed * 100);
          if (cents !== valueCents) onSaveCents(cents);
        }}
        placeholder="0"
        className="flex-1 bg-transparent text-white text-lg font-semibold tabular-nums border-b border-card-border/40 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 px-1"
      />
    </div>
  );
}

function PercentInput({
  fieldKey,
  value,
  onSave,
  tone = "muted",
  suffix,
}: {
  fieldKey: BudgetFieldKey;
  value: number | null;
  onSave: (v: number | null) => void;
  tone?: "muted" | "muted-faint";
  suffix?: string;
}) {
  const toneClass = tone === "muted-faint" ? "text-muted/60" : "text-muted";
  return (
    <div className="flex items-center gap-1 mt-1">
      <input
        /* not-money-input: PercentInput: a percentage, step 0.1 */
        aria-label={BUDGET_FIELD_LABELS[fieldKey]}
        aria-describedby={`budget-${fieldKey}-help`}
        type="number"
        step="0.1"
        defaultValue={value ?? ""}
        onBlur={(e) => {
          const raw = e.target.value.trim();
          if (raw === "") {
            if (value != null) onSave(null);
            return;
          }
          const v = parseFloat(raw);
          if (Number.isNaN(v)) return;
          if (v !== value) onSave(v);
        }}
        placeholder="0"
        className={`w-20 bg-transparent text-right text-lg font-semibold tabular-nums border-b border-card-border/40 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 px-1 ${toneClass}`}
      />
      <span className="text-sm text-muted/60">%</span>
      {suffix && <span className="text-[10px] text-muted/60 ml-1">{suffix}</span>}
    </div>
  );
}
