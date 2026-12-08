import { hasConfiguredTargetMargin } from "@/lib/finance-trust";

export const DEFAULT_TARGET_MARGIN_PERCENT = 35;

export type RiskSeverity = "info" | "warning" | "high" | "critical";

export interface BudgetFinanceInput {
  clientPrice: number | null | undefined;
  forecastCost: number | null | undefined;
  committedTotal?: number | null;
  actualTotal?: number | null;
  receivedTotal?: number | null;
  targetMarginPercent?: number | null;
}

export interface BudgetFinanceMetrics {
  clientPrice: number | null;
  forecastCost: number | null;
  committedTotal: number;
  actualTotal: number;
  receivedTotal: number;
  projectedMargin: number | null;
  marginPercent: number | null;
  cashPosition: number | null;
  variance: number | null;
  targetMarginPercent: number;
  // True only when a positive target margin was explicitly configured for this
  // budget. Per finance-trust Rule 2, target verdicts (above/below target, the
  // header tone) must gate on this, not on the DEFAULT fallback below.
  hasConfiguredTarget: boolean;
}

export interface RiskDeliverable {
  id: string;
  name: string;
  platform?: string | null;
  owner?: string | null;
  dueDate?: string | Date | null;
  status?: string | null;
  clientPrice?: number | null;
  internalCost?: number | null;
  rightsStatus?: string | null;
  createdAfterApproval?: boolean;
  revisionRound?: number | null;
  includedRevisionRounds?: number | null;
}

export interface RiskCreatorPackage {
  id: string;
  creatorName: string;
  handle?: string | null;
  baseFee?: number | null;
  usageFee?: number | null;
  whitelistingFee?: number | null;
  exclusivityFee?: number | null;
  rawFootageFee?: number | null;
  paidSocialAllowed?: boolean | null;
  organicSocialAllowed?: boolean | null;
  whitelistingPermitted?: boolean | null;
  rawFootageIncluded?: boolean | null;
  exclusivityType?: string | null;
  usageDuration?: string | null;
  contractStatus?: string | null;
  paymentDueBeforeDeposit?: boolean;
  deliverableCount?: number;
}

export interface RiskRightsWindow {
  id: string;
  deliverableId?: string | null;
  deliverableName?: string | null;
  mediaScope: string;
  territory?: string | null;
  startsAt?: string | Date | null;
  endsAt?: string | Date | null;
  paidUsage?: boolean;
  whitelisting?: boolean;
  exclusivity?: boolean;
  rawFootage?: boolean;
  clientPrice?: number | null;
  internalCost?: number | null;
}

export interface BudgetRiskInput {
  metrics: BudgetFinanceMetrics;
  deliverables?: RiskDeliverable[];
  creatorPackages?: RiskCreatorPackage[];
  rightsWindows?: RiskRightsWindow[];
  campaignEndDate?: string | Date | null;
  approvedDeliverableCount?: number | null;
}

export interface BudgetRisk {
  id: string;
  severity: RiskSeverity;
  type: string;
  title: string;
  explanation: string;
  suggestedAction: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
  anchor?: string;
}

export interface BudgetConfidence {
  score: number;
  strong: string[];
  weak: string[];
}

export interface ClientBudgetViewItem {
  name: string;
  platform?: string | null;
  status?: string | null;
  price?: number | null;
  rights?: string | null;
}

export interface ClientBudgetView {
  packageTitle: string;
  totalPrice: number | null;
  deliverables: ClientBudgetViewItem[];
  rightsIncluded: string[];
  assumptions: string[];
  exclusions: string[];
  paymentSchedule: string[];
}

export interface BudgetTemplate {
  name: string;
  description: string;
  deliverables: string[];
  rightsAssumptions: string[];
  costComponents: string[];
  exclusions: string[];
  riskChecks: string[];
}

function numberOrNull(value: number | null | undefined): number | null {
  if (value == null || Number.isNaN(value)) return null;
  return value;
}

function hasPositiveValue(value: number | null | undefined): boolean {
  return numberOrNull(value) != null && Number(value) > 0;
}

