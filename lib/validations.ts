/**
 * Shared write-path Zod schemas (GLM Admin clone, module 1).
 *
 * Donor request schemas are restored here as their modules land. The kept
 * blocks below are byte-identical to the donor except imports:
 * money field builders live in lib/money-fields.ts (PE lib/money.ts is the
 * pure integer-cents math module, gated by review:money).
 */
import { z } from "zod";
import {
  CatalogCategory,
  ContactStage,
  ProjectStatus,
  ProjectPhase,
  RateType,
} from "@prisma/client";
import {
  lenientRateField,
  positiveDaysField,
  positiveDollarsField,
  positiveQuantityField,
  rateCentsField,
} from "@/lib/money-fields";
import { adminDateInputSchema } from "@/lib/admin-date-input";
import { TAX_CLASSIFICATION_VALUES } from "@/lib/tax-classification";
import { normalizeEmail, normalizePhone } from "@/lib/contacts-dedup";
import { normalizeInstagramHandle } from "@/lib/crew-profile";
import {
  DONOR_OPPORTUNITY_STAGE_VALUES,
  PE_OPPORTUNITY_STAGE_VALUES,
} from "@/lib/people/opportunity-stage";

export { adminDateInputSchema, normalizeAdminDateInput } from "@/lib/admin-date-input";

const MAX_TEXT = 500;
const MAX_LONG_TEXT = 5000;

// Audit 2026-05-18 P2-1: email casing inconsistencies have us double-storing
// the same person under "Joe@x.com" and "joe@x.com". Normalize on the parse
// boundary: trim, lowercase, then format-check. Use everywhere new schemas
// in this PR reference email.
const normalizedEmailField = z
  .string()
  .trim()
  .toLowerCase()
  .email("Invalid email format")
  .max(MAX_TEXT);

const optionalText = z.string().trim().max(MAX_TEXT).optional().or(z.literal(""));

// Audit 2026-05-18 P2-3: phone fields previously accepted any string. The
// regex is intentionally permissive (digits, spaces, dashes, dots, parens,
// optional leading +) so US, international, and pasted-from-vCard formats
// all pass. Length 7-32 catches both extension-style and global formats.
const PHONE_REGEX = /^[+]?[\d\s().-]{7,32}$/;
const phoneField = z
  .string()
  .trim()
  .regex(PHONE_REGEX, "Invalid phone format")
  .max(MAX_TEXT);


// ── Crew Profile Form (public) ───────────────────────────
// Self-service crew intake at /crew-profile. Every field is optional, but at
// least one of email / phone / instagram must be present so the submission is
// matchable and identifiable. dayRate / kitFee arrive as dollars (the visitor
// types "750"); the route converts them to integer cents via dollarsToCents.
export const crewProfileSchema = z
  .object({
    name: optionalText,
    email: z.union([normalizedEmailField, z.literal("")]).optional(),
    phone: z.union([phoneField, z.literal("")]).optional(),
    instagram: optionalText,
    website: z
      .union([z.string().trim().max(2_000), z.literal("")])
      .optional(),
    // Lenient: a rate format ("$750/day") must never block a crew submission.
    dayRate: lenientRateField,
    kitFee: lenientRateField,
    gearNotes: z
      .string()
      .trim()
      .max(MAX_LONG_TEXT)
      .optional()
      .or(z.literal("")),
  })
  // Require at least one contact channel that actually NORMALIZES to something
  // usable. Checking the raw strings would let "@" alone or a pasted non-URL
  // pass the gate and then create an unreachable orphan Person while showing
  // the crew member a success page.
  .refine(
    (d) =>
      Boolean(
        normalizeEmail(d.email) ||
          normalizePhone(d.phone) ||
          normalizeInstagramHandle(d.instagram),
      ),
    {
      message: "Add at least one way to reach you: email, phone, or Instagram.",
      path: ["email"],
    },
  );

