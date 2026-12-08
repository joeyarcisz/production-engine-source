type ScopeBriefContextInput = {
  title: string;
  rawText: string;
  market?: string | null;
  projectType?: string | null;
  projectTypeHint?: string | null;
  intakeStage?: string | null;
  clientName?: string | null;
  agency?: string | null;
  primaryContactName?: string | null;
  primaryContactEmail?: string | null;
  primaryContactPhone?: string | null;
  proposalDueDate?: Date | string | null;
  targetStartDate?: Date | string | null;
  targetEndDate?: Date | string | null;
  deliveryDeadline?: Date | string | null;
  scheduleFlexibility?: string | null;
  budgetHint?: number | null;
  budgetKnown?: boolean | null;
  budgetRangeMin?: number | null;
  budgetRangeMax?: number | null;
};

function cleanEnum(value: string | null | undefined) {
  return value ? value.replace(/_/g, " ") : null;
}

function money(value: number | null | undefined) {
  if (value == null) return null;
  return `$${value.toLocaleString("en-US")}`;
}

function dateOnly(value: Date | string | null | undefined) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

function addLine(lines: string[], label: string, value: string | number | null | undefined) {
  if (value === null || value === undefined || value === "") return;
  lines.push(`${label}: ${value}`);
}

function budgetLine(brief: ScopeBriefContextInput) {
  if (brief.budgetRangeMin != null || brief.budgetRangeMax != null) {
    const low = money(brief.budgetRangeMin) ?? "?";
    const high = money(brief.budgetRangeMax) ?? "?";
    return `${low} to ${high}`;
  }
  if (brief.budgetHint != null) return money(brief.budgetHint);
  if (brief.budgetKnown === false) return "not shared";
  return null;
}

export function hasHardBudgetCeilingText(text: string | null | undefined): boolean {
  return /\b(hard cap|budget cap|capped budget|budget ceiling|do not exceed|not exceed|max budget|maximum budget|ceiling)\b/i.test(
    text ?? "",
  );
}

export function buildScopeBriefContext(brief: ScopeBriefContextInput) {
  const lines = ["INTAKE STRUCTURED FIELDS"];
  addLine(lines, "Title", brief.title);
  addLine(lines, "Market", brief.market);
  addLine(lines, "Project type", cleanEnum(brief.projectType) ?? cleanEnum(brief.projectTypeHint));
  addLine(lines, "Intake stage", cleanEnum(brief.intakeStage));
  addLine(lines, "Client", brief.clientName);
  addLine(lines, "Agency", brief.agency);
  addLine(lines, "Primary contact", brief.primaryContactName);
  addLine(lines, "Primary contact email", brief.primaryContactEmail);
  addLine(lines, "Primary contact phone", brief.primaryContactPhone);
  addLine(lines, "Budget signal", budgetLine(brief));
  if (brief.budgetRangeMax != null && hasHardBudgetCeilingText(brief.rawText)) {
    addLine(
      lines,
      "Budget constraint",
      `hard ceiling / do not exceed ${money(brief.budgetRangeMax)}`,
    );
  }
  addLine(lines, "Proposal due", dateOnly(brief.proposalDueDate));
  addLine(lines, "Target start date", dateOnly(brief.targetStartDate));
  addLine(lines, "Target end date", dateOnly(brief.targetEndDate));
  addLine(lines, "Delivery deadline", dateOnly(brief.deliveryDeadline));
  addLine(lines, "Schedule flexibility", cleanEnum(brief.scheduleFlexibility));

  return [
    lines.join("\n"),
    "",
    "RAW CLIENT BRIEF",
    brief.rawText,
  ].join("\n");
}

export function buildScopeBriefRagQuery(
  brief: ScopeBriefContextInput,
  userTextOrInstruction = "",
) {
  return [buildScopeBriefContext(brief), userTextOrInstruction]
    .filter((part) => part.trim().length > 0)
    .join("\n\n");
}
