import type {
  ScenarioEstimateRangeData,
  ScenarioEstimateRangeLineItem,
} from "@/lib/scenario-estimate-reconciliation";
import type { GlmEngagementPosture } from "@/lib/glm-engagement";

type GuardrailSeverity = "warning" | "review_required";

export type ProjectEngineEstimateGuardrailViolation = {
  id: string;
  severity: GuardrailSeverity;
  message: string;
  lineName?: string;
};

export type ProjectEngineEstimateGuardrailResult = {
  reviewRequired: boolean;
  sanitizedLineCount: number;
  violations: ProjectEngineEstimateGuardrailViolation[];
  sourceSignals: {
    explicitOwnerLabor: boolean;
    explicitDirectorDpCompression: boolean;
    explicitOwnerOperator: boolean;
    noNewCapture: boolean;
  };
};

type GuardrailInput = {
  estimateData: ScenarioEstimateRangeData;
  authoritativeSourceText: string;
  workingSourceText: string;
  scenarioLabel: string;
  /**
   * The tenant's role on the job. When "hired_vendor", the required-line ADD paths
   * (audio, safety, art department) and the interview-essentials warnings are
   * suppressed: on a hired-vendor job those crew and departments belong to the
   * company that hired the tenant, so the guardrails must not inject them into the
   * gear-plus-labor estimate.
   */
  glmEngagementPosture?: GlmEngagementPosture;
};

const DIRECTOR_DP_LINE_PATTERN =
  /\bdirector\s*(?:\/|\+|&|-|\band\b)\s*dp\b/i;
const OWNER_OPERATOR_PATTERN = /\bowner[-\s]?operator\b/i;
const EVENT_CONTEXT_PATTERN =
  /\b(event|conference|keynote|panel|session|summit|forum|town hall)\b/i;
const EVENT_ARCHIVE_PATTERN = /\barchive\b/i;
const EVENT_AUDIO_CONTEXT_PATTERN =
  /\b(live\s?stream|streaming|house audio|audio feed|sound support|backup recording|recorded conference|keynote|panel)\b/i;
const SAFETY_CONTEXT_PATTERN =
  /\b(safety|ppe|warehouse|factory|industrial|training video|active facility|active worksite)\b/i;
const ART_DEPARTMENT_CONTEXT_PATTERN =
  /\b(art department|set design|set build|prop styling|prop stylist|props|product styling|tabletop set)\b/i;
const PRODUCTION_FEE_NAME_PATTERN =
  /\b(production fee|producer fee|agency fee|management fee|markup)\b/i;
const PRODUCTION_LINE_CATEGORIES = new Set<ScenarioEstimateRangeLineItem["category"]>([
  "ABOVE_THE_LINE",
  "CREW",
  "LOCATION",
  "TRAVEL",
  "TALENT",
  "MATERIALS",
  "STUDIO",
  "ART_DEPARTMENT",
  "GEAR",
  "VEHICLE",
  "CATERING",
  "SAFETY",
  "INSURANCE",
  "PAYROLL",
]);

function isNegatedAssignmentContext(context: string): boolean {
  return /\b(do not|don't|not|never|avoid|forbidden|remove|separate|without|should not|must not|keep\b.{0,40}\bout)\b/i.test(
    context,
  );
}

function hasPositiveSourcePattern(text: string, patterns: RegExp[]): boolean {
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const index = match.index ?? 0;
      const context = text.slice(
        Math.max(0, index - 80),
        Math.min(text.length, index + match[0].length + 80),
      );
      if (!isNegatedAssignmentContext(context)) return true;
    }
  }
  return false;
}

function hasExplicitOwnerOperatorAssignment(text: string): boolean {
  return hasPositiveSourcePattern(text, [
    /\b(?:want|wants|request|requests|requested|select|selected|use|using|assign|assigned|book|booked|quote|quoted|approve|approved)\b.{0,80}\bowner[-\s]?operator\b/gi,
    /\bowner[-\s]?operator\b.{0,80}\b(?:package|role|setup|model|approach|selected|required|requested|approved|explicit)\b/gi,
    /\b(?:owner|founder|principal)\b.{0,80}\b(?:will|serves|assigned|covers|shoots?|directs?|dp|operates?|produces?|edits?)\b/gi,
  ]);
}

