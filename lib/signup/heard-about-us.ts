/**
 * Answers to "How did you hear about us?" on signup. Stored as the id on
 * SignupRequest.heardAboutUs and TenantConfig.heardAboutUs, so a label can be
 * reworded without rewriting history. Shared by the form and the validator.
 */
export const HEARD_ABOUT_US_OPTIONS = [
  { id: "ai", label: "AI assistant" },
  { id: "google", label: "Google" },
  { id: "instagram", label: "Instagram" },
  { id: "linkedin", label: "LinkedIn" },
  { id: "youtube", label: "YouTube" },
  { id: "x", label: "X" },
  { id: "facebook", label: "Facebook" },
  { id: "reddit", label: "Reddit" },
  { id: "referral", label: "Another producer" },
  { id: "crew", label: "Crew or vendor" },
  { id: "podcast", label: "Podcast" },
  { id: "newsletter", label: "Newsletter" },
  { id: "event", label: "Event or festival" },
  { id: "press", label: "Press" },
  { id: "other", label: "Other" },
] as const;

export type HeardAboutUsId = (typeof HEARD_ABOUT_US_OPTIONS)[number]["id"];

export function parseHeardAboutUs(value: unknown): HeardAboutUsId | null {
  return HEARD_ABOUT_US_OPTIONS.find((o) => o.id === value)?.id ?? null;
}
