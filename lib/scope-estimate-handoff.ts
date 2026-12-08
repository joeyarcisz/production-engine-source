/**
 * What a brief hands to the estimate it generates.
 *
 * The scope-engine bridge (lib/scope-estimate-generation.ts) used to create the
 * estimate with six fields: tenant, client, brief, number, title, status and
 * shoot-day count. Everything else the producer had already typed on the brief
 * (who the contact is, which opportunity it belongs to, which project it
 * feeds, when the shoot actually is) stopped at the brief.
 *
 * So the sequence was: fill in the intake, generate three priced scenarios,
 * open one, and find an empty header. The estimate had the money and none of
 * the identity, and the producer re-entered facts the system was already
 * holding a row away. Re-entry is where a client's estimate gets attached to a
 * different client.
 *
 * This module is the one place that decides what travels. It is a pure
 * function of the brief so the decision can be asserted directly, and so
 * "add a field to the brief" has an obvious place to ask whether the estimate
 * needs it too.
 *
 * NOT carried, deliberately:
 *  - the brief's title. The estimate composes its own from the title plus the
 *    scenario label, and overwriting that would lose which scenario it is.
 *  - budget hints. A hint is an input to pricing, not a property of the priced
 *    result; the generated line items are the answer.
 */

/** The brief columns the handoff reads. */
export interface ScopeHandoffBrief {
  /** PE seam (Client-FK Migration B): every brief carries a client. */
  clientId: string;
  contactId: string | null;
  opportunityId: string | null;
  projectId: string | null;
  targetStartDate: Date | null;
  targetEndDate: Date | null;
}

/** The identity columns the generated estimate is created with. */
export interface ScopeEstimateIdentity {
  clientId: string;
  briefId: string;
  contactId: string | null;
  opportunityId: string | null;
  projectId: string | null;
  shootStartDate: Date | null;
  shootEndDate: Date | null;
}

/**
 * Map a brief onto the estimate identity it hands over.
 *
 * Every id here comes off a Brief row read through the tenant-scoped client, so
 * none of it is client-supplied and none of it needs an H5 pre-flight: the
 * brief could not have been read at all if it belonged to another tenant.
 */
export function buildScopeEstimateIdentity(
  briefId: string,
  brief: ScopeHandoffBrief,
): ScopeEstimateIdentity {
  return {
    clientId: brief.clientId,
    briefId,
    contactId: brief.contactId,
    opportunityId: brief.opportunityId,
    projectId: brief.projectId,
    // The brief calls them target dates because at intake they are a request.
    // On the estimate they are the shoot window the price assumes.
    shootStartDate: brief.targetStartDate,
    shootEndDate: brief.targetEndDate,
  };
}

/**
 * The brief fields whose loss the bug consisted of. Named so a test can state
 * the contract as a list rather than as five separate assertions that can be
 * deleted one at a time.
 */
export const SCOPE_HANDOFF_CARRIED_FIELDS = [
  "contactId",
  "opportunityId",
  "projectId",
  "shootStartDate",
  "shootEndDate",
] as const;
