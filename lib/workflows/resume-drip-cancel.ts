import { resumeHook } from "workflow/api";
import { logWarn } from "@/lib/logger";
import { dripHookToken } from "@/lib/workflows/drip-hooks";

/**
 * Wake a running donor discovery-drip cancel hook after its terminal Contact
 * state is written. No active workflow is an expected, no-op-safe condition.
 */
export async function resumeDripCancel(
  contactId: string,
  reason: string,
): Promise<void> {
  try {
    await resumeHook(dripHookToken(contactId), { reason });
  } catch {
    logWarn(
      { route: "workflows:resumeDripCancel", contactId, reason },
      "no drip workflow hook to resume (ok)",
    );
  }
}
