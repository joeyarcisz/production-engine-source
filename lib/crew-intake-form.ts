/**
 * Client-side validation for the public crew-profile form. Pure + client-safe
 * so it can run in the browser before any network round-trip AND be unit
 * tested. Mirrors the server's contact-required rule so honest crew get
 * instant, field-scoped feedback instead of a round-trip to a dead-end banner.
 */
export interface CrewContactValues {
  email: string;
  phone: string;
  instagram: string;
}

// Deliberately permissive: catch the obvious "no @" / "no dot" typo, not edge
// cases the server (the source of truth) will judge.
const EMAIL_SHAPE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Field-keyed client errors (empty when the input is acceptable to submit). */
export function validateCrewContact(
  v: CrewContactValues,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!v.email && !v.phone && !v.instagram) {
    errors.email =
      "Add at least one way to reach you: email, phone, or Instagram.";
  } else if (v.email && !EMAIL_SHAPE.test(v.email)) {
    errors.email = "That email does not look right. Check the spelling.";
  }
  return errors;
}
