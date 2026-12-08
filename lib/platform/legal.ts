/**
 * Platform operating entity, the SaaS's own legal identity on its
 * marketing/legal surfaces (privacy, terms, DPA), not tenant data. Confirmed
 * by the owner 2026-08-13. This module is the single sanctioned home for the
 * entity name and is allowlisted per-rule in scripts/check-de-glm.mjs;
 * pages must reference these constants, never inline the strings.
 */
export const PLATFORM_LEGAL_ENTITY = "Geared Like A Machine LLC";
export const PLATFORM_LEGAL_ENTITY_DESCRIPTOR =
  "a Texas limited liability company";
export const PLATFORM_GOVERNING_LAW = "the State of Texas";
