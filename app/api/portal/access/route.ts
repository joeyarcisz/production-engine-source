import { NextResponse } from "next/server";
import { headers } from "next/headers";
import {
  isRateLimited,
  recordFailedLoginAndCheckLimit,
  clearLoginAttempts,
} from "@/lib/admin-auth";
import { validateAccessCode, createCodeSession } from "@/lib/client-auth";
import { logError } from "@/lib/logger";
import { portalAccessSchema, formatZodError } from "@/lib/validations";
import { secureCookies } from "@/lib/cookie-security";

export async function POST(request: Request) {
  try {
    const headerStore = await headers();
    // x-real-ip first: on Vercel both x-real-ip and the first XFF value are
    // the verified client IP (Vercel strips any client-supplied XFF). x-real-ip
    // is a single value so it's harder to misuse than parsing XFF. Any
    // non-Vercel deployment would need to re-evaluate this resolver.
    const ip =
      headerStore.get("x-real-ip") ||
      headerStore.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      "unknown";

    if (await isRateLimited(ip)) {
      return NextResponse.json(
        { error: "Too many attempts. Try again in 15 minutes." },
        { status: 429 }
      );
    }

    const body = await request.json();
    const parsed = portalAccessSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: formatZodError(parsed.error) }, { status: 400 });
    }

    const { code } = parsed.data;

    const result = await validateAccessCode(code);

    if (!result) {
      // Atomic record + check: avoids the count-then-create race. Matches
      // the admin-login pattern.
      const limitedNow = await recordFailedLoginAndCheckLimit(ip);
      if (limitedNow) {
        return NextResponse.json(
          { error: "Too many attempts. Try again in 15 minutes." },
          { status: 429 }
        );
      }
      return NextResponse.json({ error: "Invalid or expired access code" }, { status: 401 });
    }

    await clearLoginAttempts(ip);
    const token = await createCodeSession(result.codeId, result.projectId);

    const response = NextResponse.json({
      success: true,
      projectId: result.projectId,
      projectTitle: result.projectTitle,
    });
    // Path "/" so the cookie is sent on both /portal/* page requests AND
    // /api/portal/* API requests (browsers only send a cookie when its path
    // is a prefix of the request path, so path "/portal" would NOT cover
    // /api/portal/me etc). All three portal cookie setters (login, access,
    // setup) plus portal/logout use path "/" so they stay consistent.
    response.cookies.set("pe_client_token", token, {
      httpOnly: true,
      secure: secureCookies(),
      sameSite: "lax",
      path: "/",
      maxAge: 24 * 60 * 60, // 24 hours for code sessions
    });

    return response;
  } catch (error) {
    logError({ route: "POST /api/portal/access" }, error);
    return NextResponse.json(
      { error: "We could not check that code. Please try again." },
      { status: 500 },
    );
  }
}
