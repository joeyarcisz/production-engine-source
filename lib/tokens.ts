/**
 * Public-surface tokens (launch-plan convention #4): every public URL (call
 * sheets, estimate approvals, crew invoices, W-9, portal) is a 64-hex
 * token row. The tenant is resolved FROM the token record, then the request
 * enters the tenant scope; entropy is the access control.
 */
import { randomBytes } from "node:crypto";

const TOKEN_PATTERN = /^[0-9a-f]{64}$/;

/** 32 random bytes as 64 lowercase hex chars. */
export function generatePublicToken(): string {
  return randomBytes(32).toString("hex");
}

/** Shape check for inbound token params (reject before touching the DB). */
export function isPublicToken(value: string): boolean {
  return TOKEN_PATTERN.test(value);
}
