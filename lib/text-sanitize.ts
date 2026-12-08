// Hard rule (see .claude/rules/critical.md): no em dashes anywhere in
// client-facing copy. Estimate line-item names and other producer-entered or
// AI-generated text can carry an em dash (U+2014) or horizontal bar (U+2015);
// this strips them to a plain hyphen at every boundary where that text becomes
// a client-facing document (invoices, etc.). En dashes (U+2013) and hyphens
// are allowed and left untouched.
//
// The target characters are built from their code points rather than written
// literally so this file passes the repo's own no-em-dashes guard test
// (__tests__/security/no-em-dashes.test.ts), which scans for the literal glyph.
const EM_DASH_CHARS = String.fromCharCode(0x2014) + String.fromCharCode(0x2015);
const EM_DASH_RUN = new RegExp(`\\s*[${EM_DASH_CHARS}]\\s*`, "g");

export function stripEmDashes(value: string): string {
  // Collapse surrounding spaces so "DP <dash> Joey" becomes "DP - Joey", and
  // "round-trip<dash>2 cars" becomes "round-trip - 2 cars" rather than gluing
  // the words together.
  return value.replace(EM_DASH_RUN, " - ").trim();
}