// ── Crew Directory Writes ────────────────────────────────
export const crewWriteSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(200).optional(),
  email: z
    .union([normalizedEmailField, z.literal("")])
    .optional()
    .nullable(),
  phone: z
    .union([phoneField, z.literal("")])
    .optional()
    .nullable(),
  role: z.string().trim().min(1, "Role is required").max(80).optional(),
  dayRate: z.number().min(0).max(1_000_000).optional().nullable(),
  kitFee: z.number().min(0).max(100_000).optional().nullable(),
  rating: z.number().int().min(1).max(5).optional().nullable(),
  notes: z.string().trim().max(MAX_LONG_TEXT).optional().nullable(),
  city: z.string().trim().max(MAX_TEXT).optional().nullable(),
  state: z.string().trim().max(MAX_TEXT).optional().nullable(),
  website: z.string().trim().max(MAX_TEXT).optional().nullable(),
  instagram: z.string().trim().max(MAX_TEXT).optional().nullable(),
  imdb: z.string().trim().max(MAX_TEXT).optional().nullable(),
  tags: z.string().trim().max(MAX_LONG_TEXT).optional().nullable(),
  // Directory-filter columns. The crew list filters on these three, so the
  // create/edit form has to be able to write them; before this they were only
  // ever populated by the bulk directory import.
  metroArea: z.string().trim().max(MAX_TEXT).optional().nullable(),
  canonicalDepartment: z.string().trim().max(MAX_TEXT).optional().nullable(),
  priorityTier: z.enum(["A", "B", "C", "D"]).optional().nullable(),
  w9OnFile: z.boolean().optional(),
  taxClassification: z.enum(TAX_CLASSIFICATION_VALUES).optional().nullable(),
  ndaOnFile: z.boolean().optional(),
  lastBooked: adminDateInputSchema.optional().nullable(),
  archived: z.boolean().optional(),
  isShared: z.boolean().optional(),
});


// ── People Domain: Create Person ─────────────────────────
function normalizeNameServer(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(/[​-‍﻿]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export const createPersonSchema = z
  .object({
    displayName: z
      .string()
      .min(1, "Display name is required")
      .max(200)
      .transform(normalizeNameServer)
      .refine((v) => v.length > 0, "Display name is required"),
    primaryEmail: z
      .union([normalizedEmailField, z.literal(""), z.null()])
      .optional(),
    phoneMobile: z
      .union([phoneField, z.literal(""), z.null()])
      .optional(),
    role: z.enum(["client", "crew", "talent", "cast"]),
    crewRole: z.string().trim().max(80).optional().nullable(),
  })
  .refine(
    (d) =>
      d.role !== "crew" ||
      (typeof d.crewRole === "string" && d.crewRole.trim().length > 0),
    { message: "crewRole is required when role is 'crew'.", path: ["crewRole"] },
  );


// ── CRM Contacts ─────────────────────────────────────────
// Audit 2026-05-18 P0-3 + P1-7: `stage as Prisma.ContactWhereInput["stage"]`
// is a compile-time lie. The DB enum is ContactStage; parsing through
// z.nativeEnum lets bad values 400 instead of slipping into a malformed query.
// P1-7: raw `body.email` previously hit Prisma without format validation.
export const contactStageFilterSchema = z.nativeEnum(ContactStage);

export const contactCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(200),
  company: z.string().trim().max(MAX_TEXT).optional().nullable(),
  email: z
    .union([normalizedEmailField, z.literal("")])
    .optional()
    .nullable(),
  phone: z
    .union([phoneField, z.literal("")])
    .optional()
    .nullable(),
  stage: z.nativeEnum(ContactStage).optional().default(ContactStage.lead),
  lastContact: adminDateInputSchema.optional().nullable(),
  nextAction: z.string().trim().max(MAX_LONG_TEXT).optional().nullable(),
  notes: z.string().trim().max(MAX_LONG_TEXT).optional().nullable(),
  sourceFiles: z.string().trim().max(MAX_LONG_TEXT).optional().nullable(),
  instagram: z.string().trim().max(MAX_TEXT).optional().nullable(),
  billingStreet: z.string().trim().max(MAX_TEXT).optional().nullable(),
  billingCity: z.string().trim().max(MAX_TEXT).optional().nullable(),
  billingState: z.string().trim().max(MAX_TEXT).optional().nullable(),
  billingZip: z.string().trim().max(MAX_TEXT).optional().nullable(),
});

// PATCH /api/people/contacts/[id] previously read body unvalidated. Same field
// shape as create, but all fields optional so partial updates pass through.
// .partial() preserves inner constraints (email format, phone regex, the
// date-only/full-ISO union), so a sent field still has to be well-formed.
export const updateContactSchema = contactCreateSchema.partial();

