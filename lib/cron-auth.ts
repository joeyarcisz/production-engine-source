/**
 * One place that decides whether a scheduled request is really the scheduler.
 *
 * Both cron routes used to carry their own copy of the check, written as a
 * plain `===` against the header. Two problems with that, and centralising
 * fixes both:
 *
 *  1. `===` on a secret leaks its contents through timing. String comparison
 *     stops at the first differing byte, so an attacker who can measure the
 *     response can recover the secret one character at a time. The comparison
 *     here is constant-time.
 *  2. A copied check drifts. The next cron route would have been a third copy,
 *     and the day one of them is written slightly wrong is the day it stops
 *     protecting anything. There is now one implementation to review.
 *
 * Returns a 401 Response to hand straight back, or null when the caller is
 * authorised. An unset CRON_SECRET denies: an unconfigured deployment must not
 * expose an open trigger.
 */
import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

function unauthorized(): NextResponse {
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

export function verifyCronSecret(request: Request): NextResponse | null {
  const secret = process.env.CRON_SECRET;
  if (!secret) return unauthorized();

  const provided = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  // timingSafeEqual throws on a length mismatch, so the lengths are compared
  // first. Length is not the secret; its bytes are.
  if (provided.length !== expected.length) return unauthorized();
  if (!timingSafeEqual(provided, expected)) return unauthorized();
  return null;
}
