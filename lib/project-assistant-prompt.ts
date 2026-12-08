/**
 * Pure helper for the in-header Assistant Producer prompt input.
 *
 * Returns the trimmed prompt if it has non-whitespace content, or null
 * for empty / whitespace-only input. The bar gates both the submit
 * handler and the Send button's disabled state on this, so an empty
 * Enter is a no-op per spec.
 *
 * Extracted from ProjectAssistantPromptBar so the rule is testable in
 * the node-only vitest harness (the component itself uses useChat,
 * which can't render under node).
 */
export function preparePromptForSubmit(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed.length === 0) return null;
  return trimmed;
}
