export const BILLING_SCHEDULE_VERSION = 1 as const;
export const MAX_BILLING_MILESTONES = 10;

export type BillingMilestone = {
  key: string;
  label: string;
  percentBps: number;
  dueOffsetDays: number;
};

export type BillingSchedule = {
  version: typeof BILLING_SCHEDULE_VERSION;
  milestones: BillingMilestone[];
};

export type AllocatedBillingMilestone = BillingMilestone & {
  amountCents: number;
  sortOrder: number;
};

export type IssuedBillingMilestoneEvidence = {
  billingMilestoneKey: string | null;
  subtotalCents: number;
};

export class BillingScheduleError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "BillingScheduleError";
    this.code = code;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function rejectUnknownKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
  label: string,
) {
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unknown.length) {
    throw new BillingScheduleError(
      "unknown_field",
      `${label} contains unsupported field${unknown.length === 1 ? "" : "s"}: ${unknown.join(", ")}`,
    );
  }
}

/** Parse the only accepted persisted schedule shape. No legacy percent blobs. */
export function parseBillingSchedule(value: unknown): BillingSchedule {
  if (!isRecord(value)) {
    throw new BillingScheduleError("invalid_schedule", "Billing schedule must be an object.");
  }
  rejectUnknownKeys(value, ["version", "milestones"], "Billing schedule");
  if (value.version !== BILLING_SCHEDULE_VERSION) {
    throw new BillingScheduleError(
      "unsupported_version",
      `Billing schedule version must be ${BILLING_SCHEDULE_VERSION}.`,
    );
  }
  if (!Array.isArray(value.milestones)) {
    throw new BillingScheduleError("invalid_milestones", "Billing milestones must be an array.");
  }
  if (value.milestones.length < 1 || value.milestones.length > MAX_BILLING_MILESTONES) {
    throw new BillingScheduleError(
      "milestone_count",
      `Billing schedule must contain 1 to ${MAX_BILLING_MILESTONES} milestones.`,
    );
  }

  const seen = new Set<string>();
  const milestones = value.milestones.map((raw, index): BillingMilestone => {
    if (!isRecord(raw)) {
      throw new BillingScheduleError("invalid_milestone", `Milestone ${index + 1} must be an object.`);
    }
    rejectUnknownKeys(raw, ["key", "label", "percentBps", "dueOffsetDays"], `Milestone ${index + 1}`);
    const key = typeof raw.key === "string" ? raw.key.trim() : "";
    const label = typeof raw.label === "string" ? raw.label.trim() : "";
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(key)) {
      throw new BillingScheduleError(
        "invalid_key",
        `Milestone ${index + 1} needs a stable 1-64 character key.`,
      );
    }
    if (seen.has(key)) {
      throw new BillingScheduleError("duplicate_key", `Milestone key "${key}" is duplicated.`);
    }
    seen.add(key);
    if (!label || label.length > 160) {
      throw new BillingScheduleError(
        "invalid_label",
        `Milestone ${index + 1} needs a label of 1 to 160 characters.`,
      );
    }
    if (!Number.isInteger(raw.percentBps) || Number(raw.percentBps) <= 0 || Number(raw.percentBps) > 10_000) {
      throw new BillingScheduleError(
        "invalid_percent",
        `Milestone ${index + 1} percentBps must be a positive integer no greater than 10000.`,
      );
    }
    if (!Number.isInteger(raw.dueOffsetDays) || Number(raw.dueOffsetDays) < 0) {
      throw new BillingScheduleError(
        "invalid_due_offset",
        `Milestone ${index + 1} dueOffsetDays must be a non-negative integer.`,
      );
    }
    return {
      key,
      label,
      percentBps: Number(raw.percentBps),
      dueOffsetDays: Number(raw.dueOffsetDays),
    };
  });

  const totalBps = milestones.reduce((sum, milestone) => sum + milestone.percentBps, 0);
  if (totalBps !== 10_000) {
    throw new BillingScheduleError(
      "percent_total",
      `Billing milestone percentages must total exactly 10000 basis points; received ${totalBps}.`,
    );
  }
  return { version: BILLING_SCHEDULE_VERSION, milestones };
}

/**
 * Allocate the accepted pre-tax base. Earlier milestones use integer floor;
 * the last receives every remaining cent, so the persisted invoice subtotals
 * always equal the accepted contract value exactly.
 */
