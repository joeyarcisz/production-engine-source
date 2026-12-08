const BLOCKED_TLDS = new Set(["test", "example", "invalid", "localhost"]);

const BLOCKED_DOMAINS = new Set([
  "example.com",
  "example.org",
  "example.net",
  "test.com",
]);

const BLOCKED_EXACT = new Set([
  "producer@agency.com",
]);

export function isBlockedTestEmail(email: string): boolean {
  if (process.env.VITEST === "true") return false;

  const normalized = email.trim().toLowerCase();
  if (BLOCKED_EXACT.has(normalized)) return true;

  const domain = normalized.split("@")[1];
  if (!domain) return false;
  if (BLOCKED_DOMAINS.has(domain)) return true;

  const tld = domain.split(".").pop() ?? "";
  return BLOCKED_TLDS.has(tld);
}
