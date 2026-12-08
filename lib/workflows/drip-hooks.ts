/** Deterministic cancel-hook token for one contact's discovery drip. */
export function dripHookToken(contactId: string): string {
  return `drip-cancel:${contactId}`;
}