function isMissing(value: unknown): boolean {
  return value == null || String(value).trim() === "";
}

function includesText(value: string | null | undefined, token: string): boolean {
  return (value ?? "").toLowerCase().includes(token.toLowerCase());
}

function normalizeDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

function pushUnique(list: string[], value: string) {
  if (!list.includes(value)) list.push(value);
}

export function computeBudgetFinanceMetrics(input: BudgetFinanceInput): BudgetFinanceMetrics {
  const clientPrice = numberOrNull(input.clientPrice);
  const forecastCost = numberOrNull(input.forecastCost);
  const committedTotal = input.committedTotal ?? 0;
  const actualTotal = input.actualTotal ?? 0;
  const receivedTotal = input.receivedTotal ?? 0;
  const targetMarginPercent = input.targetMarginPercent ?? DEFAULT_TARGET_MARGIN_PERCENT;
  // The default above is a fallback for pricing math only. A target verdict
  // (above/below target) requires a real configured target, per finance-trust.
  const hasConfiguredTarget = hasConfiguredTargetMargin(input.targetMarginPercent);

  const projectedMargin =
    clientPrice != null && forecastCost != null ? clientPrice - forecastCost : null;
  const marginPercent =
    clientPrice != null && clientPrice > 0 && projectedMargin != null
      ? (projectedMargin / clientPrice) * 100
      : null;
  const variance = forecastCost != null ? forecastCost - Math.max(committedTotal, actualTotal) : null;
  const cashPosition = clientPrice != null ? receivedTotal - Math.max(actualTotal, committedTotal) : null;

  return {
    clientPrice,
    forecastCost,
    committedTotal,
    actualTotal,
    receivedTotal,
    projectedMargin,
    marginPercent,
    cashPosition,
    variance,
    targetMarginPercent,
    hasConfiguredTarget,
  };
}

export function riskLevel(risks: BudgetRisk[]): "Low" | "Medium" | "High" | "Critical" {
  if (risks.some((risk) => risk.severity === "critical")) return "Critical";
  if (risks.some((risk) => risk.severity === "high")) return "High";
  if (risks.some((risk) => risk.severity === "warning")) return "Medium";
  return "Low";
}