export function allocateBillingSchedule(
  scheduleInput: unknown,
  acceptedBaseCents: number,
): AllocatedBillingMilestone[] {
  if (!Number.isSafeInteger(acceptedBaseCents) || acceptedBaseCents <= 0) {
    throw new BillingScheduleError(
      "invalid_base",
      "Accepted billing base must be a positive integer number of cents.",
    );
  }
  const schedule = parseBillingSchedule(scheduleInput);
  let allocated = 0;
  const rows = schedule.milestones.map((milestone, sortOrder) => {
    const amountCents =
      sortOrder === schedule.milestones.length - 1
        ? acceptedBaseCents - allocated
        : Math.floor((acceptedBaseCents * milestone.percentBps) / 10_000);
    allocated += amountCents;
    return { ...milestone, amountCents, sortOrder };
  });
  if (rows.some((row) => row.amountCents <= 0)) {
    throw new BillingScheduleError(
      "zero_milestone",
      "Accepted billing base is too small for every milestone to receive at least one cent.",
    );
  }
  return rows;
}

/**
 * Once a milestone has a non-void invoice, its persisted commercial terms are
 * immutable. The stored schedule must first reconcile to the invoice so a
 * damaged or legacy blob cannot be treated as evidence for a rewrite.
 */
export function assertIssuedBillingMilestonesPreserved({
  storedSchedule,
  nextSchedule,
  acceptedBaseCents,
  issuedMilestones,
}: {
  storedSchedule: unknown;
  nextSchedule: unknown;
  acceptedBaseCents: number;
  issuedMilestones: readonly IssuedBillingMilestoneEvidence[];
}): void {
  let storedAllocation: AllocatedBillingMilestone[];
  try {
    storedAllocation = allocateBillingSchedule(
      storedSchedule,
      acceptedBaseCents,
    );
  } catch {
    throw new BillingScheduleError(
      "issued_milestone_unproven",
      "The stored billing schedule cannot prove the exact terms of every already-invoiced milestone.",
    );
  }

  const storedByKey = new Map(
    storedAllocation.map((milestone) => [milestone.key, milestone]),
  );
  for (const invoice of issuedMilestones) {
    const stored = invoice.billingMilestoneKey
      ? storedByKey.get(invoice.billingMilestoneKey)
      : undefined;
    if (!stored || stored.amountCents !== invoice.subtotalCents) {
      throw new BillingScheduleError(
        "issued_milestone_unproven",
        "The stored billing schedule cannot prove the exact terms of every already-invoiced milestone.",
      );
    }
  }

  const nextByKey = new Map(
    allocateBillingSchedule(nextSchedule, acceptedBaseCents).map(
      (milestone) => [milestone.key, milestone],
    ),
  );
  for (const invoice of issuedMilestones) {
    const stored = storedByKey.get(invoice.billingMilestoneKey as string);
    const next = nextByKey.get(invoice.billingMilestoneKey as string);
    if (
      !stored ||
      !next ||
      next.key !== stored.key ||
      next.label !== stored.label ||
      next.dueOffsetDays !== stored.dueOffsetDays ||
      next.percentBps !== stored.percentBps ||
      next.amountCents !== stored.amountCents ||
      next.amountCents !== invoice.subtotalCents
    ) {
      throw new BillingScheduleError(
        "issued_milestone_changed",
        "The key, label, due-date offset, percentage, or allocated subtotal of an already-invoiced milestone cannot change; adjust only uninvoiced milestones.",
      );
    }
  }
}

export function findAllocatedMilestone(
  scheduleInput: unknown,
  acceptedBaseCents: number,
  milestoneKey: string,
): AllocatedBillingMilestone {
  const milestone = allocateBillingSchedule(scheduleInput, acceptedBaseCents).find(
    (row) => row.key === milestoneKey,
  );
  if (!milestone) {
    throw new BillingScheduleError("milestone_not_found", `Billing milestone "${milestoneKey}" was not found.`);
  }
  return milestone;
}

function zonedParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const number = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    year: number("year"),
    month: number("month"),
    day: number("day"),
    hour: number("hour"),
    minute: number("minute"),
    second: number("second"),
  };
}

/** Due date at noon in the tenant's wall-clock zone, safe across DST. */
export function addTenantLocalDays(
  from: Date,
  offsetDays: number,
  timeZone: string,
): Date {
  if (!Number.isInteger(offsetDays) || offsetDays < 0) {
    throw new BillingScheduleError(
      "invalid_due_offset",
      "Due-date offset must be a non-negative integer.",
    );
  }
  const local = zonedParts(from, timeZone);
  const targetCalendar = new Date(
    Date.UTC(local.year, local.month - 1, local.day + offsetDays, 12, 0, 0),
  );
  const target = {
    year: targetCalendar.getUTCFullYear(),
    month: targetCalendar.getUTCMonth() + 1,
    day: targetCalendar.getUTCDate(),
    hour: 12,
    minute: 0,
    second: 0,
  };
  const targetAsUtc = Date.UTC(
    target.year,
    target.month - 1,
    target.day,
    target.hour,
    0,
    0,
  );
  let guess = targetAsUtc;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const actual = zonedParts(new Date(guess), timeZone);
    const actualAsUtc = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      actual.second,
    );
    guess += targetAsUtc - actualAsUtc;
  }
  return new Date(guess);
}
