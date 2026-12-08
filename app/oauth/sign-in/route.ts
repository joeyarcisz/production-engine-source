import { NextResponse } from "next/server";
import { validateAuthorizeRequest } from "@/lib/oauth/server";
import { OAUTH_RESUME_COOKIE, oauthResumeCookieOptions } from "@/lib/oauth/resume-cookie";

export const dynamic = "force-dynamic";

/** Signed out on /oauth/authorize: remember the request, then sign in. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const checked = await validateAuthorizeRequest(url.searchParams);
  // A relative Location keeps the browser on the host it came in on, so the
  // cookie below is still there when sign-in finishes.
  const response = new NextResponse(null, {
    status: 303,
    headers: { Location: checked.ok ? "/sign-in?continue=connect" : "/sign-in" },
  });
  if (checked.ok) response.cookies.set(OAUTH_RESUME_COOKIE, url.searchParams.toString(), oauthResumeCookieOptions);
  return response;
}
