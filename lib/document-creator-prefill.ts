/**
 * How the document creator fills a new document from what the workspace
 * already knows: the project, the crew member, and the booking (ProjectCrew
 * row) the producer clicked from. Moved out of DocumentCreator.tsx unchanged so
 * the prefill can be exercised as a function, not only read as source text.
 *
 * Rates here are dollars. The project API turns ProjectCrew.dayRateCents and
 * kitFeeCents into the `dayRate` and `kitFee` dollar aliases this reads, and
 * the form's currency fields hold dollars.
 */
import type { FieldSchema } from "@/lib/document-types";
import { formatDealTerms, formatOvertimeRule } from "@/lib/crew-deal-terms";
import { stripEmDashes } from "@/lib/text-sanitize";

export interface Template {
  id: string;
  name: string;
  slug: string;
  category: string;
  description: string;
  requiresSignature: boolean;
  isExternal: boolean;
  fieldSchema: FieldSchema;
  defaultValues: Record<string, unknown> | null;
}

export interface ProjectContact {
  id: string;
  name: string;
  company: string | null;
  email: string | null;
  phone: string | null;
  billingStreet: string | null;
  billingCity: string | null;
  billingState: string | null;
  billingZip: string | null;
}

export interface ProjectCrewEntry {
  id: string;
  crewMemberId: string | null;
  name: string;
  role: string;
  dayRate: number | null;
  kitFee: number | null;
  guaranteedHours?: number | null;
  overtimeAfterHours?: number | null;
  overtimeRatePercent?: number | null;
  doubleTimeAfterHours?: number | null;
  doubleTimeRatePercent?: number | null;
  perDiemCents?: number | null;
  mileageRateCents?: number | null;
  mealPenaltyCents?: number | null;
  mealPenaltyAfterHours?: number | null;
  crewMember?: {
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    role: string;
  } | null;
}

export interface ProjectEstimateLine {
  name: string;
  lineTotal: number;
  quantity: number;
  days: number;
  catalogItemId: string | null;
}

export interface ProjectEstimate {
  id: string;
  estimateNumber: string;
  title: string;
  total: number;
  shootDays: number | null;
  lineItems: ProjectEstimateLine[];
}

export interface ProjectCallSheet {
  id: string;
  shootDate: string;
  crewCalls: { crewMemberId: string | null }[];
}

export interface ProjectFull {
  id: string;
  title: string;
  clientName: string | null;
  poNumber: string | null;
  startDate: string | null;
  endDate: string | null;
  contact: ProjectContact | null;
  projectCrew: ProjectCrewEntry[];
  callSheets: ProjectCallSheet[];
  estimates: ProjectEstimate[];
}

export interface CrewMember {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  role: string;
  dayRate: number | null;
  kitFee: number | null;
}

function toDateOnly(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toISOString().slice(0, 10);
}

function inferDepartment(role: string | null | undefined): string {
  const value = (role ?? "").toLowerCase();
  if (value.includes("camera") || value.includes("dp") || value.includes("ac") || value.includes("operator")) return "camera";
  if (value.includes("gaffer") || value.includes("grip") || value.includes("electric")) return "grip_electric";
  if (value.includes("sound") || value.includes("audio")) return "sound";
  if (value.includes("art") || value.includes("prop") || value.includes("set")) return "art";
  if (value.includes("wardrobe") || value.includes("makeup") || value.includes("hair") || value.includes("hmu")) return "wardrobe_hmu";
  if (value.includes("director")) return "direction";
  if (value.includes("editor") || value.includes("post")) return "post";
  if (value.includes("producer") || value.includes("pa") || value.includes("assistant")) return "production";
  return "other";
}

/**
 * Which crew member and which booking a new crew document is for, from the
 * `?projectCrewId=` and `?crewMemberId=` it was opened with. The booking the
 * producer clicked wins. An id that is not a booking on the loaded project
 * resolves to nothing, so the form falls back to the crew member's own
 * booking on this project, then to their directory rate.
 */
