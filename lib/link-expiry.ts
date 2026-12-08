/**
 * Links we email or hand out do not run out on a timer. A link stays open until
 * it is used, replaced by a newer one, or revoked. Columns that allow null store
 * null for "never"; the few that are NOT NULL store this far-future date.
 */
export const NO_EXPIRY = new Date("9999-12-31T00:00:00.000Z");
