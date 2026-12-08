/**
 * TenantConfig adapters, the bridge between per-tenant configuration DATA
 * (prisma/schema.prisma TenantConfig) and the modules that consume it.
 *
 * De-hardcode rule (plan S9): identity, market, timezone, tax, and numbering
 * live in TenantConfig rows. Application code receives them through adapters
 * like this one and must never carry tenant literals of its own.
 */
import {
  DEFAULT_ESTIMATOR_PROFILE,
  type EstimatorProfile,
} from "./estimator-prompt";

/**
 * Maps TenantConfig columns onto the estimator's prompt profile.
 * marketNote is intentionally NOT inherited from the default profile: the
 * default's note is a Texas fact that must not attach to other markets.
 */
export function estimatorProfileFromTenantConfig(config: {
  companyName: string;
  homeMarket: string;
}): EstimatorProfile {
  return {
    ...DEFAULT_ESTIMATOR_PROFILE,
    companyName: config.companyName,
    homeMarket: config.homeMarket,
    marketNote: undefined,
  };
}