export function buildBudgetRisks(input: BudgetRiskInput): BudgetRisk[] {
  const risks: BudgetRisk[] = [];
  const {
    metrics,
    deliverables = [],
    creatorPackages = [],
    rightsWindows = [],
    campaignEndDate,
    approvedDeliverableCount,
  } = input;

  if (!hasPositiveValue(metrics.clientPrice)) {
    risks.push({
      id: "missing-client-price",
      severity: "critical",
      type: "Missing Client Price",
      title: "Client price is not set",
      explanation: "Margin and cash planning need a contracted or target client price.",
      suggestedAction: "Set the contracted base or target price in the deal section.",
      anchor: "build",
    });
  }

  if (!hasPositiveValue(metrics.forecastCost)) {
    risks.push({
      id: "missing-internal-forecast",
      severity: "high",
      type: "Missing Internal Forecast",
      title: "Internal cost forecast is missing",
      explanation: "The project has no usable internal cost forecast yet.",
      suggestedAction: "Add budget components from deliverables or enter line items.",
      anchor: "build",
    });
  }

  if (
    metrics.hasConfiguredTarget &&
    metrics.marginPercent != null &&
    metrics.marginPercent < metrics.targetMarginPercent
  ) {
    risks.push({
      id: "margin-below-target",
      severity: "high",
      type: "Margin Below Target",
      title: "Margin is below target",
      explanation: `Projected margin is ${metrics.marginPercent.toFixed(1)}% against a ${metrics.targetMarginPercent.toFixed(0)}% target.`,
      suggestedAction: "Increase sell price, reduce cost, or create a change order.",
      anchor: "build",
    });
  }

  if (
    metrics.actualTotal > 0 &&
    metrics.forecastCost != null &&
    metrics.actualTotal > metrics.forecastCost
  ) {
    risks.push({
      id: "actuals-exceed-forecast",
      severity: "high",
      type: "Actuals Exceed Forecast",
      title: "Actuals exceed forecast",
      explanation: "Paid or invoiced cost is already above the current internal forecast.",
      suggestedAction: "Review the variance and update the client or change order path.",
      anchor: "close",
    });
  }

  deliverables.forEach((deliverable) => {
    if (isMissing(deliverable.owner)) {
      risks.push({
        id: `deliverable-owner-${deliverable.id}`,
        severity: "warning",
        type: "Deliverable Missing Owner",
        title: `${deliverable.name} needs an owner`,
        explanation: "Unassigned deliverables are easy to miss in high-volume campaign work.",
        suggestedAction: "Assign a producer, creator, vendor, or internal owner.",
        relatedEntityType: "deliverable",
        relatedEntityId: deliverable.id,
        anchor: "deliver",
      });
    }
    if (isMissing(deliverable.dueDate)) {
      risks.push({
        id: `deliverable-due-${deliverable.id}`,
        severity: "warning",
        type: "Deliverable Missing Due Date",
        title: `${deliverable.name} needs a due date`,
        explanation: "Due dates protect review, posting, payment, and campaign launch timing.",
        suggestedAction: "Set a draft, review, or final delivery date.",
        relatedEntityType: "deliverable",
        relatedEntityId: deliverable.id,
        anchor: "deliver",
      });
    }
    if (isMissing(deliverable.rightsStatus)) {
      risks.push({
        id: `deliverable-rights-${deliverable.id}`,
        severity: "warning",
        type: "Usage Missing",
        title: `${deliverable.name} needs rights terms`,
        explanation: "Final deliverables should have usage, platform, and expiration terms.",
        suggestedAction: "Add or link a usage right.",
        relatedEntityType: "deliverable",
        relatedEntityId: deliverable.id,
        anchor: "protect",
      });
    }
    if (deliverable.createdAfterApproval) {
      risks.push({
        id: `deliverable-change-order-${deliverable.id}`,
        severity: "high",
        type: "Deliverable Added After Approval",
        title: "Change order likely for added deliverable",
        explanation: `${deliverable.name} appears to be outside the approved scope.`,
        suggestedAction: "Create a change order or mark it as included by approval.",
        relatedEntityType: "deliverable",
        relatedEntityId: deliverable.id,
        anchor: "protect",
      });
    }
    if (
      deliverable.revisionRound != null &&
      deliverable.includedRevisionRounds != null &&
      deliverable.revisionRound > deliverable.includedRevisionRounds
    ) {
      risks.push({
        id: `deliverable-revisions-${deliverable.id}`,
        severity: "warning",
        type: "Change Order Recommended",
        title: "Revision rounds exceed included amount",
        explanation: `${deliverable.name} has more revisions than the included scope.`,
        suggestedAction: "Confirm whether this needs a change order.",
        relatedEntityType: "deliverable",
        relatedEntityId: deliverable.id,
        anchor: "deliver",
      });
    }
  });

  creatorPackages.forEach((pkg) => {
    const paidSelected = Boolean(pkg.paidSocialAllowed) || includesText(pkg.contractStatus, "paid usage");
    if (paidSelected && !hasPositiveValue(pkg.usageFee)) {
      risks.push({
        id: `paid-usage-unpriced-${pkg.id}`,
        severity: "high",
        type: "Paid Usage Unpriced",
        title: `${pkg.creatorName} has paid usage without a usage fee`,
        explanation: "Paid usage is normally priced separately from organic posting.",
        suggestedAction: "Add a usage fee or remove paid usage from the scope.",
        relatedEntityType: "creatorPackage",
        relatedEntityId: pkg.id,
        anchor: "protect",
      });
    }
    if (pkg.whitelistingPermitted && !hasPositiveValue(pkg.whitelistingFee)) {
      risks.push({
        id: `whitelisting-unpriced-${pkg.id}`,
        severity: "high",
        type: "Whitelisting Unpriced",
        title: `${pkg.creatorName} has whitelisting without a fee`,
        explanation: "Whitelisting lets the brand run ads through the creator handle and should be contracted.",
        suggestedAction: "Price whitelisting or disable the permission.",
        relatedEntityType: "creatorPackage",
        relatedEntityId: pkg.id,
        anchor: "protect",
      });
    }
    if (
      pkg.exclusivityType &&
      pkg.exclusivityType !== "NONE" &&
      !hasPositiveValue(pkg.exclusivityFee)
    ) {
      risks.push({
        id: `exclusivity-unpriced-${pkg.id}`,
        severity: "high",
        type: "Exclusivity Unpriced",
        title: `${pkg.creatorName} has exclusivity without a fee`,
        explanation: "Exclusivity restricts future creator work and should increase pricing.",
        suggestedAction: "Add an exclusivity fee or remove exclusivity.",
        relatedEntityType: "creatorPackage",
        relatedEntityId: pkg.id,
        anchor: "protect",
      });
    }
    if (pkg.rawFootageIncluded && !hasPositiveValue(pkg.rawFootageFee)) {
      risks.push({
        id: `raw-footage-unpriced-${pkg.id}`,
        severity: "warning",
        type: "Raw Footage Unpriced",
        title: `${pkg.creatorName} includes raw footage without pricing`,
        explanation: "Raw footage gives the brand extra material beyond final deliverables.",
        suggestedAction: "Add a raw footage fee or clarify that raw footage is excluded.",
        relatedEntityType: "creatorPackage",
        relatedEntityId: pkg.id,
        anchor: "protect",
      });
    }
    if (pkg.contractStatus !== "SIGNED" && pkg.contractStatus !== "signed") {
      risks.push({
        id: `creator-contract-${pkg.id}`,
        severity: "warning",
        type: "Creator Contract Missing",
        title: `${pkg.creatorName} contract is not signed`,
        explanation: "Creator costs, usage, and posting obligations need contract coverage.",
        suggestedAction: "Send or finish the creator contract.",
        relatedEntityType: "creatorPackage",
        relatedEntityId: pkg.id,
        anchor: "deliver",
      });
    }
    if (pkg.paymentDueBeforeDeposit) {
      risks.push({
        id: `payment-before-deposit-${pkg.id}`,
        severity: "warning",
        type: "Payment Due Before Client Deposit",
        title: `${pkg.creatorName} payment may be due before deposit`,
        explanation: "Creator cash out may happen before client cash in.",
        suggestedAction: "Confirm payment timing or collect the deposit first.",
        relatedEntityType: "creatorPackage",
        relatedEntityId: pkg.id,
        anchor: "close",
      });
    }
  });

  rightsWindows.forEach((window) => {
    const label = window.deliverableName ?? "Usage right";
    if (window.paidUsage && !hasPositiveValue(window.clientPrice)) {
      risks.push({
        id: `rights-paid-unpriced-${window.id}`,
        severity: "high",
        type: "Paid Usage Unpriced",
        title: `${label} paid usage is not priced`,
        explanation: "Paid media rights should carry a client-facing value.",
        suggestedAction: "Add pricing or narrow the rights scope.",
        relatedEntityType: "usageRight",
        relatedEntityId: window.id,
        anchor: "protect",
      });
    }
    if (window.whitelisting && !hasPositiveValue(window.clientPrice)) {
      risks.push({
        id: `rights-whitelist-unpriced-${window.id}`,
        severity: "high",
        type: "Whitelisting Unpriced",
        title: `${label} whitelisting is not priced`,
        explanation: "Handle-based ad permissions create additional value and legal exposure.",
        suggestedAction: "Price whitelisting and confirm contract language.",
        relatedEntityType: "usageRight",
        relatedEntityId: window.id,
        anchor: "protect",
      });
    }
    if (window.exclusivity && !hasPositiveValue(window.clientPrice)) {
      risks.push({
        id: `rights-exclusivity-unpriced-${window.id}`,
        severity: "high",
        type: "Exclusivity Unpriced",
        title: `${label} exclusivity is not priced`,
        explanation: "Exclusivity should not be bundled silently into base deliverables.",
        suggestedAction: "Add an exclusivity line or revise the rights terms.",
        relatedEntityType: "usageRight",
        relatedEntityId: window.id,
        anchor: "protect",
      });
    }
    if (window.rawFootage && !hasPositiveValue(window.clientPrice)) {
      risks.push({
        id: `rights-raw-unpriced-${window.id}`,
        severity: "warning",
        type: "Raw Footage Unpriced",
        title: `${label} raw footage is not priced`,
        explanation: "Raw footage delivery creates extra value and possible edit control risk.",
        suggestedAction: "Price raw footage or mark it excluded.",
        relatedEntityType: "usageRight",
        relatedEntityId: window.id,
        anchor: "protect",
      });
    }
  });

  const campaignEnd = normalizeDate(campaignEndDate);
  if (campaignEnd) {
    rightsWindows.forEach((window) => {
      const endsAt = normalizeDate(window.endsAt);
      if (endsAt && endsAt < campaignEnd) {
        risks.push({
          id: `usage-expiry-${window.id}`,
          severity: "warning",
          type: "Usage Expires Before Campaign End",
          title: `${window.deliverableName ?? "Usage right"} expires before campaign end`,
          explanation: "Rights should cover the planned paid or organic campaign window.",
          suggestedAction: "Extend the usage window or shorten the campaign window.",
          relatedEntityType: "usageRight",
          relatedEntityId: window.id,
          anchor: "protect",
        });
      }
    });
  }

  if (
    approvedDeliverableCount != null &&
    approvedDeliverableCount >= 0 &&
    deliverables.length > approvedDeliverableCount
  ) {
    risks.push({
      id: "approved-scope-mismatch",
      severity: "high",
      type: "Change Order Recommended",
      title: "Change order recommended for scope growth",
      explanation: `Current scope includes ${deliverables.length} deliverables. Approved scope included ${approvedDeliverableCount}.`,
      suggestedAction: "Create a change order or document client approval for the added scope.",
      anchor: "protect",
    });
  }

  return risks;
}

