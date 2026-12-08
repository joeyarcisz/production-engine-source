/**
 * One way to put JSON-LD inside a script tag.
 *
 * PE had four. Two pages passed `JSON.stringify(...)` straight into
 * `dangerouslySetInnerHTML`, two escaped `<` and nothing else, one rendered the
 * JSON as a JSX child, and the newest two did their own inline replace. Every
 * one of them is a place where a string from the database ends up between
 * `<script>` and `</script>`.
 *
 * `JSON.stringify` does not escape `<`. A field carrying the literal text
 * `</script>` closes the tag early and everything after it is markup. On the
 * marketing pages the data is static constants today, so nothing is exploitable
 * right now; on the blog post pages it is a title, a description and FAQ copy
 * that a workspace admin types. Four spellings of the same requirement is how
 * the next page gets the unescaped one.
 *
 * U+2028 and U+2029 are escaped too. They are legal inside a JSON string and
 * illegal inside a JavaScript string literal, so a stray one from pasted copy
 * can break an inline script depending on how a consumer reads the block. They
 * cost nothing to escape and are impossible to spot in a diff.
 *
 * `&` is deliberately not escaped: it is not special inside a script element,
 * and escaping it would make every ampersand in a title unreadable in view
 * source for no gain.
 *
 * Behind PE's CSP this is defense in depth. It removes the injection anyway,
 * because a CSP is a second line and this is the first.
 */

// Built from code points so the source stays pure ASCII: a raw U+2028 or
// U+2029 is a line terminator and cannot appear inside a regex literal.
const UNSAFE = new RegExp(
  "[<>" + String.fromCharCode(0x2028, 0x2029) + "]",
  "g",
);

/** JSON for a `<script type="application/ld+json">` body. Never HTML. */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(UNSAFE, (character) => {
    const hex = character.charCodeAt(0).toString(16).padStart(4, "0");
    // Backslash built the same way, so this file has no escape sequence a
    // reader has to decode twice.
    return `${String.fromCharCode(0x5c)}u${hex}`;
  });
}
