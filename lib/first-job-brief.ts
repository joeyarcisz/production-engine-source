/**
 * The hand-off from Getting Started to the AI Estimator.
 *
 * A producer describes the job on Getting Started and lands on the estimator
 * with that description already in its box, ready to generate. The text rides
 * in sessionStorage, not the URL: a job description names a client and a
 * budget, and a query string is logged, cached, and shared by copy-paste.
 *
 * It is taken exactly once. The estimator removes it on read, so a later
 * visit opens on a blank box rather than on a job that was already priced.
 * Every storage call is wrapped because private windows and blocked site data
 * throw on access; a failed hand-off costs the producer a retype, nothing more.
 */
export const FIRST_JOB_BRIEF_KEY = "pe.estimator.handedBrief";

/** Longer than any real one-paragraph description; a paste of a whole doc is not one. */
export const FIRST_JOB_BRIEF_MAX = 4000;

export function stashFirstJobBrief(text: string): boolean {
  const trimmed = text.trim().slice(0, FIRST_JOB_BRIEF_MAX);
  if (!trimmed) return false;
  try {
    window.sessionStorage.setItem(FIRST_JOB_BRIEF_KEY, trimmed);
    return true;
  } catch {
    return false;
  }
}

export function takeFirstJobBrief(): string | null {
  try {
    const value = window.sessionStorage.getItem(FIRST_JOB_BRIEF_KEY);
    window.sessionStorage.removeItem(FIRST_JOB_BRIEF_KEY);
    return value?.trim() ? value.trim() : null;
  } catch {
    return null;
  }
}