export function computeBudgetConfidence(input: BudgetRiskInput): BudgetConfidence {
  const weak: string[] = [];
  const strong: string[] = [];
  const { metrics, deliverables = [], creatorPackages = [], rightsWindows = [] } = input;
  const risks = buildBudgetRisks(input);
  let score = 100;

  if (hasPositiveValue(metrics.clientPrice)) {
    strong.push("Client price is set");
  } else {
    weak.push("Client price missing");
    score = Math.min(score, 60);
  }

  if (hasPositiveValue(metrics.forecastCost)) {
    strong.push("Internal forecast exists");
  } else {
    weak.push("Internal forecast missing");
    score = Math.min(score, 50);
  }

  if (deliverables.length > 0) {
    strong.push("Deliverables mapped");
  } else {
    weak.push("No deliverables mapped");
    score -= 12;
  }

  if (rightsWindows.length > 0 || creatorPackages.some((pkg) => pkg.usageDuration || pkg.paidSocialAllowed || pkg.organicSocialAllowed)) {
    strong.push("Usage rights tracked");
  } else {
    weak.push("Usage rights missing");
    score -= 12;
  }

  if (creatorPackages.length > 0) {
    const signed = creatorPackages.filter(
      (pkg) => pkg.contractStatus === "SIGNED" || pkg.contractStatus === "signed",
    ).length;
    if (signed === creatorPackages.length) {
      strong.push("Creator contracts tracked");
    } else {
      weak.push(`${creatorPackages.length - signed} creator contract${creatorPackages.length - signed === 1 ? "" : "s"} pending`);
      score -= Math.min(18, (creatorPackages.length - signed) * 6);
    }
  }

  const missingOwners = deliverables.filter((item) => isMissing(item.owner)).length;
  if (missingOwners === 0 && deliverables.length > 0) {
    strong.push("Deliverable owners assigned");
  } else if (missingOwners > 0) {
    weak.push(`${missingOwners} deliverable${missingOwners === 1 ? "" : "s"} missing owners`);
    score -= Math.min(18, missingOwners * 5);
  }

  const missingDueDates = deliverables.filter((item) => isMissing(item.dueDate)).length;
  if (missingDueDates > 0) {
    weak.push(`${missingDueDates} deliverable${missingDueDates === 1 ? "" : "s"} missing due dates`);
    score -= Math.min(12, missingDueDates * 4);
  }

  if (metrics.hasConfiguredTarget && metrics.marginPercent != null) {
    if (metrics.marginPercent >= metrics.targetMarginPercent) {
      strong.push("Margin above target");
    } else {
      weak.push("Margin below target");
      score -= 18;
    }
  }

  if (metrics.cashPosition != null && metrics.cashPosition >= 0) {
    strong.push("Cash flow is positive");
  } else if (metrics.cashPosition != null) {
    weak.push("Cash flow is negative");
    score -= 10;
  }

  if (metrics.actualTotal > 0) {
    strong.push("Actuals are being tracked");
  } else {
    weak.push("Actuals not tracked yet");
    score -= 4;
  }

  risks.forEach((risk) => {
    if (risk.severity === "critical") score -= 20;
    if (risk.severity === "high") score -= 12;
    if (risk.severity === "warning") score -= 5;
  });

  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    strong: strong.slice(0, 5),
    weak: weak.slice(0, 5),
  };
}

