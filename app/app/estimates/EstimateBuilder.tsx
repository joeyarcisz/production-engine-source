"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   GLM Admin clone (module 2): the donor's init-from-props / fetch-into-state
   effects are kept VERBATIM; PE's stricter compiler rule flags the pattern.
   Revisit per-component when the clone stabilizes. */

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { copyText } from "@/lib/clipboard";
import { captureBrowserException } from "@/lib/analytics-client";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import EstimateSearch from "@/components/admin/EstimateSearch";
import LineItemRow from "@/components/admin/LineItemRow";
import EstimateTotals from "@/components/admin/EstimateTotals";
import EstimateClientView, {
  type EstimateClientViewItem,
} from "@/components/admin/EstimateClientView";
import { ShareDocPanel } from "@/components/shared/ShareDocPanel";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { AdminDateInput } from "@/components/admin/AdminDateInput";
import { useJevSearch } from "@/lib/search/use-jev-search";
import {
  CATEGORY_ORDER,
  CATEGORY_LABELS,
  RATE_TYPE_LABELS,
  PERCENT_RATE_TYPES,
} from "@/lib/catalog-constants";
import {
  defaultDaysForNewLine,
  canMoveLineWithinSection,
  moveLineWithinSection,
} from "@/lib/estimate-line-order";
import { formatAdminDate } from "@/lib/dates";
import {
  SELECTABLE_ESTIMATE_STATUSES,
  clientReplyLabel,
  clientReplyTone,
  estimateStatusLabel,
  estimateStatusSelectClasses,
  type ClientReplyTone,
} from "@/lib/estimate-status";
import type { EstimateStatus as EstimateStatusValue } from "@prisma/client";
import {
  NEW_ESTIMATE_DRAFT_STORAGE_KEY,
  dispatchEstimateDraftChange,
  hasMeaningfulEstimateDraft,
  parseEstimateDraft,
  type EstimateBuilderDraft,
} from "@/lib/estimate-draft";
import { dollarsToCents, formatCents } from "@/lib/money";
import { roundToCents } from "@/lib/money-input";
import { computeLineTotalDollars } from "@/lib/estimate-line-math";
import { REVOKE_FAILED } from "@/app/app/production/projects/[id]/book/ClosedJobLinkRevokes";

type Contact = { id: string; name: string; company: string | null; email?: string | null };
type Opportunity = { id: string; title: string };

type LineItem = {
  id?: string;
  catalogItemId?: string | null;
  name: string;
  category: string;
  department: string | null;
  rateType: string;
  unitRate: number;
  quantity: number;
  days: number;
  lineTotal: number;
  sortOrder: number;
  notes: string | null;
  isOwnerLabor?: boolean;
  taxable?: boolean;
  catalogBaseRate?: number;
  catalogMarkupPercent?: number;
};

type CatalogItem = {
  id: string;
  name: string;
  department: string;
  category: string;
  rateType: string;
  baseRate: number;
  markupPercent: number;
  billRate: number;
  isOwnerLabor: boolean;
  _source?: "gear";
};

// Reply accents on the paper builder, in its 700-weight palette. The dark
// estimate list maps the same three tones to its own; see REPLY_TONE_CLASSES
// in EstimateList.tsx.
const REPLY_TONE_PAPER: Record<ClientReplyTone, { border: string; text: string }> = {
  positive: { border: "border-green-700/40", text: "text-green-700" },
  attention: { border: "border-amber-700/40", text: "text-amber-700" },
  neutral: { border: "border-blue-700/40", text: "text-blue-700" },
};

const PAYROLL_BASE_CATEGORIES = new Set([
  "ABOVE_THE_LINE",
  "PRE_PRO",
  "CREW",
  "TALENT",
  "ART_DEPARTMENT",
  "SAFETY",
]);

const BTL_EXCLUDED_CATEGORIES = new Set([
  "ABOVE_THE_LINE",
  "PRODUCTION_FEE",
  "INSURANCE",
  "PAYROLL",
]);

function isPercentRate(rateType: string): boolean {
  return (PERCENT_RATE_TYPES as readonly string[]).includes(rateType);
}

/**
 * The sections a row may be filed under, in the order they print. Built from
 * the same CATEGORY_ORDER the grouped view renders, so a row moved to a
 * section always lands somewhere the estimate actually shows.
 */
const CATEGORY_OPTIONS = CATEGORY_ORDER.map((cat) => ({
  value: cat as string,
  label: CATEGORY_LABELS[cat] || (cat as string),
}));

/**
 * Every rate type the schema allows, so a row's own type is always one of the
 * choices even when it arrived from the catalog. Labels reuse RATE_TYPE_LABELS
 * rather than a second list that could drift from the suffix on the rate input.
 */
const RATE_TYPE_OPTIONS = (
  Object.keys(RATE_TYPE_LABELS) as (keyof typeof RATE_TYPE_LABELS)[]
).map((rt) => ({ value: rt as string, label: RATE_TYPE_LABELS[rt] }));

// Every preview total runs through the SAME shared function the server write
// paths use, so the number on screen is the number that gets stored. A
// parallel float implementation here is what made the two disagree.
function computeBaseLineTotal(line: LineItem): number {
  if (isPercentRate(line.rateType)) return 0;
  return computeLineTotalDollars(
    line.unitRate,
    line.quantity,
    line.days,
    line.rateType,
  );
}

function previewCostTotal(line: LineItem): number {
  if (line.catalogBaseRate == null) return line.lineTotal;
  return computeLineTotalDollars(
    line.catalogBaseRate,
    line.quantity,
    line.days,
    line.rateType,
  );
}

function previewPercentReferenceTotal(
  rateType: string,
  items: LineItem[],
): number {
  const nonPercentItems = items.filter((li) => !isPercentRate(li.rateType));
  if (rateType === "PERCENT_OF_PAYROLL") {
    return nonPercentItems
      .filter((li) => !li.isOwnerLabor)
      .filter((li) => PAYROLL_BASE_CATEGORIES.has(li.category))
      .reduce((sum, li) => sum + previewCostTotal(li), 0);
  }
  if (rateType === "PERCENT_OF_BTL") {
    return nonPercentItems
      .filter((li) => !BTL_EXCLUDED_CATEGORIES.has(li.category))
      .reduce((sum, li) => sum + previewCostTotal(li), 0);
  }
  if (rateType === "PERCENT_OF_LINE") return 0;
  return nonPercentItems.reduce((sum, li) => sum + li.lineTotal, 0);
}

function recomputePreviewLineTotals(items: LineItem[]): LineItem[] {
  const withBaseTotals = items.map((li) => ({
    ...li,
    lineTotal: computeBaseLineTotal(li),
  }));

  return withBaseTotals.map((li) => {
    if (!isPercentRate(li.rateType)) return li;
    const referenceTotal = previewPercentReferenceTotal(
      li.rateType,
      withBaseTotals,
    );
    return {
      ...li,
      lineTotal: computeLineTotalDollars(
        li.unitRate,
        li.quantity,
        li.days,
        li.rateType,
        referenceTotal,
      ),
    };
  });
}

/**
 * Client links leave the workspace, so creating or revoking one is an owner or
 * admin action (section-permissions "leaves the workspace"). A producer who
 * clicks one gets this instead of a generic failure.
 */
const CLIENT_SEND_ADMIN_ONLY =
  "Only an owner or admin can email this estimate to the client.";
const CLIENT_LINK_ADMIN_ONLY =
  "Only an owner or admin can share or turn off this estimate's client link.";

interface EstimateBuilderProps {
  id?: string;
  initialData?: {
    title: string;
    shootDays: number;
    lineItems: Array<{
      name: string;
      category: string;
      department: string;
      rateType: string;
      unitRate: number;
      quantity: number;
      days: number;
      lineTotal: number;
      notes: string | null;
      isOwnerLabor?: boolean;
      taxable?: boolean;
      baseRate?: number;
      markupPercent?: number;
    }>;
    /** Client notes seeded from the AI option (exclusions, terms, assumptions). */
    clientNotes?: string;
  };
  aiStreaming?: boolean;
  restoreDraftOnMount?: boolean;
  onBack?: () => void;
  /** Called once when a new estimate is first created, with its id and number. */
  onCreated?: (id: string, estimateNumber: string | null) => void;
  /** Whether the seeded AI lines have been edited since they were seeded. */
  onSeededLinesEditedChange?: (edited: boolean) => void;
}

