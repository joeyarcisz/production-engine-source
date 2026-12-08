export interface ClientOptionsScenarioMarkerInput {
  state: "not_found" | "expired" | "closed" | "pending" | "approved";
  revisionParam?: string;
  commentParam?: string;
  scenarioParam?: string;
  approvedScenarioKey?: string | null;
  scenarios?: Array<{
    key: string;
    status?: string;
    latestResponseAction?: "approve" | "revise" | "comment" | null;
  }>;
}

/** URL markers may select persisted evidence; they never create evidence. */
export function resolveClientOptionsScenarioMarkers({
  state,
  revisionParam,
  commentParam,
  scenarioParam,
  approvedScenarioKey,
  scenarios = [],
}: ClientOptionsScenarioMarkerInput) {
  const approvedScenario =
    state === "approved" ? approvedScenarioKey ?? undefined : undefined;
  const requestedRevision = scenarios.find(
    (scenario) =>
      (scenario.status === "REVISION_REQUESTED" ||
        scenario.latestResponseAction === "revise") &&
      (!scenarioParam || scenario.key === scenarioParam),
  );
  const revisedScenario =
    state === "pending" &&
    requestedRevision &&
    (revisionParam === "1" || !scenarioParam)
      ? requestedRevision.key
      : undefined;
  const persistedComment = scenarios.find(
    (scenario) =>
      scenario.latestResponseAction === "comment" &&
      (!scenarioParam || scenario.key === scenarioParam),
  );
  const commentedScenario =
    state === "pending" &&
    persistedComment &&
    (commentParam === "1" || !scenarioParam)
      ? persistedComment.key
      : undefined;

  return { approvedScenario, revisedScenario, commentedScenario };
}