// ── CRM Opportunities (People clone) ─────────────────────
// Donor opportunityWriteSchema. PE seams: stage accepts the donor's nine
// lowercase pipeline values AND the PE five-value enum (the routes fold donor
// values onto the PE enum via lib/people/opportunity-stage); the estimated
// value fields stay donor DOLLARS here and convert to integer cents in the
// route write path (C2), exactly once.
const OPPORTUNITY_PRIORITY_VALUES = [
  "low",
  "medium",
  "high",
  "urgent",
] as const;

export const opportunityWriteSchema = z
  .object({
    title: z.string().trim().min(1, "Title is required").max(200).optional(),
    company: z.string().trim().max(MAX_TEXT).optional().nullable(),
    stage: z
      .enum([...DONOR_OPPORTUNITY_STAGE_VALUES, ...PE_OPPORTUNITY_STAGE_VALUES])
      .optional(),
    estimatedValueLow: z.coerce.number().min(0).max(100_000_000).optional().nullable(),
    estimatedValueHigh: z.coerce.number().min(0).max(100_000_000).optional().nullable(),
    lastTouch: adminDateInputSchema.optional().nullable(),
    nextAction: z.string().trim().max(MAX_LONG_TEXT).optional().nullable(),
    owner: z.string().trim().max(MAX_TEXT).optional().nullable(),
    priority: z
      .enum(OPPORTUNITY_PRIORITY_VALUES)
      .optional()
      .nullable(),
    notes: z.string().trim().max(MAX_LONG_TEXT).optional().nullable(),
    contactId: z.string().trim().max(64).optional().nullable(),
  })
  .refine(
    (d) =>
      d.estimatedValueLow == null ||
      d.estimatedValueHigh == null ||
      d.estimatedValueLow <= d.estimatedValueHigh,
    { message: "Low value must be less than or equal to High value" },
  );

// ── Estimate Line Items ──────────────────────────────────
export const estimateLineItemCreateSchema = z.object({
  catalogItemId: z.string().min(1).max(64).nullable().optional(),
  name: z.string().trim().min(1).max(200).optional(),
  category: z.nativeEnum(CatalogCategory).optional(),
  department: z.string().trim().max(120).nullable().optional(),
  rateType: z.nativeEnum(RateType).optional(),
  unitRate: rateCentsField.optional(),
  baseRate: rateCentsField.nullable().optional(),
  markupPercent: z.number().finite().min(0).max(1_000).nullable().optional(),
  isOwnerLabor: z.boolean().optional(),
  taxable: z.boolean().optional(),
  quantity: positiveQuantityField.optional(),
  days: positiveDaysField.optional(),
  sortOrder: z.number().int().min(0).max(9_999).optional(),
  notes: z.string().trim().max(2_000).nullable().optional(),
});

export const estimateLineItemUpdateSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  category: z.nativeEnum(CatalogCategory).optional(),
  department: z.string().trim().max(120).nullable().optional(),
  rateType: z.nativeEnum(RateType).optional(),
  unitRate: rateCentsField.optional(),
  baseRate: rateCentsField.nullable().optional(),
  markupPercent: z.number().finite().min(0).max(1_000).nullable().optional(),
  isOwnerLabor: z.boolean().optional(),
  taxable: z.boolean().optional(),
  quantity: positiveQuantityField.optional(),
  days: positiveDaysField.optional(),
  sortOrder: z.number().int().min(0).max(9_999).optional(),
  notes: z.string().trim().max(2_000).nullable().optional(),
});

// ── Helper ───────────────────────────────────────────────
export function formatZodError(error: z.core.$ZodError): string {
  return error.issues.map((e) => e.message).join(", ");
}

export const portalLoginSchema = z.object({
  email: normalizedEmailField,
  password: z.string().min(8).max(200),
});

export const portalAccessSchema = z.object({
  code: z.string().trim().min(4).max(32),
});

export const portalSetupSchema = z
  .object({
    token: z.string().trim().min(32).max(128),
    password: z.string().min(8).max(200),
    confirmPassword: z.string().min(8).max(200).optional(),
  })
  .refine(
    (value) =>
      value.confirmPassword === undefined ||
      value.password === value.confirmPassword,
    { message: "Passwords do not match", path: ["confirmPassword"] },
  );

// ── Production Projects (GLM Admin clone, module 3) ──────
// Donor-verbatim blocks; imports resolve through PE's money-fields seam.