export default function EstimateBuilder({ id, initialData, aiStreaming, restoreDraftOnMount, onBack, onCreated, onSeededLinesEditedChange }: EstimateBuilderProps) {
  const router = useRouter();
  const [estimateId, setEstimateId] = useState(id || "");
  const [estimateNumber, setEstimateNumber] = useState("");
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState("DRAFT");
  const [contactId, setContactId] = useState<string | null>(null);
  const [contactSearch, setContactSearch] = useState("");
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [showContactDropdown, setShowContactDropdown] = useState(false);
  const [activeContactIndex, setActiveContactIndex] = useState<number>(-1);
  const contactDropdownRef = useRef<HTMLDivElement>(null);
  const contactInputRef = useRef<HTMLInputElement>(null);
  const [selectedContact, setSelectedContact] = useState<Contact | null>(null);
  const [opportunityId, setOpportunityId] = useState<string | null>(null);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [shootDays, setShootDays] = useState<number | "">("");
  const [validUntil, setValidUntil] = useState("");
  const [notes, setNotes] = useState("");
  const [clientNotes, setClientNotes] = useState("");
  const [viewMode, setViewMode] = useState<"DETAILED" | "SUMMARY">("DETAILED");
  const [viewToken, setViewToken] = useState<string | null>(null);
  const [tenantSignature, setTenantSignature] = useState("Production Engine");
  const [tenantMarket, setTenantMarket] = useState("Dallas, TX");
  const [lineItemEditorOpen, setLineItemEditorOpen] = useState(false);
  // The catalog search sits behind a button once the estimate has rows, so the
  // table itself fits one screen. An empty estimate opens with it showing.
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [clientMessage, setClientMessage] = useState<string | null>(null);
  const [clientRespondedAt, setClientRespondedAt] = useState<string | null>(null);
  const [responseAcknowledged, setResponseAcknowledged] = useState(true);
  const [copyLinkSuccess, setCopyLinkSuccess] = useState(false);
  const [lineItems, setLineItems] = useState<LineItem[]>([]);
  const contactResults = useJevSearch(
    contactSearch,
    contacts.map((contact) => ({
      id: contact.id,
      title: contact.name,
      description: contact.company ?? undefined,
    })),
  );
  const contactQuery = contactSearch.toLowerCase();
  const displayedContacts = contactSearch.trim().length < 2 ? [] : contactResults.filter(
    contacts,
    (contact) => contact.id,
    (contact) =>
      contact.name.toLowerCase().includes(contactQuery) ||
      Boolean(contact.company?.toLowerCase().includes(contactQuery)),
  ).slice(0, 10);
  const [saving, setSaving] = useState(false);
  // The line list as last loaded or saved, to tell the producer when the
  // table on screen has changes the server has not seen yet.
  const [savedLinesKey, setSavedLinesKey] = useState<string | null>(null);
  // Briefly confirm a save landed; the Save button itself never changes.
  const [justSaved, setJustSaved] = useState(false);
  // Index of the line just added from the catalog, flashed and scrolled to.
  const [justAddedIndex, setJustAddedIndex] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(!id);
  const [projectId, setProjectId] = useState<string | null>(null);
  // Whether the linked project is active and routable. A deleted project still
  // resolves as a relation but 404s on the production route, so "Open project
  // budget" must check this before sending the producer anywhere.
  const [projectRoutable, setProjectRoutable] = useState(false);
  const [convertSuccess, setConvertSuccess] = useState<{ projectId: string; projectTitle: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [sendSuccess, setSendSuccess] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  /**
   * Optimistic-concurrency token: the `updatedAt` this copy of the estimate
   * was loaded (or last saved) with. Every write sends it back, and the server
   * refuses the write if the row has moved since. Without it, two producers
   * with the same estimate open silently overwrite each other, and the loser's
   * line items are deleted outright by the bulk sync.
   */
  const [baseVersion, setBaseVersion] = useState<string | null>(null);
  // The same token, readable right after an await: a save followed by a
  // status write in one handler would otherwise send the stale version and
  // be refused as a lost race.
  const baseVersionRef = useRef<string | null>(null);
  const rememberVersion = useCallback((version: string | null) => {
    baseVersionRef.current = version;
    setBaseVersion(version);
  }, []);
  const [staleError, setStaleError] = useState<string | null>(null);
  const [showShare, setShowShare] = useState(false);
  const [recoverableDraft, setRecoverableDraft] = useState<EstimateBuilderDraft | null>(null);
  const restoredDraftRef = useRef(false);
  const draftHydratedRef = useRef(false);
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const seededLinesKeyRef = useRef<string | null>(null);

  // When the estimate is accepted it becomes the locked source-of-truth for the
  // project. All further $$$ changes happen in the project's Budget tab (which
  // was seeded from this estimate on promote). Un-accepting restores editing.
  const locked = status === "ACCEPTED";

  const applyRecoveredDraft = useCallback((draft: EstimateBuilderDraft) => {
    setTitle(draft.title);
    setStatus(draft.status || "DRAFT");
    setContactId(draft.contactId);
    setSelectedContact(null);
    setContactSearch("");
    setOpportunityId(draft.opportunityId);
    setShootDays(draft.shootDays);
    setValidUntil(draft.validUntil);
    setNotes(draft.notes);
    setClientNotes(draft.clientNotes);
    setViewMode(draft.viewMode);
    setLineItems(recomputePreviewLineTotals(draft.lineItems));
    setRecoverableDraft(null);
    restoredDraftRef.current = true;
  }, []);

  function discardRecoveredDraft() {
    try {
      window.localStorage.removeItem(NEW_ESTIMATE_DRAFT_STORAGE_KEY);
      dispatchEstimateDraftChange();
    } catch {
      // Ignore storage failures; the in-memory banner is still dismissed.
    }
    setRecoverableDraft(null);
  }

  // Load existing estimate
  useEffect(() => {
    fetch("/api/admin/tenant/branding")
      .then((response) => (response.ok ? response.json() : null))
      .then((branding) => {
        if (!branding) return;
        setTenantSignature(
          branding.legalName?.trim() ||
            branding.companyName?.trim() ||
            "Production Engine",
        );
        setTenantMarket(branding.homeMarket?.trim() || "Dallas, TX");
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!id) return;
    setLoadError(null);
    fetch(`/api/estimates/${id}`)
      .then(async (r) => {
        if (!r.ok) {
          throw new Error(
            r.status === 404
              ? "Estimate not found."
              : `Could not load estimate (${r.status}).`,
          );
        }
        return r.json();
      })
      .then((data) => {
        rememberVersion(data.updatedAt ?? null);
        setEstimateNumber(data.estimateNumber);
        setTitle(data.title);
        setStatus(data.status);
        setContactId(data.contactId);
        setSelectedContact(data.contact);
        setOpportunityId(data.opportunityId);
        setShootDays(data.shootDays ?? "");
        setValidUntil(data.validUntil ? data.validUntil.split("T")[0] : "");
        setProjectId(data.projectId || null);
        setProjectRoutable(data.project ? data.project.deletedAt === null : false);
        setNotes(data.notes || "");
        setClientNotes(data.clientNotes || "");
        setViewMode(data.viewMode ?? "DETAILED");
        setViewToken(data.viewToken ?? null);
        setClientMessage(data.clientMessage ?? null);
        setClientRespondedAt(data.clientRespondedAt ?? null);
        setResponseAcknowledged(data.responseAcknowledged ?? true);
        setLineItems(
          recomputePreviewLineTotals((data.lineItems || []).map((li: LineItem & { catalogItem?: CatalogItem | null; baseRate?: number | null; markupPercent?: number | null; isOwnerLabor?: boolean; taxable?: boolean }) => ({
            ...li,
            // Prefer direct DB fields (persisted from AI items), fall back to catalogItem
            isOwnerLabor: li.isOwnerLabor ?? li.catalogItem?.isOwnerLabor ?? false,
            taxable: li.taxable ?? false,
            catalogBaseRate: li.baseRate ?? li.catalogItem?.baseRate ?? undefined,
            catalogMarkupPercent: li.markupPercent ?? li.catalogItem?.markupPercent ?? undefined,
          })))
        );
        setLoaded(true);
      })
      .catch(() => {
        setLoadError("The estimate could not be loaded. Reload the page.");
        setLoaded(true);
      });
  }, [id, rememberVersion]);

  useEffect(() => {
    if (id) return;

    if (initialData) {
      draftHydratedRef.current = true;
      return;
    }

    let draft: EstimateBuilderDraft | null = null;
    try {
      draft = parseEstimateDraft(window.localStorage.getItem(NEW_ESTIMATE_DRAFT_STORAGE_KEY));
    } catch {
      draft = null;
    }

    if (draft) {
      if (restoreDraftOnMount && !restoredDraftRef.current) {
        applyRecoveredDraft(draft);
      } else {
        setRecoverableDraft(draft);
      }
    }
    draftHydratedRef.current = true;
  }, [applyRecoveredDraft, id, initialData, restoreDraftOnMount]);

  // Populate from AI-generated initialData (new estimate only)
  useEffect(() => {
    if (!id && initialData) {
      setTitle(initialData.title);
      setShootDays(initialData.shootDays);
      if (initialData.clientNotes) setClientNotes(initialData.clientNotes);
      const seeded =
        recomputePreviewLineTotals(initialData.lineItems.map((li, i) => ({
          ...li,
          sortOrder: i,
          catalogItemId: undefined,
          department: li.department || null,
          catalogBaseRate: li.baseRate,
          catalogMarkupPercent: li.markupPercent,
          isOwnerLabor: li.isOwnerLabor ?? false,
          taxable: li.taxable ?? false,
        })));
      seededLinesKeyRef.current = JSON.stringify(seeded);
      setLineItems(seeded);
    }
  }, [id, initialData]);

  // The AI page asks before a different option replaces lines the producer
  // has already changed; it learns that from here.
  useEffect(() => {
    if (!onSeededLinesEditedChange || seededLinesKeyRef.current === null) return;
    onSeededLinesEditedChange(JSON.stringify(lineItems) !== seededLinesKeyRef.current);
  }, [lineItems, onSeededLinesEditedChange]);

  useEffect(() => {
    if (id || !loaded || locked || !draftHydratedRef.current) return;
    if (recoverableDraft && !restoredDraftRef.current && !initialData) return;

    const draft: EstimateBuilderDraft = {
      version: 1,
      updatedAt: new Date().toISOString(),
      title,
      status,
      contactId,
      opportunityId,
      shootDays,
      validUntil,
      notes,
      clientNotes,
      viewMode,
      lineItems,
    };

    try {
      if (hasMeaningfulEstimateDraft(draft)) {
        window.localStorage.setItem(NEW_ESTIMATE_DRAFT_STORAGE_KEY, JSON.stringify(draft));
      } else {
        window.localStorage.removeItem(NEW_ESTIMATE_DRAFT_STORAGE_KEY);
      }
      dispatchEstimateDraftChange();
    } catch {
      // Local draft recovery is best-effort. Never block editing if storage is full/disabled.
    }
  }, [
    clientNotes,
    contactId,
    id,
    initialData,
    lineItems,
    loaded,
    locked,
    notes,
    opportunityId,
    recoverableDraft,
    shootDays,
    status,
    title,
    validUntil,
    viewMode,
  ]);

  // Snapshot the lines the first time an existing estimate finishes loading.
  useEffect(() => {
    if (id && loaded && savedLinesKey === null) {
      setSavedLinesKey(JSON.stringify(lineItems));
    }
  }, [id, loaded, lineItems, savedLinesKey]);

  const hasUnsavedLines =
    savedLinesKey !== null && JSON.stringify(lineItems) !== savedLinesKey;

  // Leaving with unsaved line edits asks first; the server copy is untouched.
  useEffect(() => {
    if (!hasUnsavedLines) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasUnsavedLines]);

  useEffect(() => {
    if (!justSaved) return;
    const timer = window.setTimeout(() => setJustSaved(false), 3000);
    return () => window.clearTimeout(timer);
  }, [justSaved]);

  // Bring a just-added line into view, then let its highlight fade.
  useEffect(() => {
    if (justAddedIndex === null) return;
    document
      .querySelector(`[data-line-index="${justAddedIndex}"]`)
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    const timer = window.setTimeout(() => setJustAddedIndex(null), 2500);
    return () => window.clearTimeout(timer);
  }, [justAddedIndex]);

  // Close contact dropdown on click outside
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (contactDropdownRef.current && !contactDropdownRef.current.contains(e.target as Node)) {
        setShowContactDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Search contacts
  useEffect(() => {
    if (contactSearch.trim().length < 2) {
      setContacts([]);
      return;
    }
    const controller = new AbortController();
    fetch("/api/people/contacts", { signal: controller.signal })
      .then((r) => r.json())
      .then((data: Contact[]) => { if (!controller.signal.aborted) setContacts(data); })
      .catch(() => {});
    return () => controller.abort();
  }, [contactSearch]);

  // Load opportunities for selected contact
  useEffect(() => {
    if (!contactId) {
      setOpportunities([]);
      return;
    }
    fetch("/api/people/opportunities")
      .then((r) => r.json())
      .then((data: (Opportunity & { contactId?: string | null })[]) => {
        setOpportunities(data.filter((o) => o.contactId === contactId));
      })
      .catch(() => {});
  }, [contactId]);

  const total = lineItems.reduce((sum, li) => sum + li.lineTotal, 0);

  const addCatalogItem = useCallback(
    (item: CatalogItem) => {
      const quantity = 1;
      // Owned-gear items use prefixed IDs: don't link as catalogItemId
      const isOwnedGear = item._source === "gear";

      setLineItems((prev) => {
        setJustAddedIndex(prev.length);
        const days = defaultDaysForNewLine(shootDays, prev);
        return recomputePreviewLineTotals([
        ...prev,
        {
          catalogItemId: isOwnedGear ? null : item.id,
          name: item.name,
          category: item.category,
          department: item.department,
          rateType: item.rateType,
          unitRate: item.billRate,
          quantity,
          days,
          lineTotal: 0,
          sortOrder: prev.length,
          notes: null,
          isOwnerLabor: item.isOwnerLabor,
          taxable: false,
          catalogBaseRate: isOwnedGear ? undefined : item.baseRate,
          catalogMarkupPercent: isOwnedGear ? undefined : item.markupPercent,
        },
      ]);
      });
    },
    [shootDays]
  );

  function addCustomItem() {
    setLineItems((prev) => {
      setJustAddedIndex(prev.length);
      const days = defaultDaysForNewLine(shootDays, prev);
      return recomputePreviewLineTotals([
      ...prev,
      {
        // Empty on purpose: the row opens its edit panel on an empty name.
        name: "",
        category: "CREW",
        department: null,
        rateType: "DAY",
        unitRate: 0,
        quantity: 1,
        days,
        lineTotal: 0,
        sortOrder: prev.length,
        notes: null,
        taxable: false,
      },
    ]);
    });
  }

  function updateLineItem(index: number, updated: LineItem) {
    setLineItems((prev) =>
      recomputePreviewLineTotals(
        prev.map((li, i) => (i === index ? updated : li)),
      ),
    );
  }

  /**
   * One click removes the line, with Undo on the toast rather than a confirm
   * on every delete. Undo puts the same line back at the same index.
   */
  function removeLineItem(index: number) {
    const removed = lineItems[index];
    setLineItems((prev) =>
      recomputePreviewLineTotals(prev.filter((_, i) => i !== index)),
    );
    if (!removed) return;
    toast(`Removed ${removed.name || "line"}.`, {
      action: {
        label: "Undo",
        onClick: () =>
          setLineItems((prev) =>
            recomputePreviewLineTotals([
              ...prev.slice(0, index),
              removed,
              ...prev.slice(index),
            ]),
          ),
      },
    });
  }

  /**
   * Trade a row with its neighbour in the same section.
   *
   * Rows print grouped by category, so the neighbour on screen is the previous
   * or next row of the SAME category, which is rarely the adjacent index in
   * the flat array. The swap runs through the shared helper so the on-screen
   * move and the sortOrder the save writes cannot disagree.
   *
   * Totals are recomputed on the way out because percent lines read the other
   * rows: reordering does not change any percent base today, but running the
   * same recompute every mutation does keeps that true if one ever does.
   */
  function moveLineItem(index: number, direction: -1 | 1) {
    setLineItems((prev) =>
      recomputePreviewLineTotals(moveLineWithinSection(prev, index, direction)),
    );
  }

  /**
   * Read a PUT/POST response, keep the fresh concurrency token, and turn a
   * lost race into a visible, actionable message instead of a silent
   * overwrite. Returns true when the write landed.
   */
  async function applyWriteResponse(
    res: Response,
    fallbackMessage: string,
  ): Promise<boolean> {
    if (res.ok) {
      const saved = await res.json().catch(() => null);
      if (saved?.updatedAt) rememberVersion(saved.updatedAt);
      return true;
    }
    const err = await res.json().catch(() => null);
    if (res.status === 409 && err?.code === "STALE_ESTIMATE") {
      setStaleError(
        err.error ??
          "This estimate was saved by someone else after you opened it. Your changes were not saved.",
      );
      return false;
    }
    setSaveError(err?.error || fallbackMessage);
    return false;
  }

  async function handleSave(): Promise<string | null> {
    if (!title.trim()) return null;
    setSaving(true);
    setSaveError(null);
    setStaleError(null);

    try {
      const body = {
        title: title.trim(),
        status,
        contactId: contactId || null,
        opportunityId: opportunityId || null,
        shootDays: shootDays !== "" ? shootDays : null,
        validUntil: validUntil || null,
        notes: notes || null,
        clientNotes: clientNotes || null,
        viewMode,
      };

      let savedEstimateId = estimateId;

      // Prepare line items payload for bulk sync
      const lineItemsPayload = lineItems.map((li, i) => ({
        id: li.id || undefined,
        catalogItemId: li.catalogItemId || null,
        // A custom line left unnamed still reaches the client with a name.
        name: li.name.trim() || "Custom item",
        category: li.category,
        department: li.department,
        rateType: li.rateType,
        // Send the rate the producer typed, to the cent. Rounding it to a
        // whole dollar here was the client half of the money defect: a typed
        // 1234.56 left as 1235, the server stored unitRateCents 123500 and a
        // line total of 1235 x days, and the on-screen total (computed from
        // 1234.56) disagreed with the saved one by a dollar. Days stays whole
        // because positiveDaysField requires an integer.
        unitRate: roundToCents(li.unitRate),
        quantity: li.quantity,
        days: Math.round(li.days),
        sortOrder: i,
        notes: li.notes,
        baseRate: li.catalogBaseRate != null ? roundToCents(li.catalogBaseRate) : null,
        markupPercent: li.catalogMarkupPercent ?? null,
        isOwnerLabor: li.isOwnerLabor ?? false,
        taxable: li.taxable,
      }));

      if (estimateId) {
        // Single PUT with metadata + line items. `version` is the updatedAt
        // this copy was loaded with; the server refuses the write if another
        // producer has saved since, rather than deleting their line items.
        const res = await fetch(`/api/estimates/${estimateId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...body,
            version: baseVersion,
            lineItems: lineItemsPayload,
          }),
        });
        if (!(await applyWriteResponse(res, "Failed to save estimate"))) {
          return null;
        }
      } else {
        // Create the estimate first
        const res = await fetch("/api/estimates", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({ error: "Create failed" }));
          setSaveError(err.error || "Failed to create estimate");
          return null;
        }
        const data = await res.json();
        savedEstimateId = data.id;
        setEstimateId(data.id);
        setEstimateNumber(data.estimateNumber);
        onCreated?.(data.id, data.estimateNumber ?? null);
        // The create response is this copy's first version token.
        rememberVersion(data.updatedAt ?? null);

        // Then sync line items via PUT
        if (savedEstimateId && lineItemsPayload.length > 0) {
          const putRes = await fetch(`/api/estimates/${savedEstimateId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              version: data.updatedAt ?? null,
              lineItems: lineItemsPayload,
            }),
          });
          if (
            !(await applyWriteResponse(
              putRes,
              "Estimate created but line items failed to save. Your unsaved draft is still on this page; try saving again before leaving.",
            ))
          ) {
            return null;
          }
        }
      }

      if (!id) {
        try {
          window.localStorage.removeItem(NEW_ESTIMATE_DRAFT_STORAGE_KEY);
          dispatchEstimateDraftChange();
        } catch {
          // Ignore storage cleanup failures after a successful server save.
        }
      }

      setSavedLinesKey(JSON.stringify(lineItems));
      setJustSaved(true);

      if (!id && savedEstimateId) {
        router.push(`/app/estimates/${savedEstimateId}`);
      }

      return savedEstimateId || null;
    } catch {
      setSaveError("Network error. Check your connection and try again.");
      return null;
    } finally {
      setSaving(false);
    }
  }

  /**
   * Save, then open the client portal on what is on screen. The tab opens
   * inside the click (Safari blocks a window.open after an await) and is
   * pointed at the portal once the save and link land, or closed if either
   * fails, so a failed save never shows an older version as current.
   */
  async function handleOpenPortal() {
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    const savedId = await handleSave();
    const token = savedId ? await ensureViewToken(savedId) : null;
    if (!token) {
      tab?.close();
      return;
    }
    const url = `/estimate/${token}`;
    if (tab) tab.location.href = url;
    else window.location.href = url;
  }

  async function handleDuplicate() {
    if (!estimateId) return;
    // Save first: the copy is made from the saved row, and leaving for the
    // copy by router.push skips the unsaved-changes warning, so unsaved edits
    // were missing from the copy and then gone from the original too.
    const savedId = await handleSave();
    if (!savedId) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/estimates/${savedId}/duplicate`, { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        toast.success(
          `Copy created as ${data.estimateNumber ?? "a new estimate"}. You are now editing the copy.`,
        );
        router.push(`/app/estimates/${data.id}`);
      } else {
        toast.error("Could not duplicate estimate. Try again.");
      }
    } catch (error) {
      toast.error("Could not duplicate estimate. Try again.");
      captureBrowserException(error);
    }
    setSaving(false);
  }

  async function handleConvertToProject() {
    if (!estimateId) return;
    if (!await confirm({ message: "Accept this estimate? It is marked Accepted and becomes a project: a new one, or the project its scope brief already has. The project budget comes from the lines as saved now." })) return;
    // Save first: the project budget is seeded from the saved lines.
    const savedId = await handleSave();
    if (!savedId) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/estimates/${savedId}/convert`, { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        setStatus("ACCEPTED");
        setProjectId(data.project.id);
        setProjectRoutable(true);
        // The route returns a Project row, and the column is `name`. Reading
        // `title` here printed "Project created:" with nothing after it, on
        // the one confirmation that tells a producer the award landed.
        setConvertSuccess({ projectId: data.project.id, projectTitle: data.project.name });
      } else {
        // The route names the real reason (a full plan, an already-linked
        // estimate); "Try again" on a plan limit sends people in circles.
        const body = await res.json().catch(() => null);
        toast.error(body?.error || "Could not accept the estimate. Try again.");
      }
    } catch (error) {
      toast.error("Could not convert estimate to a project. Try again.");
      captureBrowserException(error);
    }
    setSaving(false);
  }

  async function handleSendToClient() {
    if (!estimateId) return;
    const contactEmail = selectedContact?.email;
    if (!contactEmail) return;

    const alreadySent = status === "SENT" || status === "ACCEPTED";
    const message = alreadySent
      ? `This estimate was already sent. Send AGAIN to ${contactEmail}? This will deliver a duplicate email.`
      : `Send estimate to ${contactEmail}? They'll get a link to view and respond online.`;
    if (!await confirm({ message })) return;

    setSending(true);
    setSendSuccess(null);
    setSendError(null);

    try {
      // A failed save stops here: sending would email the older saved version.
      const savedId = await handleSave();
      if (!savedId) return;

      const res = await fetch(`/api/estimates/${savedId}/send`, { method: "POST" });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setSendError(
          res.status === 403
            ? CLIENT_SEND_ADMIN_ONLY
            : data.error || "Failed to send",
        );
        return;
      }

      if (data.updatedAt) rememberVersion(data.updatedAt);
      setSendSuccess(data.sentTo);
      if (status === "DRAFT") {
        setStatus("SENT");
      }
    } catch (error) {
      setSendError("Failed to send email");
      captureBrowserException(error);
    } finally {
      setSending(false);
    }
  }

  /**
   * Handing a client the link (Draft in Email, Copy Portal Link) is sending
   * it, so a DRAFT moves to SENT here and the row says what the client has.
   * Open Portal does not call this: that is the producer's own preview.
   */
  async function markSentIfDraft(targetId: string): Promise<boolean> {
    if (status !== "DRAFT") return false;
    const res = await fetch(`/api/estimates/${targetId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "SENT", version: baseVersionRef.current }),
    });
    if (await applyWriteResponse(res, "Link ready, but the status could not be set to Sent.")) {
      setStatus("SENT");
      return true;
    }
    return false;
  }

  /**
   * Save, then show the printable copy, so the paper matches the screen. The
   * tab opens inside the click (Safari blocks a window.open after an await)
   * and is pointed at the preview once the save lands, or closed if it fails.
   */
  async function handleOpenPrint() {
    const tab = window.open("", "_blank");
    const savedId = await handleSave();
    if (!savedId) {
      tab?.close();
      return;
    }
    const url = `/app/estimates/${savedId}/preview`;
    if (tab) tab.location.href = url;
    else window.location.href = url;
  }

  /** The estimate's live client link, minted on first use. */
  async function ensureViewToken(targetId: string): Promise<string | null> {
    if (viewToken) return viewToken;
    try {
      const res = await fetch(`/api/estimates/${targetId}/view-token`, {
        method: "POST",
      });
      if (!res.ok) {
        setSaveError(
          res.status === 403
            ? CLIENT_LINK_ADMIN_ONLY
            : "Could not create the client link. Try again.",
        );
        return null;
      }
      const data = await res.json();
      setViewToken(data.viewToken);
      return data.viewToken;
    } catch {
      setSaveError("Network error while creating the client link.");
      return null;
    }
  }

  /**
   * Save first so the link shows what is on screen (edits and the
   * Detailed/Summary choice), mint the link if there is none, copy it, then
   * treat the hand-off as sending. Safari only allows a clipboard write inside
   * the click, so the write starts now and resolves once the link exists.
   */
  function handleCopyPortalLink() {
    const linkReady = (async () => {
      // A failed save stops here: copying would hand out the old version.
      const targetId = await handleSave();
      if (!targetId) return null;
      const token = await ensureViewToken(targetId);
      return token ? { targetId, url: `${window.location.origin}/estimate/${token}` } : null;
    })();
    const text = linkReady.then((r) => {
      if (!r) throw new Error("No portal link");
      return r.url;
    });
    const write =
      typeof ClipboardItem !== "undefined" && navigator.clipboard?.write
        ? navigator.clipboard.write([
            new ClipboardItem({
              "text/plain": text.then((t) => new Blob([t], { type: "text/plain" })),
            }),
          ])
        : text.then(async (t) => {
            if (!(await copyText(t))) throw new Error("copy failed");
          });
    void (async () => {
      try {
        await write;
      } catch (error) {
        if (await linkReady) {
          toast.error("Could not copy portal link. Try again.");
          captureBrowserException(error);
        }
        return;
      }
      const r = await linkReady;
      if (!r) return;
      const marked = await markSentIfDraft(r.targetId);
      toast.success(marked ? "Link copied. Estimate marked Sent." : "Link copied.");
      setCopyLinkSuccess(true);
      setTimeout(() => setCopyLinkSuccess(false), 2000);
    })();
  }

  async function handleDraftInEmail() {
    const contactEmail = selectedContact?.email;
    if (!contactEmail) return;

    // Save first so the portal reflects latest data
    const savedId = await handleSave();
    const targetId = savedId || estimateId;
    if (!targetId) return;

    const token = await ensureViewToken(targetId);
    if (!token) return;

    const portalUrl = `${window.location.origin}/estimate/${token}`;
    await markSentIfDraft(targetId);

    // Build mailto with pre-filled subject and body pointing to the portal URL
    const contactFirstName = selectedContact.name.split(" ")[0];
    const subject = `Estimate ${estimateNumber} - ${title}`;
    const body = [
      `Hi ${contactFirstName},`,
      "",
      `Your estimate for ${title} is ready to review:`,
      "",
      portalUrl,
      "",
      validUntil
        ? `This estimate is valid until ${formatAdminDate(validUntil, {
            year: "numeric",
            month: "long",
            day: "numeric",
          })}.`
        : "",
      "Let me know if you have any questions.",
      "",
      tenantSignature,
      tenantMarket,
    ]
      .filter(Boolean)
      .join("\n");

    window.open(
      `mailto:${encodeURIComponent(contactEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`,
      "_self"
    );
  }

  // Group line items by category for display
  const grouped = CATEGORY_ORDER.map((cat) => ({
    category: cat,
    label: CATEGORY_LABELS[cat] || cat,
    items: lineItems
      .map((li, originalIndex) => ({ ...li, originalIndex }))
      .filter((li) => li.category === cat),
  })).filter((g) => g.items.length > 0);

  const categoryTotals = grouped
    .map((group) => ({
      label: group.label,
      total: group.items.reduce((sum, item) => sum + item.lineTotal, 0),
    }))
    .filter((group) => group.total > 0)
    .sort((a, b) => b.total - a.total);
  const topCostDrivers = categoryTotals.slice(0, 2);
  const productionScale =
    typeof shootDays === "number" && shootDays >= 4
      ? "Medium-high production scale"
      : typeof shootDays === "number" && shootDays >= 2
        ? "Medium production scale"
        : typeof shootDays === "number" && shootDays > 0
          ? "Lean production scale"
          : "Production scale unconfirmed";
  const confidence =
    lineItems.length >= 12 && typeof shootDays === "number"
      ? "Moderate high"
      : lineItems.length >= 6
        ? "Moderate"
        : "Early";
  const volatility =
    topCostDrivers[0]?.label ??
    (lineItems.length === 0 ? "No cost drivers loaded" : "Line-item mix");

  if (!loaded) {
    return (
      <AdminPaperPage width="narrow">
        <div className="text-muted text-sm">Loading estimate...</div>
      </AdminPaperPage>
    );
  }

  if (loadError) {
    return (
      <AdminPaperPage width="narrow">
        <div className="border border-red-500/40 bg-black/5 rounded p-4 space-y-3">
          <p className="text-[10px] uppercase tracking-widest text-red-700 font-[family-name:var(--font-heading)]">
            Could not load estimate
          </p>
          <p className="text-sm text-white">{loadError}</p>
          <button
            type="button"
            onClick={() => {
              setLoadError(null);
              setLoaded(false);
              // force the effect to re-run by toggling a throwaway state
              // or by reload: reload is simpler and more reliable here.
              if (typeof window !== "undefined") window.location.reload();
            }}
            className="text-[10px] uppercase tracking-widest bg-card border border-card-border text-white px-3 py-1.5 rounded hover:bg-white/10"
          >
            Retry
          </button>
        </div>
      </AdminPaperPage>
    );
  }

  return (
    <AdminPaperPage width="wide">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="text-[10px] uppercase tracking-widest text-muted hover:text-white transition-colors"
        >
          ← Back to AI Estimator
        </button>
      )}

      {/* Locked-accepted banner */}
      {locked && (
        <div className="mb-4 bg-black/5 border border-green-700/40 rounded p-4 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] text-green-700 mb-1">
              Accepted · locked
            </p>
            <p className="text-sm text-white">
              This estimate is the approved bid for the project.
              {projectId
                ? projectRoutable
                  ? " Further budget changes happen in the project's Budget tab."
                  : " The linked project was removed. Repair the link to continue."
                : " No project was created from it yet. Use Accept · Create Project above to make one and seed its budget."}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {projectId &&
              (projectRoutable ? (
                <Link
                  href={`/app/production/projects/${projectId}?tab=budget`}
                  className="text-[10px] uppercase tracking-widest bg-black/5 text-green-700 border border-green-700/40 px-3 py-1.5 rounded hover:bg-black/10 transition-colors"
                >
                  Open project budget ↗
                </Link>
              ) : (
                // Linked project deleted: never send the producer into a 404.
                // Point them at the deal to repair the link.
                <Link
                  href="/app/project-engine"
                  className="text-[10px] uppercase tracking-widest bg-black/5 text-amber-700 border border-amber-700/40 px-3 py-1.5 rounded hover:bg-black/10 transition-colors"
                >
                  Repair project link
                </Link>
              ))}
            <button
              onClick={async () => {
                if (!estimateId) return;
                if (!await confirm({ message: "Unlock this estimate by reverting status to SENT? The project budget is not affected." })) return;
                const res = await fetch(`/api/estimates/${estimateId}`, {
                  method: "PUT",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ status: "SENT", version: baseVersionRef.current }),
                });
                if (await applyWriteResponse(res, "Could not unlock this estimate.")) {
                  setStatus("SENT");
                }
              }}
              className="text-[10px] uppercase tracking-widest text-muted hover:text-white px-3 py-1.5 transition-colors"
            >
              Unlock
            </button>
          </div>
        </div>
      )}

      {/* Client response banner. A comment leaves the status alone, so this
          used to greet every question with "Client Requested Changes". */}
      {clientRespondedAt && !responseAcknowledged && (
        <div
          className={`mb-4 border rounded p-4 bg-black/5 ${
            REPLY_TONE_PAPER[clientReplyTone(status)].border
          }`}
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <p
                className={`text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] mb-1 ${
                  REPLY_TONE_PAPER[clientReplyTone(status)].text
                }`}
              >
                {clientReplyLabel(status)}
                {clientRespondedAt
                  ? ` · ${formatAdminDate(clientRespondedAt)}`
                  : ""}
              </p>
              {clientMessage && (
                <p className="text-sm text-white whitespace-pre-wrap">{clientMessage}</p>
              )}
            </div>
            <button
              onClick={async () => {
                if (!estimateId) return;
                const res = await fetch(`/api/app/estimates/${estimateId}/acknowledge-response`, { method: "POST" });
                if (res.ok) setResponseAcknowledged(true);
              }}
              className="text-[10px] uppercase tracking-widest text-muted hover:text-white px-3 py-1 transition-colors shrink-0"
            >
              Mark as Read
            </button>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-4">
          <h1 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            {estimateNumber || "New Estimate"}
          </h1>
          {estimateId && (
            <select
              value={status}
              onChange={async (e) => {
                const newStatus = e.target.value;
                if (!estimateId || newStatus === status) return;
                // Accepted is the award, not a label: run the same flow as
                // Accept · Create Project (confirm, save, project, webhook).
                if (newStatus === "ACCEPTED" && !projectId) {
                  await handleConvertToProject();
                  return;
                }
                const previous = status;
                setStatus(newStatus);
                const res = await fetch(`/api/estimates/${estimateId}`, {
                  method: "PUT",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    status: newStatus,
                    version: baseVersionRef.current,
                  }),
                });
                // A refused change goes back, or the next Save would send it.
                if (!(await applyWriteResponse(res, "Could not change the status."))) {
                  setStatus(previous);
                }
              }}
              aria-label="Estimate status"
              className={`text-[10px] uppercase tracking-widest px-2 py-1 rounded border focus:outline-none cursor-pointer ${estimateStatusSelectClasses(
                status,
              )}`}
            >
              {/* The row's own status always has an option, even when it is a
                  legacy PE value the producer cannot choose. Without it the
                  select would silently render the first option and a save would
                  rewrite a status nobody touched. */}
              {(SELECTABLE_ESTIMATE_STATUSES.includes(status as EstimateStatusValue)
                ? SELECTABLE_ESTIMATE_STATUSES
                : [status as EstimateStatusValue, ...SELECTABLE_ESTIMATE_STATUSES]
              ).map((value) => (
                <option key={value} value={value}>
                  {estimateStatusLabel(value)}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleSave}
            disabled={saving || !title.trim() || aiStreaming || locked}
            className="text-[10px] uppercase tracking-widest bg-card border border-card-border text-white px-3 py-1.5 rounded hover:bg-white/10 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            title={locked ? "Estimate is accepted. Unlock to edit." : undefined}
          >
            {saving ? "Saving..." : locked ? "Locked" : "Save"}
          </button>
          {hasUnsavedLines && !saving ? (
            <span role="status" className="text-[10px] uppercase tracking-widest text-amber-600">
              Unsaved changes
            </span>
          ) : justSaved && !saving ? (
            <span role="status" className="text-[10px] uppercase tracking-widest text-emerald-700">
              Saved
            </span>
          ) : null}
          {estimateId && (
            <button
              onClick={handleSendToClient}
              disabled={saving || sending || !selectedContact || !selectedContact.email}
              className={`text-[10px] uppercase tracking-widest border px-3 py-1.5 rounded transition-colors disabled:opacity-50 ${
                sendSuccess
                  ? "bg-black/5 text-green-700 border-green-700/40"
                  : "bg-black/5 text-blue-700 border-blue-700/40 hover:bg-black/10"
              }`}
            >
              {sending
                ? "Sending..."
                : sendSuccess
                  ? "Sent · Send Again"
                  : !selectedContact
                    ? "Link Contact to Send"
                    : !selectedContact.email
                      ? "No Client Email"
                      : "Email from Production Engine"}
            </button>
          )}
          {estimateId && (
            <button
              onClick={handleDraftInEmail}
              disabled={saving || sending || !selectedContact?.email}
              title={
                selectedContact?.email
                  ? "Opens a pre-filled email in your own mail app. The estimate is marked Sent when the draft opens."
                  : "Link a contact with an email address to draft this in your mail app."
              }
              className="text-[10px] uppercase tracking-widest bg-card border border-card-border text-white px-3 py-1.5 rounded hover:bg-white/10 transition-colors disabled:opacity-50"
            >
              {selectedContact?.email ? "Draft in My Mail App" : "Link a Contact to Draft"}
            </button>
          )}
          {estimateId && (
            <button
              onClick={() => setShowShare(true)}
              className="text-[10px] uppercase tracking-widest bg-card border border-amber-700/40 text-amber-700 px-3 py-1.5 rounded hover:bg-black/5 transition-colors"
              title="Generate an internal review link to share this estimate with teammates. Works on draft or sent estimates. Separate from the client-facing link."
            >
              Share with Team
            </button>
          )}
          {estimateId && (
            <button
              onClick={handleOpenPrint}
              disabled={saving || sending}
              className="text-[10px] uppercase tracking-widest bg-card border border-card-border text-white px-3 py-1.5 rounded hover:bg-white/10 transition-colors disabled:opacity-50"
              title="Saves the estimate, then opens the printable copy the client gets, ready to print or save as PDF."
            >
              Print / PDF
            </button>
          )}
          {estimateId && (
            <button
              onClick={handleDuplicate}
              disabled={saving}
              className="text-[10px] uppercase tracking-widest bg-card border border-card-border text-white px-3 py-1.5 rounded hover:bg-white/10 transition-colors disabled:opacity-50"
            >
              Duplicate
            </button>
          )}
          {/* THE AWARD CONTROL. Getting Started teaches "accepting an estimate
              is the award, it creates the project", so the word a producer
              hunts for is Accept. The button used to read "Convert to Project",
              which named the side effect and hid the concept. It now names
              both, in that order. `handleConvertToProject` is unchanged: one
              POST that sets ACCEPTED and creates the Project in a
              transaction. */}
          {estimateId && (status === "SENT" || status === "ACCEPTED") && !projectId && (
            <button
              onClick={handleConvertToProject}
              disabled={saving}
              className="text-[10px] uppercase tracking-widest bg-black/5 text-green-700 border border-green-700/40 px-3 py-1.5 rounded hover:bg-black/10 transition-colors disabled:opacity-50"
            >
              Accept · Create Project
            </button>
          )}
          <button
            onClick={handleOpenPortal}
            disabled={saving || sending || (!estimateId && !title.trim())}
            className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-3 py-1.5 rounded hover:bg-white transition-colors disabled:opacity-50"
          >
            Open Portal ↗
          </button>
        </div>
      </div>

      {/* WHY ACCEPT IS NOT IN THE ROW ABOVE.
          A producer who reads Getting Started learns that accepting an
          estimate creates the project, comes here with a saved draft, and
          finds no Accept anywhere: the control renders only at SENT or
          ACCEPTED. Nothing said so, so the path just ended.

          This states the rule at the exact moment it bites, in the row it is
          missing from, and names both ways forward: the send button above
          (which moves DRAFT to SENT on a successful send) and the status
          select, which a producer uses when the estimate was sent by hand.

          THE SEND BUTTON DOES NOT ALWAYS SAY "EMAIL FROM PRODUCTION ENGINE". With no linked
          contact it reads "Link Contact to Send", and with a contact carrying
          no address it reads "No Client Email". Naming a label that is not on
          the screen sends somebody hunting for a button that does not exist,
          which is the same defect one step further along, so the sentence
          reads the same condition the button does.

          It is a sentence, not an alert. No color, no icon, no dismissal. */}
      {estimateId && !projectId && status !== "SENT" && status !== "ACCEPTED" && (
        <p className="mt-2 text-[11px] leading-relaxed text-muted">
          Accepting this estimate is what creates the project, and accepting
          starts at Sent. This one is marked{" "}
          <span className="text-white">
            {estimateStatusLabel(status as EstimateStatusValue)}
          </span>
          .{" "}
          {selectedContact?.email
            ? "Use Email from Production Engine above"
            : "Sending needs a client contact with an email address on it, which this estimate has not got yet"}
          , or set the status to Sent if it already went out another way. Accept
          then appears in that row.
        </p>
      )}

      {/* Portal options: view mode toggle + copy link */}
      {estimateId && (
        <div className="mb-4 flex flex-wrap items-center gap-4 text-[11px]">
          <div
            role="radiogroup"
            aria-labelledby="estimate-client-sees-label"
            className="flex items-center gap-2"
          >
            <span id="estimate-client-sees-label" className="uppercase tracking-widest text-muted">Client sees:</span>
            <label className={`flex items-center gap-1 ${locked ? "opacity-60 cursor-not-allowed" : "cursor-pointer"}`}>
              <input
                type="radio"
                name="estimate-client-view-mode"
                value="DETAILED"
                checked={viewMode === "DETAILED"}
                onChange={() => setViewMode("DETAILED")}
                disabled={locked}
                className="accent-amber-700"
              />
              <span className="text-white">Detailed</span>
            </label>
            <label className={`flex items-center gap-1 ${locked ? "opacity-60 cursor-not-allowed" : "cursor-pointer"}`}>
              <input
                type="radio"
                name="estimate-client-view-mode"
                value="SUMMARY"
                checked={viewMode === "SUMMARY"}
                onChange={() => setViewMode("SUMMARY")}
                disabled={locked}
                className="accent-amber-700"
              />
              <span className="text-white">Summary</span>
            </label>
          </div>
          <button
            onClick={handleCopyPortalLink}
            disabled={saving || sending}
            title="Saves the estimate, then copies the client link. A draft is marked Sent."
            className="uppercase tracking-widest bg-card border border-amber-700/40 text-amber-700 px-3 py-1.5 rounded hover:bg-black/5 transition-colors disabled:opacity-50"
          >
            {copyLinkSuccess ? "Copied" : "Copy Portal Link"}
          </button>
          {viewToken && estimateId && (
            <button
              onClick={async () => {
                if (
                  !(await confirm({
                    message:
                      "Turn off the client link? Anyone who opens it will see that it is no longer available, and the estimate stays Sent. Sharing again creates a new link.",
                  }))
                ) {
                  return;
                }
                try {
                  const res = await fetch(
                    `/api/estimates/${estimateId}/view-token`,
                    { method: "DELETE" },
                  );
                  if (res.status === 403) {
                    toast.error(CLIENT_LINK_ADMIN_ONLY);
                    return;
                  }
                  if (!res.ok) {
                    throw new Error(`Revoke failed: ${res.status}`);
                  }
                  setViewToken(null);
                  toast.success("Client link revoked");
                } catch (error) {
                  // The link still opens the estimate, so say so, in the
                  // words every other share revoke uses.
                  toast.error(REVOKE_FAILED);
                  captureBrowserException(error);
                }
              }}
              className="uppercase tracking-widest text-muted hover:text-red-400 transition-colors"
            >
              Revoke Client Link
            </button>
          )}
        </div>
      )}

      {/* Convert success banner */}
      {convertSuccess && (
        <div className="bg-black/5 border border-green-700/40 rounded px-4 py-2 flex items-center justify-between">
          <span className="text-xs text-green-700">
            Project created: {convertSuccess.projectTitle}
          </span>
          <a
            href={`/app/production/projects/${convertSuccess.projectId}`}
            className="text-[10px] uppercase tracking-widest text-green-700 hover:text-green-600 transition-colors"
          >
            Open Project
          </a>
        </div>
      )}

      {/* Send success/error banners */}
      {sendSuccess && (
        <div className="bg-blue-500/10 border border-blue-700/30 rounded px-4 py-2 flex items-center justify-between">
          <span className="text-xs text-blue-700">
            Estimate sent to {sendSuccess}
          </span>
          <button
            onClick={() => setSendSuccess(null)}
            className="text-blue-700 hover:text-blue-600 text-sm"
            aria-label="Dismiss send success message"
          >
            &times;
          </button>
        </div>
      )}
      {/*
        A lost save is loud and specific. The producer must know three things:
        their work did NOT save, someone else's version is now the stored one,
        and reloading will drop what is still on this screen. Anything vaguer
        and they walk away believing the estimate is saved.
      */}
      {staleError && (
        <div
          role="alert"
          className="bg-black/5 border border-amber-700/60 rounded px-4 py-3 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"
        >
          <div className="flex flex-col gap-1">
            <span className="text-xs uppercase tracking-widest text-amber-700 font-[family-name:var(--font-heading)]">
              Not saved: someone else edited this estimate
            </span>
            <span className="text-xs text-amber-700">
              {staleError} Your edits are still on this screen. Copy anything you
              need before reloading, because reloading replaces them with the
              saved version.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => window.location.reload()}
              className="text-[10px] uppercase tracking-widest border border-amber-700/60 text-amber-700 px-3 py-1.5 rounded hover:bg-black/10 transition-colors"
            >
              Reload saved version
            </button>
            <button
              onClick={() => setStaleError(null)}
              className="text-amber-700 hover:text-amber-600 text-sm"
              aria-label="Dismiss stale estimate warning"
            >
              &times;
            </button>
          </div>
        </div>
      )}
      {saveError && (
        <div className="bg-black/5 border border-red-500/40 rounded px-4 py-2 flex items-center justify-between">
          <span className="text-xs text-red-700">
            {saveError}
          </span>
          <button
            onClick={() => setSaveError(null)}
            className="text-red-700 hover:text-red-600 text-sm"
            aria-label="Dismiss save error message"
          >
            &times;
          </button>
        </div>
      )}
      {recoverableDraft && !id && !initialData && (
        <div className="bg-black/5 border border-amber-700/40 rounded px-4 py-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-xs text-amber-700">
            Unsaved estimate draft found from {formatAdminDate(recoverableDraft.updatedAt, {
              month: "short",
              day: "numeric",
              hour: "numeric",
              minute: "2-digit",
            })}. Restore it before starting over.
          </span>
          <span className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => applyRecoveredDraft(recoverableDraft)}
              className="text-[10px] uppercase tracking-widest bg-black/5 text-amber-700 border border-amber-700/40 px-3 py-1 rounded hover:bg-black/10 transition-colors"
            >
              Restore Draft
            </button>
            <button
              type="button"
              onClick={discardRecoveredDraft}
              className="text-[10px] uppercase tracking-widest text-amber-700 hover:text-amber-600 transition-colors"
            >
              Discard
            </button>
          </span>
        </div>
      )}
      {sendError && (
        <div className="bg-black/5 border border-red-500/40 rounded px-4 py-2 flex items-center justify-between">
          <span className="text-xs text-red-700">
            {sendError}
          </span>
          <button
            onClick={() => setSendError(null)}
            className="text-red-700 hover:text-red-600 text-sm"
            aria-label="Dismiss send error message"
          >
            &times;
          </button>
        </div>
      )}

      <section className="border border-card-border bg-card p-4">
        <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
          Estimate
        </p>
        <div className="mt-4 grid gap-5 lg:grid-cols-[1fr_0.9fr]">
          <div>
            <p className="text-3xl leading-none text-white">
              {formatCents(dollarsToCents(total))}
            </p>
            <p className="mt-3 max-w-3xl text-sm leading-relaxed text-chrome">
              {productionScale}; confidence is {confidence.toLowerCase()}.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="border-l border-steel/20 pl-3">
              <p className="font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-widest text-muted">
                Largest cost drivers
              </p>
              <p className="mt-1 text-steel">
                {topCostDrivers.length > 0
                  ? topCostDrivers.map((driver) => driver.label).join(" + ")
                  : "Not loaded"}
              </p>
            </div>
            <div className="border-l border-steel/20 pl-3">
              <p className="font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-widest text-muted">
                Highest volatility
              </p>
              <p className="mt-1 text-steel">{volatility}</p>
            </div>
            <div className="border-l border-steel/20 pl-3">
              <p className="font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-widest text-muted">
                Line items
              </p>
              <p className="mt-1 text-steel">{lineItems.length}</p>
            </div>
            <div className="border-l border-steel/20 pl-3">
              <p className="font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-widest text-muted">
                Notes
              </p>
              <p className="mt-1 text-steel">
                {locked ? "Launch production budget" : "Review drivers before editing rows"}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Estimate identity and client. Always visible so a contact can be linked
          and the estimate sent without first opening the line-item editor. */}
      <div className="space-y-6 border border-card-border bg-card p-4">

      {/* Title */}
      <input
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Estimate title (e.g., Northstar Product Launch)"
        aria-label="Estimate title"
        readOnly={locked}
        disabled={locked}
        className="w-full bg-card border border-card-border rounded px-3 py-2 text-sm text-white placeholder:text-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel/50 disabled:opacity-60 disabled:cursor-not-allowed"
      />

      {/* Meta row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {/* Contact search */}
        <div className="relative" ref={contactDropdownRef}>
          <label className="text-[9px] uppercase tracking-widest text-muted block mb-1">Client / Contact</label>
          {selectedContact ? (
            <div className="flex items-center gap-2 bg-card border border-card-border rounded px-3 py-2">
              <span className="text-xs text-white truncate">{selectedContact.name}</span>
              {!locked && (
                <button
                  onClick={() => {
                    setSelectedContact(null);
                    setContactId(null);
                    setContactSearch("");
                  }}
                  className="text-muted hover:text-red-400 text-sm"
                  aria-label="Clear selected contact"
                >
                  &times;
                </button>
              )}
            </div>
          ) : (
            <>
              <input
                ref={contactInputRef}
                id="estimate-contact-search"
                type="text"
                value={contactSearch}
                onChange={(e) => {
                  setContactSearch(e.target.value);
                  setShowContactDropdown(true);
                  setActiveContactIndex(-1);
                }}
                onFocus={() => setShowContactDropdown(true)}
                onKeyDown={(e) => {
                  if (!showContactDropdown || displayedContacts.length === 0) {
                    if (e.key === "ArrowDown" && displayedContacts.length > 0) {
                      e.preventDefault();
                      setShowContactDropdown(true);
                      setActiveContactIndex(0);
                    }
                    return;
                  }
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setActiveContactIndex((idx) => Math.min(displayedContacts.length - 1, idx + 1));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActiveContactIndex((idx) => Math.max(0, idx - 1));
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    const target = displayedContacts[Math.max(0, activeContactIndex)];
                    if (target) {
                      setSelectedContact(target);
                      setContactId(target.id);
                      setContactSearch("");
                      setShowContactDropdown(false);
                      setActiveContactIndex(-1);
                    }
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    setShowContactDropdown(false);
                    setActiveContactIndex(-1);
                  } else if (e.key === "Home") {
                    e.preventDefault();
                    setActiveContactIndex(0);
                  } else if (e.key === "End") {
                    e.preventDefault();
                    setActiveContactIndex(displayedContacts.length - 1);
                  }
                }}
                placeholder="Search contacts..."
                role="combobox"
                aria-label="Search contacts"
                aria-expanded={showContactDropdown && displayedContacts.length > 0}
                aria-controls="estimate-contact-listbox"
                aria-autocomplete="list"
                aria-activedescendant={
                  showContactDropdown && activeContactIndex >= 0 && displayedContacts[activeContactIndex]
                    ? `estimate-contact-option-${displayedContacts[activeContactIndex].id}`
                    : undefined
                }
                autoComplete="off"
                readOnly={locked}
                disabled={locked}
                className="w-full bg-card border border-card-border rounded px-3 py-2 text-xs text-white placeholder:text-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel/50 disabled:opacity-60 disabled:cursor-not-allowed"
              />
              {showContactDropdown && displayedContacts.length > 0 && (
                <ul
                  id="estimate-contact-listbox"
                  role="listbox"
                  aria-label="Matching contacts"
                  className="absolute z-50 top-full left-0 right-0 mt-1 max-h-48 overflow-y-auto bg-card border border-card-border rounded shadow-lg list-none p-0 m-0"
                >
                  {displayedContacts.map((c, idx) => {
                    const isActive = idx === activeContactIndex;
                    return (
                      <li
                        key={c.id}
                        id={`estimate-contact-option-${c.id}`}
                        role="option"
                        aria-selected={isActive}
                      >
                        <button
                          type="button"
                          onMouseEnter={() => setActiveContactIndex(idx)}
                          onClick={() => {
                            setSelectedContact(c);
                            setContactId(c.id);
                            setContactSearch("");
                            setShowContactDropdown(false);
                            setActiveContactIndex(-1);
                            contactInputRef.current?.focus();
                          }}
                          className={`w-full text-left px-3 py-2 text-xs text-white ${
                            isActive ? "bg-white/10" : "hover:bg-white/5"
                          }`}
                        >
                          {c.name}
                          {c.company && <span className="text-muted ml-1">({c.company})</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </div>

        {/* Opportunity */}
        <div>
          <label htmlFor="estimate-builder-opportunity" className="text-[9px] uppercase tracking-widest text-muted block mb-1">Opportunity</label>
          <select id="estimate-builder-opportunity"
            value={opportunityId || ""}
            onChange={(e) => setOpportunityId(e.target.value || null)}
            disabled={locked}
            className="w-full bg-card border border-card-border rounded px-3 py-2 text-xs text-white focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel/50 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <option value="">None</option>
            {opportunities.map((o) => (
              <option key={o.id} value={o.id}>{o.title}</option>
            ))}
          </select>
        </div>

        {/* Shoot days */}
        <div>
          <label htmlFor="estimate-builder-shoot-days" className="text-[9px] uppercase tracking-widest text-muted block mb-1">Shoot Days</label>
          <input id="estimate-builder-shoot-days"
            type="number"
            value={shootDays}
            onChange={(e) => setShootDays(e.target.value ? Number(e.target.value) : "")}
            placeholder="e.g., 4"
            readOnly={locked}
            disabled={locked}
            className="w-full bg-card border border-card-border rounded px-3 py-2 text-xs text-white placeholder:text-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel/50 disabled:opacity-60 disabled:cursor-not-allowed"
          />
        </div>

        {/* Valid until */}
        <div>
          <label htmlFor="estimate-builder-valid-until" className="text-[9px] uppercase tracking-widest text-muted block mb-1">Valid Until</label>
          <AdminDateInput id="estimate-builder-valid-until"
            value={validUntil}
            onChange={(e) => setValidUntil(e.target.value)}
            readOnly={locked}
            disabled={locked}
            className="w-full bg-card border border-card-border rounded px-3 py-2 text-xs text-white focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel/50 disabled:opacity-60 disabled:cursor-not-allowed"
          />
        </div>
      </div>
      </div>

      <details
        open={lineItemEditorOpen}
        onToggle={(event) =>
          setLineItemEditorOpen((event.currentTarget as HTMLDetailsElement).open)
        }
        className="group border border-card-border bg-card transition-colors hover:border-steel/50 open:border-steel/50"
      >
        <summary className="flex cursor-pointer select-none list-none flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 py-4 transition-colors hover:bg-white/5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0">
            <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-white">
                Line-item editor
              </span>
              <span className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
                {lineItems.length} {lineItems.length === 1 ? "row" : "rows"}
              </span>
            </span>
            <span className="mt-1 block text-xs text-muted">
              <span className="group-open:hidden">
                {lineItems.length === 0
                  ? "No line items yet. Open the editor to add rows from the catalog."
                  : "Every rate, quantity, and row behind the total above lives here."}
              </span>
              <span className="hidden group-open:inline">
                Full accounting detail. Collapse when you are done editing.
              </span>
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-2 rounded border border-steel bg-steel px-3 py-1.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-black transition-colors group-open:border-card-border group-open:bg-card group-open:text-white">
            <span className="group-open:hidden">Open editor</span>
            <span className="hidden group-open:inline">Collapse</span>
            <svg
              className="h-3 w-3 transition-transform group-open:rotate-180"
              viewBox="0 0 12 12"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M2.5 4.5L6 8l3.5-3.5"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
        </summary>
        <div className="space-y-3 border-t border-card-border p-4">

      {/* The line editor shows in both modes. Detailed / Summary is what the
          CLIENT sees; hiding the producer's own editor behind it meant editing
          a Summary estimate took a switch to Detailed and back, and forgetting
          the second switch sent the client every line. */}
      <>
          {/* Catalog search, hidden when locked */}
          {!locked && (
            <div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <button
                  type="button"
                  onClick={() => setCatalogOpen((open) => !open)}
                  aria-expanded={catalogOpen || lineItems.length === 0}
                  className="text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-white"
                >
                  {catalogOpen || lineItems.length === 0 ? "Hide catalog" : "+ Add from catalog"}
                </button>
                <button
                  type="button"
                  onClick={addCustomItem}
                  className="text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-white"
                >
                  + Add Custom Line Item
                </button>
              </div>
              {(catalogOpen || lineItems.length === 0) && (
                <div className="mt-2">
                  <EstimateSearch onSelect={addCatalogItem} />
                </div>
              )}
            </div>
          )}

          {/* Line items table */}
          <div>
            {grouped.length === 0 ? (
              <div className="text-muted text-sm py-8 text-center border border-card-border rounded">
                No line items yet. Search the catalog above to add items.
              </div>
            ) : (
              <>
                {/* Column header, once for the whole table: desktop only. On
                    mobile each row carries its own inline field labels. */}
                <div className="hidden items-center gap-2 border-b border-card-border px-2 py-1 text-[9px] uppercase tracking-widest text-muted sm:flex">
                  <span className="min-w-0 flex-1 text-left">Item</span>
                  <span className="w-28 text-left">Rate</span>
                  <span className="w-20 text-center">Qty</span>
                  <span className="w-16 text-center">Days</span>
                  <span className="w-24 text-right">Total</span>
                  <span className="w-6" aria-hidden="true" />
                </div>
              {grouped.map((group) => (
                <div key={group.category}>
                  <div className="px-2 pb-0.5 pt-1 text-[9px] uppercase leading-none tracking-widest text-steel font-[family-name:var(--font-heading)]">
                    {group.label}
                  </div>
                  <div>
                    {group.items.map((item) => (
                      <div
                        key={item.originalIndex}
                        data-line-index={item.originalIndex}
                        className={`transition-colors duration-1000 ${
                          justAddedIndex === item.originalIndex ? "bg-steel/20" : ""
                        }`}
                      >
                        <LineItemRow
                          item={item}
                          onChange={(updated) => updateLineItem(item.originalIndex, updated as LineItem)}
                          onRemove={() => removeLineItem(item.originalIndex)}
                          readOnly={locked}
                          categoryOptions={CATEGORY_OPTIONS}
                          rateTypeOptions={RATE_TYPE_OPTIONS}
                          // Omitted rather than disabled-and-wired at the edges
                          // of a section, so the row renders a dead control only
                          // where a move genuinely has nowhere to go.
                          onMoveUp={
                            canMoveLineWithinSection(lineItems, item.originalIndex, -1)
                              ? () => moveLineItem(item.originalIndex, -1)
                              : undefined
                          }
                          onMoveDown={
                            canMoveLineWithinSection(lineItems, item.originalIndex, 1)
                              ? () => moveLineItem(item.originalIndex, 1)
                              : undefined
                          }
                          taxable={item.taxable ?? false}
                          onTaxableChange={(taxable) =>
                            updateLineItem(item.originalIndex, {
                              ...item,
                              taxable,
                            } as LineItem)
                          }
                          referenceTotal={previewPercentReferenceTotal(
                            item.rateType,
                            lineItems,
                          )}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              </>
            )}

          </div>
        </>
      {viewMode === "SUMMARY" && lineItems.length > 0 && (
        <details className="mt-4 rounded border border-card-border">
          <summary className="cursor-pointer px-3 py-2 text-[10px] uppercase tracking-widest text-muted">
            Preview what the client sees (Summary)
          </summary>
          <div className="border-t border-card-border p-3">
            <EstimateClientView
              lineItems={lineItems as EstimateClientViewItem[]}
              mode="SUMMARY"
            />
          </div>
        </details>
      )}

      {/* Totals */}
      <EstimateTotals
        lineItems={lineItems.map((li) => ({
          unitRate: li.unitRate,
          quantity: li.quantity,
          days: li.days,
          rateType: li.rateType,
          isOwnerLabor: li.isOwnerLabor,
          catalogBaseRate: li.catalogBaseRate,
          catalogMarkupPercent: li.catalogMarkupPercent,
        }))}
        total={total}
      />

      {/* Notes */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label htmlFor="estimate-builder-internal-notes-never-shown-to-clients" className="text-[9px] uppercase tracking-widest text-muted block mb-1">
            Internal notes, never shown to clients
          </label>
          <textarea id="estimate-builder-internal-notes-never-shown-to-clients"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            readOnly={locked}
            disabled={locked}
            className="w-full bg-card border border-card-border rounded px-3 py-2 text-xs text-white placeholder:text-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel/50 resize-none disabled:opacity-60 disabled:cursor-not-allowed"
          />
        </div>
        <div>
          <label htmlFor="estimate-builder-client-notes-shown-on-the-estimate-porta" className="text-[9px] uppercase tracking-widest text-muted block mb-1">
            Client notes: shown on the estimate portal
          </label>
          <textarea id="estimate-builder-client-notes-shown-on-the-estimate-porta"
            value={clientNotes}
            onChange={(e) => setClientNotes(e.target.value)}
            rows={3}
            readOnly={locked}
            disabled={locked}
            className="w-full bg-card border border-card-border rounded px-3 py-2 text-xs text-white placeholder:text-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel/50 resize-none disabled:opacity-60 disabled:cursor-not-allowed"
          />
        </div>
      </div>
        </div>
      </details>
      {ConfirmDialogEl}
      {showShare && estimateId && (
        <ShareDocPanel
          apiPath={`/api/estimates/${estimateId}/share`}
          docLabel="Estimate (Internal Review)"
          onClose={() => setShowShare(false)}
        />
      )}
    </AdminPaperPage>
  );
}
