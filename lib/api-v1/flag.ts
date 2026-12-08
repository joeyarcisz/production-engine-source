/**
 * The /api/v1 kill switch (plan: rollout). Off unless API_V1_ENABLED is "1":
 * every v1 route answers 404, the /developers sidebar hides the REST pages,
 * and the token form offers no scopes. Read per call, so turning it off is
 * instant for the routes.
 */
export function apiV1Enabled(): boolean {
  return process.env.API_V1_ENABLED === "1";
}