// ── Project Cast Fees ────────────────────────────────────
// Audit 2026-05-18 P0: `totalFeeCents = Math.round(Number(body.totalFee) * 100)`
// stored NaN-derived or negative cents from any non-numeric or negative input.
// positiveDollarsField pre-cleans `"$1,500"` style strings and rejects
// negative / NaN / Infinity before they reach Prisma.
export const projectCastFeeSchema = z.object({
  totalFee: positiveDollarsField.optional(),
  dayRate: positiveDollarsField.optional(),
});

// Audit 2026-05-18 P1-3: `Number(body.budgetLow)` lets NaN through, the date
// fields ran through `new Date()` with no validation so "yesterday" produced
// "Invalid Date" and Prisma 500'd. The refine guards the obvious budget
// inversion + start-after-end mistake.
export const projectWriteSchema = z
  .object({
    title: z.string().trim().min(1, "Title is required").max(200).optional(),
    clientName: z.string().trim().max(MAX_TEXT).optional().nullable(),
    clientLogoUrl: z.string().trim().max(2_000).optional().nullable(),
    contactId: z.string().trim().max(64).optional().nullable(),
    status: z.nativeEnum(ProjectStatus).optional(),
    projectType: z.string().trim().max(MAX_TEXT).optional().nullable(),
    description: z.string().trim().max(MAX_LONG_TEXT).optional().nullable(),
    startDate: adminDateInputSchema.optional().nullable(),
    endDate: adminDateInputSchema.optional().nullable(),
    budgetLow: z.coerce.number().min(0).max(1_000_000_000).optional().nullable(),
    budgetHigh: z.coerce.number().min(0).max(1_000_000_000).optional().nullable(),
    notes: z.string().trim().max(MAX_LONG_TEXT).optional().nullable(),
    director: z.string().trim().max(MAX_TEXT).optional().nullable(),
    directorPersonId: z.string().trim().max(64).optional().nullable(),
    producer: z.string().trim().max(MAX_TEXT).optional().nullable(),
    poNumber: z.string().trim().max(MAX_TEXT).optional().nullable(),
    deliverableNotes: z.string().trim().max(MAX_LONG_TEXT).optional().nullable(),
    shootLocation: z.string().trim().max(MAX_TEXT).optional().nullable(),
    agency: z.string().trim().max(MAX_TEXT).optional().nullable(),
    phase: z.nativeEnum(ProjectPhase).optional(),
    color: z
      .string()
      .trim()
      .regex(/^#[0-9a-fA-F]{6}$/, "Color must be a #RRGGBB hex string")
      .optional()
      .nullable(),
  })
  .refine(
    (d) =>
      d.budgetLow == null ||
      d.budgetHigh == null ||
      d.budgetLow <= d.budgetHigh,
    { message: "Budget low must be less than or equal to budget high" },
  )
  .refine(
    (d) =>
      d.startDate == null ||
      d.endDate == null ||
      new Date(d.startDate).getTime() <= new Date(d.endDate).getTime(),
    { message: "Start date must be on or before end date" },
  );

// Project CREATE also accepts the two contact entry paths the New Project
// form offers beyond an existing Contact row: a Person from the directory who
// has no Contact projection yet, and a contact typed inline. Under
// projectWriteSchema both were stripped by Zod and the producer's selection
// vanished with no error. Kept separate from projectWriteSchema so PATCH
// keeps its narrower surface.
const newProjectContactSchema = z.object({
  name: z
    .string()
    .min(1, "Contact name is required")
    .max(200)
    .transform(normalizeNameServer)
    .refine((value) => value.length > 0, "Contact name is required"),
  company: z.string().trim().max(MAX_TEXT).optional().nullable(),
  email: z.union([normalizedEmailField, z.literal(""), z.null()]).optional(),
  phone: z.union([phoneField, z.literal(""), z.null()]).optional(),
});

const projectCreateContactSchema = z
  .object({
    contactId: z.string().trim().max(64).optional().nullable(),
    contactPersonId: z.string().trim().max(64).optional().nullable(),
    newContact: newProjectContactSchema.optional().nullable(),
  })
  .refine(
    (data) =>
      [data.contactId, data.contactPersonId, data.newContact].filter(Boolean)
        .length <= 1,
    {
      message: "Choose one linked contact option",
      path: ["contactId"],
    },
  );

export const projectCreateSchema = z.intersection(
  projectWriteSchema,
  projectCreateContactSchema,
);
