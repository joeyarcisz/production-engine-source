import { z } from "zod";
import { zodMessage } from "./zod-message";

export const WORKSPACE_EDITABLE_FIELDS = [
  "companyName",
  "legalName",
  "logoUrl",
  "primaryColor",
  "homeMarket",
  "ianaTimezone",
  "currency",
  "documentNumberPrefix",
  "replyToEmail",
  "bccEmail",
  "mailingAddress",
  "showPoweredByOnPublicPages",
] as const;

export type WorkspaceSettingsField =
  (typeof WORKSPACE_EDITABLE_FIELDS)[number];

export const WORKSPACE_FIELD_LABELS: Record<WorkspaceSettingsField, string> = {
  companyName: "Company name",
  legalName: "Legal name",
  logoUrl: "Company logo",
  primaryColor: "Primary color",
  homeMarket: "Home market",
  ianaTimezone: "IANA timezone",
  currency: "Currency",
  documentNumberPrefix: "Document prefix",
  replyToEmail: "Reply-to email",
  bccEmail: "BCC email",
  mailingAddress: "Mailing address",
  showPoweredByOnPublicPages: "Public document attribution",
};

export const WORKSPACE_FIELD_IMPACTS: Record<WorkspaceSettingsField, string> = {
  companyName: "App shell and supported document headers.",
  legalName: "Estimate email signature.",
  logoUrl: "App shell and supported document headers.",
  primaryColor: "App accent and supported document header rule.",
  homeMarket: "Estimate assumptions and location prioritization.",
  ianaTimezone: "App dates, schedule sync, and weather lookup.",
  currency: "Default currency on new client invoices.",
  documentNumberPrefix: "New estimate and invoice numbers.",
  replyToEmail: "Reply routing on supported outbound email.",
  bccEmail: "Workspace copies on supported outbound email.",
  mailingAddress:
    "Printed in the footer of bulk email. Required before emailing blog subscribers.",
  showPoweredByOnPublicPages:
    "Platform credit on supported public call sheets, schedules, and shot lists.",
};