function hasExplicitDirectorDpCompression(text: string): boolean {
  return hasPositiveSourcePattern(text, [
    /\b(?:want|wants|request|requests|requested|select|selected|use|using|assign|assigned|book|booked|hire|hired|quote|quoted|as)\b.{0,80}\bdirector\s*\/\s*dp\b/gi,
    /\bdirector\s*\/\s*dp\b.{0,80}\b(?:package|role|setup|model|approach|selected|required|requested|approved|explicit|same person|one person|owner[-\s]?operator)\b/gi,
    /\b(?:same person|one person|single person|single operator|hybrid)\b.{0,90}\b(?:direct|director|dp|camera|shoot|operate)/gi,
    /\b(?:direct|director)\w*.{0,50}\b(?:also|while)\b.{0,50}\b(?:dp|shoot|operate|camera)/gi,
  ]);
}

function hasNoNewCaptureSignal(text: string): boolean {
  return /\b(no new (?:shoot|capture|filming|production)|post[-\s]?only|edit[-\s]?only|supplied footage|existing footage|client[-\s]?supplied footage)\b/i.test(
    text,
  );
}

function normalizeText(text: string): string {
  return text.replace(/\s{2,}/g, " ").trim();
}

function sanitizeInferredIdentityText(
  value: string | null,
  {
    allowOwnerOperator,
  }: {
    allowOwnerOperator: boolean;
  },
): string | null {
  if (!value) return value;
  let next = value;

  if (!allowOwnerOperator) {
    next = next.replace(/\s*\([^)]*\bowner[-\s]?operator\b[^)]*\)/gi, "");
    next = next.replace(/\bowner[-\s]?operator\b/gi, "role-based crew");
  }

  next = normalizeText(next)
    .replace(/\s+,/g, ",")
    .replace(/\(\s*\)/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return next.length ? next : null;
}

function appendUnique(values: string[], value: string): string[] {
  if (values.includes(value)) return values;
  return [...values, value];
}

function addViolation(
  violations: ProjectEngineEstimateGuardrailViolation[],
  violation: ProjectEngineEstimateGuardrailViolation,
): void {
  if (violations.some((existing) => existing.id === violation.id)) return;
  violations.push(violation);
}

function isProductionFeeLine(line: ScenarioEstimateRangeLineItem): boolean {
  return (
    line.category === "PRODUCTION_FEE" &&
    PRODUCTION_FEE_NAME_PATTERN.test(line.name) &&
    !/\b(contingency|reserve|insurance|payroll|range adjustment)\b/i.test(line.name)
  );
}

function hasProductionSoundLine(items: ScenarioEstimateRangeLineItem[]): boolean {
  return items.some((line) =>
    /\b(sound|audio|mixer|recordist|boom|house feed)\b/i.test(
      [line.name, line.department, line.notes ?? ""].join(" "),
    ),
  );
}

function hasLightingLine(items: ScenarioEstimateRangeLineItem[]): boolean {
  return items.some((line) =>
    /\b(gaffer|grip|electric|lighting|led|key light|interview light)\b/i.test(
      [line.name, line.department, line.notes ?? ""].join(" "),
    ),
  );
}

function isInterviewCapture(text: string): boolean {
  return (
    /\b(interview|testimonial|talking head|executive|founder)\b/i.test(text) &&
    /\b(shoot|capture|film|video|record|b[-\s]?roll|on[-\s]?site|location)\b/i.test(
      text,
    )
  );
}

function isEventCapture(text: string): boolean {
  return (
    EVENT_CONTEXT_PATTERN.test(text) &&
    /\b(capture|coverage|film|video|record|recap|archive|b[-\s]?roll)\b/i.test(
      text,
    )
  );
}

function hasEventContextLine(items: ScenarioEstimateRangeLineItem[]): boolean {
  return items.some((line) => EVENT_CONTEXT_PATTERN.test(line.name));
}

function hasArchiveContextLine(items: ScenarioEstimateRangeLineItem[]): boolean {
  return items.some(
    (line) =>
      line.category === "DELIVERABLES" && EVENT_ARCHIVE_PATTERN.test(line.name),
  );
}

