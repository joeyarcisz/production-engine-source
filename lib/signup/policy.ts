/**
 * Self-serve signup rules, pure, no database, no network.
 *
 * Everything a stranger types is shaped here before it becomes a workspace:
 * what counts as a valid submission, what the workspace slug and document
 * prefix derive to, and which addresses are refused outright.
 *
 * DISPOSABLE EMAIL, DECIDED: we do NOT maintain a disposable-domain blocklist.
 * Those lists rot, they reject real customers (plenty of producers use small
 * forwarding domains), and they buy little here because the expensive resource
 * is not the row: it is AI generation, which is separately capped in dollars
 * per workspace and globally across all trials (lib/ai/spend-policy.ts). What
 * IS refused is the set of addresses that can never be real: the reserved test
 * TLDs and example domains already centralised in lib/email-blocklist.ts.
 * Verification is mandatory either way, so a throwaway address still costs a
 * round trip and still buys only one capped trial.
 */
import { normalizeReferrerSlug } from "@/lib/billing/founding-terms";
import { parseHeardAboutUs, type HeardAboutUsId } from "./heard-about-us";

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_COMPANY_NAME_LENGTH = 120;

export interface SignupInput {
  email: string;
  companyName: string;
  fullName?: string | null;
  password: string;
  homeMarket: string;
  ianaTimezone: string;
  companyWebsite?: string | null;
  heardAboutUs?: string | null;
  referrerSlug?: string | null;
}

export type SignupValidationError =
  | { field: "email"; message: string }
  | { field: "companyName"; message: string }
  | { field: "password"; message: string }
  | { field: "homeMarket"; message: string }
  | { field: "ianaTimezone"; message: string }
  | { field: "companyWebsite"; message: string };

export interface NormalizedSignup {
  email: string;
  companyName: string;
  fullName: string | null;
  homeMarket: string;
  ianaTimezone: string;
  companyWebsite: string | null;
  heardAboutUs: HeardAboutUsId | null;
  referrerSlug: string | null;
  slugBase: string;
  documentNumberPrefix: string;
}

/** RFC-shaped enough for a signup form; the verification email is the real check. */
const EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

export function isValidTimezone(value: string): boolean {
  if (!value.trim()) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/**
 * Slug base from a company name. The service appends a numeric suffix when
 * the base is already taken; this only produces the readable stem.
 */
export function slugBaseFrom(companyName: string): string {
  const slug = companyName
    .normalize("NFKD")
    // NFKD splits an accented letter into base + combining mark. Drop the
    // marks BEFORE the alphanumeric filter, or "Ünïcode" decomposes into
    // "u-ni-code" instead of folding to "unicode".
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return slug || "workspace";
}

/**
 * Document numbering prefix (TenantConfig.documentNumberPrefix). Tenant DATA,
 * derived from what the customer typed, never a literal in application code.
 */
export function documentPrefixFrom(companyName: string): string {
  const letters = companyName.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return letters.slice(0, 4) || "PE";
}

/**
 * Slugs the platform keeps for itself. A customer workspace must never claim
 * one, because these are route segments and reserved identities.
 */
const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  "admin",
  "api",
  "app",
  "billing",
  "platform",
  "production-engine",
  "signup",
  "sign-in",
  "sign-up",
  "support",
  "system",
  "www",
]);

export function isReservedSlug(slug: string): boolean {
  return RESERVED_SLUGS.has(slug);
}

export function validateSignup(
  input: SignupInput,
  options: { isBlockedEmail: (email: string) => boolean },
): { ok: true; value: NormalizedSignup } | { ok: false; error: SignupValidationError } {
  const email = input.email.trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
    return { ok: false, error: { field: "email", message: "Enter a valid work email." } };
  }
  if (options.isBlockedEmail(email)) {
    return {
      ok: false,
      error: { field: "email", message: "Enter a real, reachable work email." },
    };
  }

  const companyName = input.companyName.trim().replace(/\s+/g, " ");
  if (companyName.length < 2 || companyName.length > MAX_COMPANY_NAME_LENGTH) {
    return {
      ok: false,
      error: { field: "companyName", message: "Enter your company or production name." },
    };
  }

  if (input.password.length < MIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      error: {
        field: "password",
        message: `Use at least ${MIN_PASSWORD_LENGTH} characters.`,
      },
    };
  }
  if (input.password.length > 200) {
    return { ok: false, error: { field: "password", message: "That password is too long." } };
  }

  const homeMarket = input.homeMarket.trim();
  if (homeMarket.length < 2 || homeMarket.length > 60) {
    return {
      ok: false,
      error: {
        field: "homeMarket",
        message: "Name the market you shoot in most, for example Dallas or Los Angeles.",
      },
    };
  }

  const ianaTimezone = input.ianaTimezone.trim();
  if (!isValidTimezone(ianaTimezone)) {
    return {
      ok: false,
      error: { field: "ianaTimezone", message: "Choose your workspace time zone." },
    };
  }

  // Optional. A typo here must not cost the signup silently, so a value that
  // is present but not a website is a field error the person can fix.
  let companyWebsite: string | null = null;
  const rawWebsite = input.companyWebsite?.trim() ?? "";
  if (rawWebsite) {
    try {
      const url = new URL(/^https?:\/\//i.test(rawWebsite) ? rawWebsite : `https://${rawWebsite}`);
      if (!url.hostname.includes(".") || rawWebsite.length > 300) throw new Error();
      companyWebsite = url.toString();
    } catch {
      return {
        ok: false,
        error: {
          field: "companyWebsite",
          message: "Enter your website like yourcompany.com, or leave it blank.",
        },
      };
    }
  }

  const slugBase = slugBaseFrom(companyName);
  return {
    ok: true,
    value: {
      email,
      companyName,
      fullName: input.fullName?.trim() || null,
      homeMarket,
      ianaTimezone,
      companyWebsite,
      heardAboutUs: parseHeardAboutUs(input.heardAboutUs),
      referrerSlug: normalizeReferrerSlug(input.referrerSlug),
      slugBase: isReservedSlug(slugBase) ? `${slugBase}-workspace` : slugBase,
      documentNumberPrefix: documentPrefixFrom(companyName),
    },
  };
}

/** Candidate slugs in the order the service should try them. */
export function slugCandidates(base: string, attempts = 12): string[] {
  const out = [base];
  for (let i = 2; i <= attempts; i++) out.push(`${base}-${i}`);
  return out;
}