export function buildClientBudgetView({
  projectTitle,
  totalPrice,
  deliverables = [],
  rightsWindows = [],
}: {
  projectTitle: string;
  totalPrice: number | null | undefined;
  deliverables?: RiskDeliverable[];
  rightsWindows?: RiskRightsWindow[];
}): ClientBudgetView {
  const rightsIncluded: string[] = [];
  rightsWindows.forEach((right) => {
    const textParts = [right.mediaScope, right.territory].filter(Boolean);
    if (right.endsAt) textParts.push(`through ${formatDateLabel(right.endsAt)}`);
    pushUnique(rightsIncluded, textParts.join(" | "));
  });
  if (rightsIncluded.length === 0) {
    rightsIncluded.push("Usage rights to be confirmed in writing before launch.");
  }

  return {
    packageTitle: `${projectTitle} Production Package`,
    totalPrice: numberOrNull(totalPrice),
    deliverables: deliverables.map((item) => ({
      name: item.name,
      platform: item.platform ?? null,
      status: item.status ?? null,
      price: item.clientPrice ?? null,
      rights: item.rightsStatus ?? null,
    })),
    rightsIncluded,
    assumptions: [
      "Final deliverables, review rounds, and platform versions are limited to the approved scope.",
      "Creator usage, paid media, whitelisting, raw footage, and exclusivity require written terms.",
      "Schedule assumes timely client feedback and approved assets.",
    ],
    exclusions: [
      "Perpetual paid usage",
      "Additional creator exclusivity",
      "Additional revision rounds",
      "New platform versions outside approved scope",
      "Media buying spend",
      "Raw footage unless listed as included",
    ],
    paymentSchedule: [
      "50% due on approval",
      "25% due before production",
      "25% due on final delivery",
    ],
  };
}