const requiredTrimmedString = (label: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required.`)
    .max(max, `${label} must be ${max} characters or fewer.`);

const nullableTrimmedString = (label: string, max: number) =>
  z
    .union([z.string(), z.null()])
    .transform((value) => {
      const trimmed = value?.trim() ?? "";
      return trimmed || null;
    })
    .pipe(
      z
        .string()
        .max(max, `${label} must be ${max} characters or fewer.`)
        .nullable(),
    );

const nullableEmail = (label: string) =>
  z
    .union([z.string(), z.null()])
    .transform((value) => {
      const trimmed = value?.trim().toLowerCase() ?? "";
      return trimmed || null;
    })
    .pipe(
      z
        .string()
        .email(`${label} must be a valid email address.`)
        .max(320, `${label} must be 320 characters or fewer.`)
        .nullable(),
    );

function isValidIanaTimezone(value: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format();
    return value.includes("/") || value === "UTC";
  } catch {
    return false;
  }
}

function isSupportedCurrency(value: string) {
  if (!/^[A-Z]{3}$/.test(value)) return false;
  const supportedValuesOf = (
    Intl as typeof Intl & {
      supportedValuesOf?: (key: "currency") => string[];
    }
  ).supportedValuesOf;
  if (supportedValuesOf) return supportedValuesOf("currency").includes(value);
  try {
    new Intl.NumberFormat("en-US", { style: "currency", currency: value });
    return true;
  } catch {
    return false;
  }
}

function isSafeHttpsUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

const workspaceSettingsShape = {
  companyName: requiredTrimmedString("Company name", 160),
  legalName: nullableTrimmedString("Legal name", 200),
  logoUrl: z
    .union([z.string(), z.null()])
    .transform((value) => {
      const trimmed = value?.trim() ?? "";
      return trimmed || null;
    })
    .pipe(
      z
        .string()
        .url("Company logo must be a valid URL.")
        .refine(
          isSafeHttpsUrl,
          "Company logo must use HTTPS without embedded credentials.",
        )
        .nullable(),
    ),
  primaryColor: z
    .union([z.string(), z.null()])
    .transform((value) => {
      const trimmed = value?.trim().toLowerCase() ?? "";
      return trimmed || null;
    })
    .pipe(
      z
        .string()
        .regex(
          /^#[0-9a-f]{6}$/,
          "Primary color must be a six-digit hex color such as #334455.",
        )
        .nullable(),
    ),
  homeMarket: requiredTrimmedString("Home market", 120),
  ianaTimezone: requiredTrimmedString("IANA timezone", 100).refine(
    isValidIanaTimezone,
    "IANA timezone must use a valid region/city value.",
  ),
  currency: z
    .string()
    .trim()
    .transform((value) => value.toUpperCase())
    .pipe(
      z
        .string()
        .length(3, "Currency must be a three-letter ISO code.")
        .refine(
          isSupportedCurrency,
          "Currency must be a supported three-letter ISO code.",
        ),
    ),
  documentNumberPrefix: requiredTrimmedString("Document prefix", 20),
  replyToEmail: nullableEmail("Reply-to email"),
  bccEmail: nullableEmail("BCC email"),
  // Free text, deliberately. A postal address is not a shape this code can
  // validate across countries, and the only thing that matters is that a real
  // one gets printed. See lib/blog-subscription.ts.
  mailingAddress: nullableTrimmedString("Mailing address", 300),
  showPoweredByOnPublicPages: z.boolean(),
};

export const workspaceSettingsValuesSchema = z
  .object(workspaceSettingsShape)
  .strict();

export const workspaceSettingsPatchSchema = z
  .object({
    ...workspaceSettingsShape,
    version: z
      .string()
      .datetime({ offset: true, message: "Workspace version is invalid." }),
  })
  .strict();

export type WorkspaceSettingsValues = z.input<
  typeof workspaceSettingsValuesSchema
>;
export type CanonicalWorkspaceSettingsValues = z.output<
  typeof workspaceSettingsValuesSchema
>;
export type WorkspaceSettingsPatch = z.output<
  typeof workspaceSettingsPatchSchema
>;

export type WorkspaceLastChange = {
  changedAt: string;
  actorName: string;
  actorEmail: string;
  changedFields: WorkspaceSettingsField[];
};

export type WorkspaceSettingsDTO = CanonicalWorkspaceSettingsValues & {
  version: string;
  writable: boolean;
  readOnlyReason: string | null;
  lastChange: WorkspaceLastChange | null;
};

export function workspaceLastChangeFromActivity(activity: {
  metadata: unknown;
  createdAt: Date | string;
} | null): WorkspaceLastChange | null {
  if (
    !activity?.metadata ||
    typeof activity.metadata !== "object" ||
    Array.isArray(activity.metadata)
  ) {
    return null;
  }
  const metadata = activity.metadata as Record<string, unknown>;
  const changedFields = Array.isArray(metadata.changedFields)
    ? metadata.changedFields.filter(
        (field): field is WorkspaceSettingsField =>
          typeof field === "string" &&
          WORKSPACE_EDITABLE_FIELDS.includes(field as WorkspaceSettingsField),
      )
    : [];
  const actorEmail =
    typeof metadata.actorEmail === "string" ? metadata.actorEmail : "Unknown";
  const actorName =
    typeof metadata.actorName === "string" ? metadata.actorName : actorEmail;
  return {
    changedAt:
      activity.createdAt instanceof Date
        ? activity.createdAt.toISOString()
        : new Date(activity.createdAt).toISOString(),
    actorName,
    actorEmail,
    changedFields,
  };
}

type WorkspaceSettingsSource = CanonicalWorkspaceSettingsValues & {
  updatedAt: Date | string;
};

export function toWorkspaceSettingsDTO(
  source: WorkspaceSettingsSource,
  options: {
    writable: boolean;
    readOnlyReason?: string | null;
    lastChange?: WorkspaceLastChange | null;
  },
): WorkspaceSettingsDTO {
  const storedValues = Object.fromEntries(
    WORKSPACE_EDITABLE_FIELDS.map((field) => [field, source[field]]),
  ) as Record<WorkspaceSettingsField, unknown>;
  if (
    typeof storedValues.primaryColor === "string" &&
    /^#[0-9a-fA-F]{3}$/.test(storedValues.primaryColor)
  ) {
    const [, red, green, blue] = storedValues.primaryColor;
    storedValues.primaryColor = `#${red}${red}${green}${green}${blue}${blue}`;
  }
  if (
    typeof storedValues.logoUrl === "string" &&
    !isSafeHttpsUrl(storedValues.logoUrl.trim())
  ) {
    storedValues.logoUrl = null;
  }
  const values = workspaceSettingsValuesSchema.parse(storedValues);
  return {
    ...values,
    version:
      source.updatedAt instanceof Date
        ? source.updatedAt.toISOString()
        : new Date(source.updatedAt).toISOString(),
    writable: options.writable,
    readOnlyReason: options.readOnlyReason ?? null,
    lastChange: options.lastChange ?? null,
  };
}

