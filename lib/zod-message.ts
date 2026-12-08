import type { ZodError } from "zod";

/**
 * A human sentence for the first problem in a ZodError.
 *
 * Routes returned `error.issues[0].message` straight to the client, so a
 * producer who left the category empty on a new gear item was told
 * "Too small: expected string to have >=1 characters". Zod writes for a
 * developer reading a stack trace, and it never names the field. This writes
 * for the person looking at the form.
 *
 * Only the first issue is rendered, matching what the routes already did.
 */
export function zodMessage(error: ZodError, fallback = "Invalid request"): string {
  const issue = error.issues[0];
  if (!issue) return fallback;
  const field = fieldLabel(issue.path);
  const subject = field ?? "This value";

  switch (issue.code) {
    case "invalid_type": {
      /* Zod 4 puts no `input` on the issue, so an absent value is only
         distinguishable from a mistyped one through Zod's own wording. If that
         wording ever changes, the second branch is still a true sentence. */
      if (/received (undefined|null)/.test(issue.message)) return `${subject} is required`;
      return `${subject} must be ${withArticle(String(issue.expected))}`;
    }
    case "too_small": {
      const min = Number(issue.minimum);
      if (issue.origin === "array") {
        return min <= 1 ? `${subject} needs at least one entry` : `${subject} needs at least ${min} entries`;
      }
      if (issue.origin === "string") {
        return min <= 1 ? `${subject} is required` : `${subject} must be at least ${min} characters`;
      }
      return `${subject} must be at least ${min}`;
    }
    case "too_big": {
      const max = Number(issue.maximum);
      if (issue.origin === "array") return `${subject} allows at most ${max} entries`;
      if (issue.origin === "string") return `${subject} must be ${max} characters or fewer`;
      return `${subject} must be at most ${max}`;
    }
    case "invalid_format": {
      const format = String(issue.format);
      if (format === "email") return `${subject} must be a valid email address`;
      if (format === "url") return `${subject} must be a valid URL`;
      return `${subject} is not a valid ${format}`;
    }
    case "invalid_value": {
      const values = issue.values.map((v) => String(v));
      return values.length <= 6
        ? `${subject} must be one of: ${values.join(", ")}`
        : `${subject} is not one of the allowed values`;
    }
    default:
      /* Anything Zod grows later, plus every custom .refine() message, which
         is already written for a person and must not be reworded. */
      return field ? `${field}: ${issue.message}` : issue.message;
  }
}

/** "customerEmail" -> "Customer email", "categoryId" -> "Category". */
function fieldLabel(path: ReadonlyArray<PropertyKey>): string | null {
  const named = [...path].reverse().find((part) => typeof part === "string" && part.length > 0);
  if (typeof named !== "string") return null;
  const words = named
    .replace(/Id$/, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  if (!words) return null;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function withArticle(word: string): string {
  return /^[aeiou]/i.test(word) ? `an ${word}` : `a ${word}`;
}