export function suggestedComponentsForDeliverable(deliverable: {
  name?: string | null;
  type?: string | null;
  platform?: string | null;
  paidMedia?: boolean;
}): string[] {
  const label = `${deliverable.name ?? ""} ${deliverable.type ?? ""} ${deliverable.platform ?? ""}`.toLowerCase();
  const suggestions = ["Producer Oversight", "Editing", "Platform Formatting"];

  if (label.includes("tiktok") || label.includes("reel") || label.includes("creator")) {
    suggestions.unshift("Creator Fee");
    suggestions.push("Captions", "Sound Mix", "Usage Rights");
  }
  if (label.includes("raw")) {
    suggestions.push("Raw Clip Pulls", "Media Transfer");
  }
  if (label.includes("still") || label.includes("photo")) {
    suggestions.push("Photography", "Retouching");
  }
  if (deliverable.paidMedia || label.includes("ad") || label.includes("paid")) {
    suggestions.push("90-Day Paid Usage Fee", "Whitelisting Fee if handle-based ads are required");
  }

  return Array.from(new Set(suggestions));
}

export function formatDateLabel(value: string | Date | null | undefined): string {
  const date = normalizeDate(value);
  if (!date) return "Not set";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

export const CREATOR_TEMPLATES: BudgetTemplate[] = [
  {
    name: "TikTok Creator Package",
    description: "Short-form creator post with review and caption controls.",
    deliverables: ["1 TikTok video", "1 caption draft", "1 metrics screenshot"],
    rightsAssumptions: ["Organic posting only by default"],
    costComponents: ["Creator fee", "Producer oversight", "Caption review", "Usage right if paid media is selected"],
    exclusions: ["Paid usage", "Raw footage delivery", "Exclusivity", "Perpetual rights"],
    riskChecks: ["Confirm usage duration", "Confirm FTC disclosure", "Send creator contract"],
  },
  {
    name: "Instagram Reel Package",
    description: "Instagram-first creator package with story or reel optionality.",
    deliverables: ["1 Reel", "3 Stories", "1 caption draft"],
    rightsAssumptions: ["Organic repost can be listed if approved"],
    costComponents: ["Creator fee", "Story usage", "Producer oversight", "Formatting"],
    exclusions: ["Paid usage", "Whitelisting", "Raw footage delivery", "Exclusivity"],
    riskChecks: ["Confirm handle usage", "Confirm story save or highlight rights"],
  },
  {
    name: "UGC Batch",
    description: "Batch content with no automatic paid usage grant.",
    deliverables: ["5 UGC videos", "10 raw content clips", "Caption options"],
    rightsAssumptions: ["Brand organic usage only unless priced"],
    costComponents: ["UGC fee", "Batch edit", "Captioning", "Raw clip pulls"],
    exclusions: ["Paid usage", "Creator handle usage", "Exclusivity", "Perpetual rights"],
    riskChecks: ["Price raw clips", "Confirm revision rounds"],
  },
  {
    name: "YouTube Integration",
    description: "Longer creator integration with stronger approval gates.",
    deliverables: ["1 integration", "1 pinned comment", "1 metrics report"],
    rightsAssumptions: ["Organic channel posting"],
    costComponents: ["Creator fee", "Script review", "Legal review", "Usage extension option"],
    exclusions: ["Paid cutdowns", "Whitelisting", "Raw footage", "Category exclusivity"],
    riskChecks: ["Confirm claim language", "Confirm takedown terms"],
  },
  {
    name: "Athlete Partnership",
    description: "Personality-led package with approval, conduct, and category checks.",
    deliverables: ["1 hero post", "2 story frames", "1 still usage option"],
    rightsAssumptions: ["Limited organic usage"],
    costComponents: ["Talent fee", "Usage option", "Approval management", "Contract review"],
    exclusions: ["Exclusivity", "Paid social", "Broadcast", "Perpetual rights"],
    riskChecks: ["Check category conflicts", "Confirm morality clause"],
  },
  {
    name: "Event Coverage Creator",
    description: "Creator captures live event moments with fast posting needs.",
    deliverables: ["Same-day stories", "1 recap Reel", "Raw selects"],
    rightsAssumptions: ["Event organic coverage"],
    costComponents: ["Creator day fee", "Travel", "Same-day edit", "Producer oversight"],
    exclusions: ["Paid usage", "Raw footage buyout", "Competitor exclusivity"],
    riskChecks: ["Confirm call time", "Confirm posting windows", "Confirm event access"],
  },
  {
    name: "Product Demo Creator",
    description: "Creator demo built around claims, features, and usage proof.",
    deliverables: ["1 demo video", "3 hook variants", "Caption copy"],
    rightsAssumptions: ["Organic repost only"],
    costComponents: ["Creator fee", "Product handling", "Claim review", "Edit support"],
    exclusions: ["Paid usage", "Raw footage", "Exclusivity"],
    riskChecks: ["Validate claims", "Confirm product shipment timing"],
  },
  {
    name: "Testimonial Creator",
    description: "Credibility-led creator testimonial with stricter claim review.",
    deliverables: ["1 testimonial video", "1 still pull", "1 caption"],
    rightsAssumptions: ["Limited campaign use"],
    costComponents: ["Creator fee", "Legal review", "Edit", "Captioning"],
    exclusions: ["Perpetual rights", "Paid social", "Whitelisting"],
    riskChecks: ["Confirm truthful experience", "Confirm disclosure"],
  },
  {
    name: "Lifestyle Photography Creator",
    description: "Creator-led stills package for organic campaign use.",
    deliverables: ["20 stills", "5 selects retouched", "Usage list"],
    rightsAssumptions: ["Organic social and website if approved"],
    costComponents: ["Creator fee", "Photography", "Retouching", "Usage right"],
    exclusions: ["Paid media", "Raw files", "Exclusivity"],
    riskChecks: ["Confirm image usage", "Confirm file delivery terms"],
  },
];

export const PRODUCTION_TEMPLATES: BudgetTemplate[] = [
  {
    name: "One-Day Studio Shoot",
    description: "Controlled one-day studio production with standard wrap.",
    deliverables: ["Hero video", "Social cutdowns", "Stills selects"],
    rightsAssumptions: ["Project rights defined in production agreement"],
    costComponents: ["Producer", "Director", "Crew day", "Studio", "Equipment", "Post"],
    exclusions: ["Talent buyouts", "Music license extensions", "Media spend"],
    riskChecks: ["Confirm overtime", "Confirm studio hard-out", "Confirm insurance"],
  },
  {
    name: "Two-Day Location Shoot",
    description: "Location shoot with additional logistics and contingency needs.",
    deliverables: ["Hero video", "Social versions", "Raw content clips"],
    rightsAssumptions: ["Location and talent releases required"],
    costComponents: ["Crew", "Location", "Permits", "Equipment", "Travel", "Post"],
    exclusions: ["Additional location days", "Weather hold", "Reshoot"],
    riskChecks: ["Confirm permits", "Confirm weather cover", "Confirm parking"],
  },
  {
    name: "Remote Creator Shoot",
    description: "Creator self-capture with remote production oversight.",
    deliverables: ["Creator video", "Raw phone clips", "Caption"],
    rightsAssumptions: ["Creator usage terms separate from production fee"],
    costComponents: ["Creator fee", "Remote producer", "Edit", "Asset transfer"],
    exclusions: ["Paid media", "Whitelisting", "Raw footage buyout"],
    riskChecks: ["Confirm tech spec", "Confirm usage", "Confirm upload deadline"],
  },
  {
    name: "Product Demo Shoot",
    description: "Feature-led product production with claim review.",
    deliverables: ["Demo video", "Feature cutdowns", "Still pulls"],
    rightsAssumptions: ["Brand-owned product assets only"],
    costComponents: ["Producer", "DP", "Art", "Edit", "Claim review"],
    exclusions: ["New product claims", "Additional SKUs", "Rush revisions"],
    riskChecks: ["Confirm claim substantiation", "Confirm product quantities"],
  },
  {
    name: "Social Cutdown Package",
    description: "Post-heavy package for turning master assets into platform versions.",
    deliverables: ["6 paid social variants", "3 organic edits", "Caption files"],
    rightsAssumptions: ["Depends on source footage rights"],
    costComponents: ["Editor", "Producer review", "Captions", "Sound mix", "Versioning"],
    exclusions: ["New footage", "Extended usage", "Music relicensing"],
    riskChecks: ["Confirm source rights", "Confirm aspect ratios", "Confirm platform list"],
  },
  {
    name: "Paid Media Versioning Package",
    description: "Ad versioning with explicit paid usage and delivery checks.",
    deliverables: ["Paid social variants", "Hook tests", "CTA versions"],
    rightsAssumptions: ["Paid usage must be explicitly priced"],
    costComponents: ["Editor", "Motion graphics", "Captions", "Paid usage clearance"],
    exclusions: ["Media spend", "Whitelisting", "Creator handle usage"],
    riskChecks: ["Price paid usage", "Check platform restrictions", "Confirm campaign dates"],
  },
];