export function resolveCrewPrefillContext(
  project: ProjectFull | null,
  crewList: CrewMember[],
  projectCrewId: string,
  crewMemberId: string,
): { crewMember: CrewMember | null; projectCrewOverride: ProjectCrewEntry | null } {
  const projectCrewById = project?.projectCrew.find((pc) => pc.id === projectCrewId) || null;
  const projectCrewMember = projectCrewById?.crewMember
    ? {
        id: projectCrewById.crewMember.id,
        name: projectCrewById.crewMember.name,
        email: projectCrewById.crewMember.email,
        phone: projectCrewById.crewMember.phone,
        role: projectCrewById.crewMember.role,
        dayRate: projectCrewById.dayRate,
        kitFee: projectCrewById.kitFee,
      }
    : null;
  const crewMember = crewList.find((c) => c.id === crewMemberId) || projectCrewMember;
  const projectCrewOverride =
    projectCrewById ||
    (crewMember && project
      ? project.projectCrew.find(
          (pc) => pc.crewMemberId === crewMember.id
        ) || null
      : null);
  return { crewMember, projectCrewOverride };
}

export function hydrateFromContext(
  template: Template,
  project: ProjectFull | null,
  crewMember: CrewMember | null,
  projectCrewOverride: ProjectCrewEntry | null,
  existing: Record<string, unknown>
): Record<string, unknown> {
  const next = { ...existing };
  const isEmpty = (key: string) =>
    next[key] === undefined || next[key] === null || next[key] === "";
  const isEmptyArray = (key: string) => {
    const v = next[key];
    return v === undefined || v === null || (Array.isArray(v) && v.length === 0);
  };
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const ymdToday = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const ymdAddDays = (ymd: string, days: number) => {
    const [y, m, dd] = ymd.split("-").map(Number);
    const dt = new Date(y, m - 1, dd + days);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
  };

  if (template.slug === "client-invoice" && project) {
    if (isEmpty("projectName")) next.projectName = project.title;
    if (isEmpty("poNumber") && project.poNumber) next.poNumber = project.poNumber;

    const contact = project.contact;
    if (isEmpty("clientName")) {
      next.clientName = contact?.name || project.clientName || "";
    }
    if (isEmpty("clientCompany") && contact?.company) {
      next.clientCompany = contact.company;
    }
    if (isEmpty("clientEmail") && contact?.email) {
      next.clientEmail = contact.email;
    }
    // Billing address: stored once on the client record, prefilled here as the
    // AddressField JSON shape ({street,city,state,zip}). Only seeds when the
    // contact actually has an address on file and the invoice field is empty.
    if (
      isEmpty("clientAddress") &&
      (contact?.billingStreet || contact?.billingCity || contact?.billingState || contact?.billingZip)
    ) {
      next.clientAddress = JSON.stringify({
        street: contact.billingStreet ?? "",
        city: contact.billingCity ?? "",
        state: contact.billingState ?? "",
        zip: contact.billingZip ?? "",
      });
    }

    const est = project.estimates[0];
    if (est) {
      if (isEmpty("subtotal")) next.subtotal = est.total;
      if (isEmpty("totalDue")) next.totalDue = est.total;

      // Seed Services Rendered from the accepted estimate's line items so the
      // producer is not re-typing what the project already priced. lineTotal is
      // the authoritative per-line dollar amount (unitRate is unreliable on
      // sub-dollar lines like mileage, where it can read 72 for a 0.72/mile
      // rate), so amount = lineTotal and we back out a clean qty/unitPrice for
      // display. The LineItemsField re-derives subtotal/totalDue from these rows
      // on first edit, and the amounts sum to est.total by construction.
      if (isEmptyArray("lineItems") && est.lineItems && est.lineItems.length > 0) {
        const rows = est.lineItems
          .filter((li) => Number.isFinite(li.lineTotal) && li.lineTotal > 0)
          .map((li) => {
            const amount = round2(li.lineTotal);
            const units = (Number(li.quantity) || 0) * (Number(li.days) || 0);
            const qty = units > 0 ? units : 1;
            const unitPrice = qty > 0 ? round2(amount / qty) : amount;
            return { description: stripEmDashes(li.name), qty, unitPrice, amount };
          });
        if (rows.length > 0) next.lineItems = rows;
      }
    }

    // Make the invoice submittable the moment it opens. These required fields
    // have no other source, so without defaults the producer is blocked by
    // empty inputs they must fill blind. Invoice number ties to the estimate
    // when there is one; dates default to today / net 30. All stay editable.
    if (isEmpty("invoiceNumber")) {
      next.invoiceNumber = est?.estimateNumber
        ? est.estimateNumber.replace(/^[A-Z]+-/, "INV-")
        : `INV-${ymdToday().replace(/-/g, "")}`;
    }
    if (isEmpty("invoiceDate")) next.invoiceDate = ymdToday();
    if (isEmpty("dueDate")) next.dueDate = ymdAddDays(ymdToday(), 30);
    if (isEmpty("paymentTerms")) next.paymentTerms = "net_30";
  }

  if (template.slug === "crew-invoice" || template.slug === "crew-deal-memo") {
    if (project) {
      if (isEmpty("projectName")) next.projectName = project.title;
      if (isEmpty("productionName")) next.productionName = project.title;
      if (template.slug === "crew-deal-memo" && isEmpty("clientName")) {
        next.clientName = project.clientName || project.contact?.company || project.contact?.name || "Client TBD";
      }
      if (isEmpty("productionCompany")) next.productionCompany = "Production Company";

      if (isEmpty("workDates")) {
        // Prefer call sheet shoot dates (source of truth for "what day did
        // we actually shoot"). Narrow to sheets the selected crew was called
        // for, if any. Fall back to project start/end, then all call sheets.
        const relevant = crewMember
          ? project.callSheets.filter((cs) =>
              cs.crewCalls.some((cc) => cc.crewMemberId === crewMember.id)
            )
          : [];
        const sheets = relevant.length > 0 ? relevant : project.callSheets;
        if (sheets.length > 0) {
          const dates = sheets.map((cs) => cs.shootDate).sort();
          const start = toDateOnly(dates[0]);
          const end = toDateOnly(dates[dates.length - 1]);
          next.workDates = `${start}|${end}`;
          if (isEmpty("daysWorked")) {
            const unique = new Set(sheets.map((cs) => toDateOnly(cs.shootDate)));
            next.daysWorked = unique.size;
          }
        } else if (project.startDate || project.endDate) {
          next.workDates = `${toDateOnly(project.startDate)}|${toDateOnly(project.endDate)}`;
        }
      }
      if (isEmpty("shootDates") && (next.workDates || project.startDate || project.endDate)) {
        next.shootDates = String(next.workDates || `${toDateOnly(project.startDate)}|${toDateOnly(project.endDate)}`);
      }
    }
    if (crewMember || projectCrewOverride) {
      const crewName = crewMember?.name ?? projectCrewOverride?.name ?? "";
      const role = projectCrewOverride?.role ?? crewMember?.role ?? "";
      if (isEmpty("crewMemberName")) next.crewMemberName = crewName;
      if (isEmpty("crewName")) next.crewName = crewName;
      if (isEmpty("crewEmail")) next.crewEmail = crewMember?.email ?? projectCrewOverride?.crewMember?.email ?? "";
      if (
        isEmpty("role") ||
        (projectCrewOverride && next.role === crewMember?.role)
      ) {
        next.role = role;
      }
      if (
        isEmpty("position") ||
        (projectCrewOverride && next.position === crewMember?.role)
      ) {
        next.position = role;
      }
      if (isEmpty("department")) next.department = inferDepartment(role);
      // ProjectCrew override beats CrewMember default (per-project deal wins).
      const dayRate = projectCrewOverride?.dayRate ?? crewMember?.dayRate;
      const kitFee = projectCrewOverride?.kitFee ?? crewMember?.kitFee;
      if (
        dayRate != null &&
        (isEmpty("dayRate") ||
          (projectCrewOverride && next.dayRate === crewMember?.dayRate))
      ) {
        next.dayRate = dayRate;
      }
      if (
        kitFee != null &&
        (isEmpty("kitFee") ||
          (projectCrewOverride && next.kitFee === crewMember?.kitFee))
      ) {
        next.kitFee = kitFee;
      }
      if (
        kitFee != null &&
        (isEmpty("kitRental") ||
          (projectCrewOverride && next.kitRental === crewMember?.kitFee))
      ) {
        next.kitRental = kitFee;
      }
      if (
        template.slug === "crew-deal-memo" &&
        (!next.paymentTerms || !["net_15", "net_30", "due_on_receipt"].includes(String(next.paymentTerms)))
      ) {
        next.paymentTerms = "net_30";
      }
      // The deal memo's rate is the producer's to set, from the roster line's
      // deal or the directory's standing rate, so the memo goes out with the
      // number the crew member was held at.
      if (template.slug === "crew-deal-memo" && isEmpty("rate") && dayRate != null) {
        next.rate = dayRate;
      }
      // The memo states the rule the line's timecards will be priced against:
      // the roster line's own terms, or the default when it has none. The
      // form hydrates twice (directory record first, then the roster line),
      // so like role and rate above, the line's terms replace what the first
      // pass wrote, but never text the producer typed.
      const lineTerms = projectCrewOverride ?? {};
      const directoryKitCents = crewMember?.kitFee != null ? Math.round(crewMember.kitFee * 100) : null;
      if (
        isEmpty("overtimeTerms") ||
        (projectCrewOverride && next.overtimeTerms === formatOvertimeRule({}))
      ) {
        next.overtimeTerms = formatOvertimeRule(lineTerms);
      }
      if (
        template.slug === "crew-deal-memo" &&
        (isEmpty("terms") || (projectCrewOverride && next.terms === formatDealTerms({}, directoryKitCents)))
      ) {
        next.terms = formatDealTerms(lineTerms, kitFee != null ? Math.round(kitFee * 100) : null);
      }
      if (isEmpty("totalPayment") && dayRate != null) {
        const daysWorked = Number(next.daysWorked || 1);
        next.totalPayment = calculateCrewInvoiceTotal({
          ...next,
          daysWorked,
          dayRate,
          kitFee: kitFee ?? 0,
        });
      }
    }
  }

  return next;
}

function toCurrencyNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value.replace(/[$,\s]/g, ""));
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function calculationDays(value: unknown): number {
  const days = toCurrencyNumber(value);
  return days > 0 ? days : 0;
}

export function calculateCrewInvoiceTotal(data: Record<string, unknown>): number {
  return calculateCrewInvoiceBreakdown(data).total;
}

export function calculateCrewInvoiceBreakdown(data: Record<string, unknown>) {
  const daysWorked = calculationDays(data.daysWorked);
  const dayRate = toCurrencyNumber(data.dayRate);
  const kitFee = toCurrencyNumber(data.kitFee);
  const overtimeAmount = toCurrencyNumber(data.overtimeAmount);
  const perDiemTotal = toCurrencyNumber(data.perDiemTotal);
  const mileageReimbursement = toCurrencyNumber(data.mileageReimbursement);
  const reimbursements = toCurrencyNumber(data.reimbursements);
  const laborTotal = daysWorked * dayRate;
  const kitTotal = daysWorked * kitFee;
  // Round to the CENT, not the dollar. Rounding to whole dollars silently
  // dropped up to $0.99 off a crew invoice (e.g. a $1,234.56 total paid out
  // as $1,235).
  const total =
    Math.round(
      (laborTotal +
        kitTotal +
        overtimeAmount +
        perDiemTotal +
        mileageReimbursement +
        reimbursements) *
        100,
    ) / 100;

  return {
    daysWorked,
    dayRate,
    kitFee,
    laborTotal,
    kitTotal,
    overtimeAmount,
    perDiemTotal,
    mileageReimbursement,
    reimbursements,
    total,
  };
}

export function withCrewInvoiceTotal(
  template: Template | null,
  data: Record<string, unknown>,
): Record<string, unknown> {
  if (template?.slug !== "crew-invoice") return data;
  return { ...data, totalPayment: calculateCrewInvoiceTotal(data) };
}
