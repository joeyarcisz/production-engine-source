/**
 * Carries a pending connection through sign-in, or through signing up for a
 * trial and confirming the email. Neither page reads a destination from its
 * URL, so the authorization request waits in this short-lived cookie and
 * /oauth/continue sends the browser back to it after validating it again.
 *
 * Path "/" so the signup confirmation (POST /api/auth/signup/verify) can see
 * it; it is httpOnly and only ever names a request to our own
 * /oauth/authorize page. Thirty minutes leaves time to confirm the email.
 */
import { secureCookies } from "@/lib/cookie-security";

export const OAUTH_RESUME_COOKIE = "pe_oauth_resume";
export const OAUTH_RESUME_MAX_AGE_SECONDS = 30 * 60;

export const oauthResumeCookieOptions = {
  httpOnly: true,
  secure: secureCookies(),
  sameSite: "lax" as const,
  path: "/",
  maxAge: OAUTH_RESUME_MAX_AGE_SECONDS,
};