function applyEventContextToLineItems({
  estimateData,
  sourceText,
}: {
  estimateData: ScenarioEstimateRangeData;
  sourceText: string;
}): number {
  if (!isEventCapture(sourceText)) return 0;

  const wantsArchiveContext = EVENT_ARCHIVE_PATTERN.test(sourceText);
  const needsEventContext = !hasEventContextLine(estimateData.lineItems);
  const needsArchiveContext =
    wantsArchiveContext && !hasArchiveContextLine(estimateData.lineItems);

  if (!needsEventContext && !needsArchiveContext) return 0;

  let changedLineCount = 0;
  let productionContextApplied = false;
  let postContextApplied = false;
  let archiveContextApplied = false;

  estimateData.lineItems = estimateData.lineItems.map((line) => {
    const next = { ...line };
    const originalName = next.name;

    if (
      needsEventContext &&
      !productionContextApplied &&
      next.category === "ABOVE_THE_LINE" &&
      /\bproducer\b/i.test(next.name)
    ) {
      next.name = next.name.replace(/\bproducer\b/i, "Event Producer");
      productionContextApplied = true;
    } else if (
      needsEventContext &&
      !productionContextApplied &&
      next.category === "CREW" &&
      /\b(dp|camera|operator)\b/i.test(next.name)
    ) {
      next.name = `Event ${next.name}`;
      productionContextApplied = true;
    }

    if (
      needsEventContext &&
      !postContextApplied &&
      next.category === "EDITORIAL" &&
      /\b(edit|editor|recap|select)\b/i.test(next.name)
    ) {
      next.name = EVENT_CONTEXT_PATTERN.test(next.name)
        ? next.name
        : `Event ${next.name}`;
      postContextApplied = true;
    }

    if (
      needsArchiveContext &&
      !archiveContextApplied &&
      next.category === "DELIVERABLES" &&
      /\b(export\w*|deliver\w*|format\w*|file|master|archive|select\w*|caption\w*)\b/i.test(
        next.name,
      )
    ) {
      next.name = EVENT_ARCHIVE_PATTERN.test(next.name)
        ? next.name
        : `Keynote / Panel Archive - ${next.name}`;
      archiveContextApplied = true;
    }

    if (next.name !== originalName) changedLineCount += 1;
    return next;
  });

  return changedLineCount;
}

function appendRequiredLineIfMissing({
  estimateData,
  missingPattern,
  line,
}: {
  estimateData: ScenarioEstimateRangeData;
  missingPattern: RegExp;
  line: ScenarioEstimateRangeLineItem;
}): number {
  if (
    estimateData.lineItems.some((item) =>
      missingPattern.test([item.name, item.department, item.notes ?? ""].join(" ")),
    )
  ) {
    return 0;
  }

  const guardedLine: ScenarioEstimateRangeLineItem = {
    ...line,
    rateBasis:
      line.rateBasis ?? "Deterministic scope guardrail baseline; producer must confirm",
    sourceClass: line.sourceClass ?? "estimator_assumption",
    confidence: line.confidence ?? "low",
  };
  estimateData.lineItems = [...estimateData.lineItems, guardedLine];
  estimateData.warnings = appendUnique(
    estimateData.warnings,
    `Estimator assumption: ${guardedLine.name} was added by a deterministic scope guardrail and requires producer confirmation.`,
  );
  return 1;
}

function appendRequiredLine({
  estimateData,
  line,
}: {
  estimateData: ScenarioEstimateRangeData;
  line: ScenarioEstimateRangeLineItem;
}): number {
  const guardedLine: ScenarioEstimateRangeLineItem = {
    ...line,
    rateBasis:
      line.rateBasis ?? "Deterministic scope guardrail baseline; producer must confirm",
    sourceClass: line.sourceClass ?? "estimator_assumption",
    confidence: line.confidence ?? "low",
  };
  estimateData.lineItems = [...estimateData.lineItems, guardedLine];
  estimateData.warnings = appendUnique(
    estimateData.warnings,
    `Estimator assumption: ${guardedLine.name} was added by a deterministic scope guardrail and requires producer confirmation.`,
  );
  return 1;
}

