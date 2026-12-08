import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export type ProposalTokenKeyring = ReadonlyMap<number, Buffer>;

function positiveVersion(value: unknown): number | null {
  return typeof value === "string" && /^(?:[1-9][0-9]*)$/.test(value) && Number.isSafeInteger(Number(value))
    ? Number(value)
    : null;
}

function strictBase64(value: string): Buffer | null {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) return null;
  const decoded = Buffer.from(value, "base64");
  return decoded.toString("base64") === value ? decoded : null;
}

export function readProposalTokenKeys(env: NodeJS.ProcessEnv = process.env): {
  activeVersion: number;
  keys: ProposalTokenKeyring;
} {
  const raw = env.PROD_CO_BID_PROPOSAL_TOKEN_KEYS;
  const activeVersion = positiveVersion(env.PROD_CO_BID_PROPOSAL_TOKEN_ACTIVE_KEY_VERSION);
  if (!raw || !activeVersion) throw new TypeError("Proposal token keyring is not configured.");
  const pairs = [...raw.matchAll(/"([^"\\]+)"\s*:/g)];
  const keyNames = pairs.map((match) => match[1]);
  if (new Set(keyNames).size !== keyNames.length) throw new TypeError("Proposal token key versions must be unique.");
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new TypeError("Proposal token keyring is invalid JSON."); }
  if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") throw new TypeError("Proposal token keyring must be an object.");
  const keys = new Map<number, Buffer>();
  for (const [versionText, secretText] of Object.entries(parsed)) {
    const version = positiveVersion(versionText);
    const secret = typeof secretText === "string" ? strictBase64(secretText) : null;
    if (!version || !secret || secret.length !== 32 || keys.has(version)) throw new TypeError("Proposal token keyring contains an invalid key.");
    keys.set(version, secret);
  }
  if (keys.size === 0 || !keys.has(activeVersion)) throw new TypeError("Proposal token active key is unavailable.");
  return { activeVersion, keys };
}

function digest(keyVersion: number, rawValue: string): string {
  return createHash("sha256").update(`${keyVersion}:${rawValue}`, "utf8").digest("hex");
}

export function deriveProposalAccessToken(input: {
  revisionId: string;
  idempotencyKey: string;
  keyVersion: number;
  secret: Buffer;
}): { rawToken: string; tokenDigest: string; tokenFingerprint: string } {
  if (!Number.isSafeInteger(input.keyVersion) || input.keyVersion < 1 || input.secret.length !== 32) throw new TypeError("Proposal token input is invalid.");
  const rawValue = createHmac("sha256", input.secret)
    .update(`${input.keyVersion}:${input.revisionId}:${input.idempotencyKey}`, "utf8")
    .digest("base64url");
  const rawToken = `ppr_${input.keyVersion}_${rawValue}`;
  const tokenDigest = digest(input.keyVersion, rawValue);
  return { rawToken, tokenDigest, tokenFingerprint: tokenDigest.slice(0, 16) };
}

export function digestPresentedProposalToken(input: {
  rawToken: string;
  keys: ProposalTokenKeyring;
}): { keyVersion: number; tokenDigest: string; tokenFingerprint: string } | null {
  const matched = /^ppr_([1-9][0-9]*)_([A-Za-z0-9_-]{43})$/.exec(input.rawToken);
  if (!matched) return null;
  const keyVersion = Number(matched[1]);
  const secret = input.keys.get(keyVersion);
  if (!secret || secret.length !== 32) return null;
  const rawValue = matched[2]!;
  const tokenDigest = digest(keyVersion, rawValue);
  const expected = createHmac("sha256", secret).update(rawValue, "utf8").digest();
  const provided = createHmac("sha256", secret).update(rawValue, "utf8").digest();
  if (!timingSafeEqual(expected, provided)) return null;
  return { keyVersion, tokenDigest, tokenFingerprint: tokenDigest.slice(0, 16) };
}
