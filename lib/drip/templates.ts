/**
 * Drip-engine constants (GLM Admin clone seam). The donor file also carries
 * GLM's actual outreach email copy (sales-comms content, tenant-specific by
 * nature): that content is NOT ported; the sales-comms surfaces will make
 * drip templates per-tenant data when they land. These constants drive the
 * DripStatusInline timeline math on the contact card.
 */
export const DRIP_STEP_DELAY_DAYS: Record<1 | 2 | 3, number> = {
  1: 1,
  2: 3,
  3: 7,
};

export const DRIP_TOTAL_STEPS = 3;