function applyRequiredCaptureCoverage({
  estimateData,
  sourceText,
  noNewCapture,
}: {
  estimateData: ScenarioEstimateRangeData;
  sourceText: string;
  noNewCapture: boolean;
}): number {
  if (noNewCapture) return 0;
  let addedLineCount = 0;

  if (
    isEventCapture(sourceText) &&
    EVENT_AUDIO_CONTEXT_PATTERN.test(sourceText) &&
    !hasProductionSoundLine(estimateData.lineItems)
  ) {
    addedLineCount += appendRequiredLineIfMissing({
      estimateData,
      missingPattern: /\b(sound|audio|mixer|recordist|house feed)\b/i,
      line: {
        name: "Audio Engineer / House Feed Patch",
        category: "CREW",
        department: "Audio",
        rateType: "FLAT",
        unitRate: 650,
        quantity: 1,
        days: 1,
        lineTotal: 650,
        notes:
          "Required audio coverage for livestream, house-feed, keynote, panel, or backup recording workflows.",
        markupPercent: 0,
        isOwnerLabor: false,
      },
    });
  }

  if (
    SAFETY_CONTEXT_PATTERN.test(sourceText) &&
    !estimateData.lineItems.some((line) => line.category === "SAFETY")
  ) {
    addedLineCount += appendRequiredLine({
      estimateData,
      line: {
        name: "Safety / PPE Coordination",
        category: "SAFETY",
        department: "Production",
        rateType: "FLAT",
        unitRate: 300,
        quantity: 1,
        days: 1,
        lineTotal: 300,
        notes:
          "Required for active warehouse, industrial, safety-training, or PPE-sensitive capture.",
        markupPercent: 0,
        isOwnerLabor: false,
      },
    });
  }

  return addedLineCount;
}

function applyArtDepartmentContext({
  estimateData,
  sourceText,
  noNewCapture,
}: {
  estimateData: ScenarioEstimateRangeData;
  sourceText: string;
  noNewCapture: boolean;
}): number {
  if (
    noNewCapture ||
    !ART_DEPARTMENT_CONTEXT_PATTERN.test(sourceText) ||
    estimateData.lineItems.some((line) => line.category === "ART_DEPARTMENT")
  ) {
    return 0;
  }

  let changedLineCount = 0;
  let recategorized = false;
  estimateData.lineItems = estimateData.lineItems.map((line) => {
    if (
      recategorized ||
      !/\b(prop stylist|props?|set design|set materials|product styling|tabletop set)\b/i.test(
        line.name,
      )
    ) {
      return line;
    }

    recategorized = true;
    changedLineCount += 1;
    return {
      ...line,
      category: "ART_DEPARTMENT",
      department: "Art Department",
    };
  });

  if (recategorized) return changedLineCount;

  return appendRequiredLineIfMissing({
    estimateData,
    missingPattern: /\b(art department|prop|set design|styling)\b/i,
    line: {
      name: "Art Department / Prop Styling",
      category: "ART_DEPARTMENT",
      department: "Art Department",
      rateType: "FLAT",
      unitRate: 650,
      quantity: 1,
      days: 1,
      lineTotal: 650,
      notes:
        "Required for briefs with set design, prop styling, product styling, or tabletop art direction.",
      markupPercent: 0,
      isOwnerLabor: false,
    },
  });
}

