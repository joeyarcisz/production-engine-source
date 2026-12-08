/**
 * What an external link's `metadata` may hold (spec FR-015): a JSON object of
 * at most 4 KB that a partner uses to find its own asset again (a folder, an
 * asset count). It is shown back to anyone with projects:read, so it must not
 * become a place to park a credential or a number that is money.
 *
 * Refused:
 *  - anything that is not a plain JSON object, or is nested deeper than 5;
 *  - more than 4096 bytes of JSON;
 *  - a key, at any depth, that names a secret (token, secret, password, api
 *    key, auth, credential, cookie, session, private key, signature) or money
 *    (cents, budget, price, cost, amount, fee, invoice, payment, rate paired
 *    with day or hourly);
 *  - a string value that looks like a credential: a Production Engine token
 *    (pe_ or peo_), a Bearer or Basic header value, a webhook signing secret
 *    (whsec_), a Stripe key, or a PEM private key.
 *
 * Pure, with no server imports, so the request schema and the service share
 * it.
 */

export const LINK_METADATA_MAX_BYTES = 4096;
const MAX_DEPTH = 5;

const SECRET_WORDS = new Set([
  "token",
  "tokens",
  "secret",
  "secrets",
  "password",
  "passwords",
  "passwd",
  "pwd",
  "passphrase",
  "auth",
  "authorization",
  "credential",
  "credentials",
  "cookie",
  "cookies",
  "session",
  "bearer",
  "signature",
  "apikey",
  "privatekey",
  "accesskey",
  "secretkey",
  "clientsecret",
]);

const MONEY_WORDS = new Set(["cents", "budget", "budgets", "price", "prices", "cost", "costs", "amount", "fee", "fees", "invoice", "payment", "payments", "dayrate", "hourlyrate", "salary", "wage", "wages"]);

const SECRET_VALUE_PATTERNS = [
  /^peo?_[A-Za-z0-9_-]{20,}$/,
  /^(bearer|basic)\s+\S+/i,
  /^whsec_/,
  /^(sk|rk|pk)_(live|test)_/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];

/** A key split into lowercase words: `clientSecret` and `client_secret` give ["client", "secret"]. */
function wordsOf(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function forbiddenKey(key: string): "secret" | "money" | null {
  const words = wordsOf(key);
  const candidates = [...words, ...words.slice(0, -1).map((word, i) => `${word}${words[i + 1]}`), words.join("")];
  if (candidates.some((word) => SECRET_WORDS.has(word))) return "secret";
  if (candidates.some((word) => MONEY_WORDS.has(word))) return "money";
  return null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function walk(value: unknown, path: string, depth: number): string | null {
  if (depth > MAX_DEPTH) return `metadata is nested more than ${MAX_DEPTH} levels deep at ${path}.`;
  if (typeof value === "string") {
    return SECRET_VALUE_PATTERNS.some((pattern) => pattern.test(value.trim()))
      ? `metadata cannot hold a token, key or password (at ${path}). Keep credentials in your own system.`
      : null;
  }
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      const problem = walk(item, `${path}[${index}]`, depth + 1);
      if (problem) return problem;
    }
    return null;
  }
  if (isPlainObject(value)) {
    for (const [key, child] of Object.entries(value)) {
      const kind = forbiddenKey(key);
      const at = path ? `${path}.${key}` : key;
      if (kind === "secret") return `metadata cannot hold a key named like a credential (${at}). Keep credentials in your own system.`;
      if (kind === "money") return `metadata cannot hold money (${at}). The API carries no money fields.`;
      const problem = walk(child, at, depth + 1);
      if (problem) return problem;
    }
    return null;
  }
  return null;
}

/** Why `metadata` is refused, as a sentence for the error body, or null when it is fine. */
export function linkMetadataProblem(metadata: unknown): string | null {
  if (metadata === null || metadata === undefined) return null;
  if (!isPlainObject(metadata)) return "metadata must be a JSON object.";
  const bytes = new TextEncoder().encode(JSON.stringify(metadata)).length;
  if (bytes > LINK_METADATA_MAX_BYTES) {
    return `metadata is ${bytes} bytes of JSON; the limit is ${LINK_METADATA_MAX_BYTES}.`;
  }
  return walk(metadata, "", 1);
}