export type WorkspaceFieldErrors = Partial<
  Record<WorkspaceSettingsField, string>
>;

export function validateWorkspaceSettings(values: WorkspaceSettingsValues):
  | {
      success: true;
      data: CanonicalWorkspaceSettingsValues;
      fieldErrors: WorkspaceFieldErrors;
    }
  | {
      success: false;
      fieldErrors: WorkspaceFieldErrors;
      formError: string;
    } {
  const result = workspaceSettingsValuesSchema.safeParse(values);
  if (result.success) {
    return { success: true, data: result.data, fieldErrors: {} };
  }

  const fieldErrors: WorkspaceFieldErrors = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0];
    if (
      typeof field === "string" &&
      WORKSPACE_EDITABLE_FIELDS.includes(field as WorkspaceSettingsField) &&
      !fieldErrors[field as WorkspaceSettingsField]
    ) {
      fieldErrors[field as WorkspaceSettingsField] = issue.message;
    }
  }
  return {
    success: false,
    fieldErrors,
    formError: zodMessage(result.error, "Review the highlighted fields."),
  };
}

function canonicalForComparison(values: WorkspaceSettingsValues) {
  const nullable = (value: string | null) => value?.trim() || null;
  const nullableLower = (value: string | null) =>
    value?.trim().toLowerCase() || null;
  return {
    companyName: values.companyName.trim(),
    legalName: nullable(values.legalName),
    logoUrl: nullable(values.logoUrl),
    primaryColor: nullableLower(values.primaryColor),
    homeMarket: values.homeMarket.trim(),
    ianaTimezone: values.ianaTimezone.trim(),
    currency: values.currency.trim().toUpperCase(),
    documentNumberPrefix: values.documentNumberPrefix.trim(),
    replyToEmail: nullableLower(values.replyToEmail),
    bccEmail: nullableLower(values.bccEmail),
    // Trimmed, not lowercased: this one is printed verbatim.
    mailingAddress: nullable(values.mailingAddress),
    showPoweredByOnPublicPages: values.showPoweredByOnPublicPages,
  } satisfies CanonicalWorkspaceSettingsValues;
}

export function diffWorkspaceSettings(
  saved: WorkspaceSettingsValues,
  current: WorkspaceSettingsValues,
): WorkspaceSettingsField[] {
  const savedCanonical = canonicalForComparison(saved);
  const currentCanonical = canonicalForComparison(current);
  return WORKSPACE_EDITABLE_FIELDS.filter(
    (field) => savedCanonical[field] !== currentCanonical[field],
  );
}

export function workspaceSettingsValuesFromPatch(
  patch: WorkspaceSettingsPatch,
): CanonicalWorkspaceSettingsValues {
  return Object.fromEntries(
    WORKSPACE_EDITABLE_FIELDS.map((field) => [field, patch[field]]),
  ) as CanonicalWorkspaceSettingsValues;
}