export function applyProjectEngineEstimateGuardrails({
  estimateData,
  authoritativeSourceText,
  workingSourceText,
  scenarioLabel,
  glmEngagementPosture,
}: GuardrailInput): ProjectEngineEstimateGuardrailResult {
  const isHiredVendor = glmEngagementPosture === "hired_vendor";
  const explicitDirectorDpCompression =
    hasExplicitDirectorDpCompression(authoritativeSourceText);
  const explicitOwnerOperator =
    hasExplicitOwnerOperatorAssignment(authoritativeSourceText);
  const explicitOwnerLabor = explicitOwnerOperator;
  const noNewCapture = hasNoNewCaptureSignal(workingSourceText);
  const violations: ProjectEngineEstimateGuardrailViolation[] = [];
  let sanitizedLineCount = 0;

  estimateData.lineItems = estimateData.lineItems.map((line) => {
    const originalName = line.name;
    const originalNotes = line.notes;
    const originalCategory = line.category;
    const originalDepartment = line.department;
    const next = { ...line };

    if (
      !explicitDirectorDpCompression &&
      DIRECTOR_DP_LINE_PATTERN.test(next.name)
    ) {
      next.name = "DP / Camera Operator";
      next.department = next.department || "Camera";
      next.isOwnerLabor = false;
      addViolation(violations, {
        id: "inferred_director_dp_role_compression",
        severity: "warning",
        lineName: originalName,
        message: `Estimate guardrail: Scenario ${scenarioLabel.toUpperCase()} removed an inferred Director/DP role-compression line because the authoritative source did not explicitly request one person to direct and DP.`,
      });
    }

    const hadInferredIdentity =
      !explicitOwnerLabor &&
      (next.isOwnerLabor === true ||
        (OWNER_OPERATOR_PATTERN.test(next.name) ||
          OWNER_OPERATOR_PATTERN.test(next.notes ?? "")));

    next.name =
      sanitizeInferredIdentityText(next.name, {
        allowOwnerOperator: explicitOwnerOperator,
      }) ?? next.name;
    next.notes = sanitizeInferredIdentityText(next.notes, {
      allowOwnerOperator: explicitOwnerOperator,
    });

    if (hadInferredIdentity) {
      next.isOwnerLabor = false;
      addViolation(violations, {
        id: "inferred_named_owner_labor",
        severity: "review_required",
        lineName: originalName,
        message:
          "Estimate guardrail: removed inferred principal labor treatment because the authoritative source did not explicitly assign the owner, founder, or principal. Producer review is required.",
      });
    }

    if (
      next.category === "INSURANCE" &&
      /\b(contingency|reserve|scope protection)\b/i.test(next.name)
    ) {
      next.category = "PRODUCTION_FEE";
      next.department = next.department || "Producer";
    }

    if (
      next.name !== originalName ||
      next.notes !== originalNotes ||
      next.category !== originalCategory ||
      next.department !== originalDepartment
    ) {
      sanitizedLineCount += 1;
    }

    return next;
  });
  sanitizedLineCount += applyEventContextToLineItems({
    estimateData,
    sourceText: workingSourceText,
  });
  sanitizedLineCount += applyRequiredCaptureCoverage({
    estimateData,
    sourceText: workingSourceText,
    // On a hired-vendor job the audio/safety coverage belongs to the hiring
    // production company, so suppress the ADD path just like a no-capture job.
    noNewCapture: noNewCapture || isHiredVendor,
  });
  sanitizedLineCount += applyArtDepartmentContext({
    estimateData,
    sourceText: workingSourceText,
    noNewCapture: noNewCapture || isHiredVendor,
  });

  estimateData.warnings = estimateData.warnings
    .map((warning) =>
      sanitizeInferredIdentityText(warning, {
        allowOwnerOperator: explicitOwnerOperator,
      }),
    )
    .filter((warning): warning is string => Boolean(warning));
  estimateData.assumptions = estimateData.assumptions
    .map((assumption) =>
      sanitizeInferredIdentityText(assumption, {
        allowOwnerOperator: explicitOwnerOperator,
      }),
    )
    .filter((assumption): assumption is string => Boolean(assumption));

  const productionFeeLines = estimateData.lineItems.filter(isProductionFeeLine);
  if (productionFeeLines.length > 1) {
    addViolation(violations, {
      id: "duplicate_production_fee_lines",
      severity: "review_required",
      message:
        "Estimate guardrail: multiple production-fee/markup lines were generated. Producer review is required to avoid double-charging fee.",
    });
  }

  if (noNewCapture) {
    const productionLines = estimateData.lineItems.filter((line) =>
      PRODUCTION_LINE_CATEGORIES.has(line.category),
    );
    if (productionLines.length > 0) {
      addViolation(violations, {
        id: "post_only_contains_production_lines",
        severity: "review_required",
        message:
          "Estimate guardrail: source language indicates no new capture, but the estimate includes production crew/gear/location/safety/payroll lines.",
      });
    }
  }

  const needsInterviewEssentials =
    !noNewCapture && !isHiredVendor && isInterviewCapture(workingSourceText);
  if (needsInterviewEssentials && !hasProductionSoundLine(estimateData.lineItems)) {
    addViolation(violations, {
      id: "interview_capture_missing_sound",
      severity: "warning",
      message:
        "Estimate guardrail: interview capture appears to be in scope, but no production sound line was found.",
    });
  }
  if (needsInterviewEssentials && !hasLightingLine(estimateData.lineItems)) {
    addViolation(violations, {
      id: "interview_capture_missing_lighting",
      severity: "warning",
      message:
        "Estimate guardrail: interview capture appears to be in scope, but no gaffer/lighting support line was found.",
    });
  }

  for (const violation of violations) {
    estimateData.warnings = appendUnique(estimateData.warnings, violation.message);
  }

  return {
    reviewRequired: violations.some(
      (violation) => violation.severity === "review_required",
    ),
    sanitizedLineCount,
    violations,
    sourceSignals: {
      explicitOwnerLabor,
      explicitDirectorDpCompression,
      explicitOwnerOperator,
      noNewCapture,
    },
  };
}
