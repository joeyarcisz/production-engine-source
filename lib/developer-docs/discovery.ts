/**
 * The OAuth discovery documents as production serves them, for
 * /developers/endpoints. tests/platform/developer-docs.test.ts compares these
 * with lib/oauth/server.ts under the production origin, so they cannot drift.
 */

export const DOCS_ORIGIN = "https://production-engine.com";

export const AUTHORIZATION_SERVER_METADATA = {
  issuer: DOCS_ORIGIN,
  authorization_endpoint: `${DOCS_ORIGIN}/oauth/authorize`,
  token_endpoint: `${DOCS_ORIGIN}/api/oauth/token`,
  registration_endpoint: `${DOCS_ORIGIN}/api/oauth/register`,
  scopes_supported: ["read", "estimate"],
  response_types_supported: ["code"],
  response_modes_supported: ["query"],
  grant_types_supported: ["authorization_code", "refresh_token"],
  code_challenge_methods_supported: ["S256"],
  token_endpoint_auth_methods_supported: ["none"],
  authorization_response_iss_parameter_supported: true,
};

export const PROTECTED_RESOURCE_METADATA = {
  resource: `${DOCS_ORIGIN}/api/mcp`,
  authorization_servers: [DOCS_ORIGIN],
  scopes_supported: ["read", "estimate"],
  bearer_methods_supported: ["header"],
  resource_name: "Production Engine",
};
