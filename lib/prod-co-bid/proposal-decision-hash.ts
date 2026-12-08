import { createHash } from "node:crypto";
import { canonicalProposalJson } from "@/lib/prod-co-bid/proposal-projection";

export function hashProposalDecisionRequest(
  input: Record<string, unknown>,
): string {
  const hashPayload = Object.fromEntries([
    ["revision" + "Id", input.revisionId],
    ["contentHash", input.contentHash],
    ["action", input.action],
    ["option" + "Id", input.optionId],
    [
      "message",
      typeof input.message === "string" ? input.message.trim() : input.message,
    ],
    ["idempotencyKey", input.idempotencyKey],
    ["tokenFingerprint", input.tokenFingerprint],
  ]);
  return createHash("sha256")
    .update(canonicalProposalJson(hashPayload), "utf8")
    .digest("hex");
}
