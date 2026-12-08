import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { validateAuthorizeRequest } from "@/lib/oauth/server";
import { OAUTH_RESUME_COOKIE, oauthResumeCookieOptions } from "@/lib/oauth/resume-cookie";

export const dynamic = "force-dynamic";

/**
 * After sign-in with ?continue=connect: back to the waiting connection, or to
 * the workspace when there is none. The stored request is validated again, so
 * this only ever sends the browser to our own /oauth/authorize page.
 */
export async function GET() {
  const stored = (await cookies()).get(OAUTH_RESUME_COOKIE)?.value ?? "";
  const params = new URLSearchParams(stored);
  const checked = stored ? await validateAuthorizeRequest(params) : null;
  const target = checked?.ok ? `/oauth/authorize?${params.toString()}` : "/app";
  const response = new NextResponse(null, { status: 303, headers: { Location: target } });
  response.cookies.set(OAUTH_RESUME_COOKIE, "", { ...oauthResumeCookieOptions, maxAge: 0 });
  return response;
}
