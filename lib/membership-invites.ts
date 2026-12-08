import { createHash } from "node:crypto";
import { generatePublicToken, isPublicToken } from "@/lib/tokens";
import { seatCapacity } from "@/lib/billing/capacity";
import { roleHoldsAllSections, type AppSection } from "@/lib/section-permissions";

export function mintMembershipInviteToken() {
  return generatePublicToken();
}

export function hashMembershipInviteToken(token: string) {
  if (!isPublicToken(token)) return null;
  return createHash("sha256").update(token).digest("hex");
}

export async function workspaceSeatState(tenantId: string) {
  return seatCapacity(tenantId);
}

/**
 * Does this invitation confer enough to be worth accepting?
 *
 * An invitation used to carry a role and nothing else, so every accepted one
 * created a membership at the `{}` default: the new teammate signed in, landed
 * on Getting Started, and read "ask the owner of this workspace for the
 * sections you need" with no control that would ask. This is the rule that
 * stops one being written.
 *
 * ADMIN passes with an empty list on purpose rather than by omission.
 * `roleHoldsAllSections` is true for OWNER and ADMIN, so an administrator holds
 * every section through the role; requiring a stored list there would demand
 * the owner answer a question the role has already settled, and storing one
 * would put a second, weaker answer in the row. Asking the section layer keeps
 * that judgement in the one module that makes it.
 *
 * Exported so the route's validation and the tests state the same rule once.
 */
export function inviteGrantIsSufficient(
  role: string | null | undefined,
  sections: readonly AppSection[],
): boolean {
  return roleHoldsAllSections(role) || sections.length > 0;
}
