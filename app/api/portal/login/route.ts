import { NextResponse } from "next/server";
import { headers } from "next/headers";
import {
  isRateLimited,
  recordFailedLoginAndCheckLimit,
  clearLoginAttempts,
} from "@/lib/admin-auth";
import { authenticateClient, createClientSession } from "@/lib/client-auth";
import { logError } from "@/lib/logger";
import { portalLoginSchema, formatZodError } from "@/lib/validations";
import { secureCookies } from "@/lib/cookie-security";

const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days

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
        { error: "Too many login attempts. Try again in 15 minutes." },
        { status: 429 }
      );
    }

    const body = await request.json();
    const parsed = portalLoginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: formatZodError(parsed.error) }, { status: 400 });
    }

    const { email, password } = parsed.data;

    const user = await authenticateClient(email, password);

    if (!user) {
      // Atomic record + check: avoids the count-then-create race that would
      // let concurrent failed attempts both pass a stale `count() < 5` and
      // slip past the limit. Matches the admin-login pattern.
      const limitedNow = await recordFailedLoginAndCheckLimit(ip);
      await new Promise((r) => setTimeout(r, 300));
      if (limitedNow) {
        return NextResponse.json(
          { error: "Too many login attempts. Try again in 15 minutes." },
          { status: 429 }
        );
      }
      return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
    }

    await clearLoginAttempts(ip);
    const token = await createClientSession(user.id);

    const response = NextResponse.json({
      success: true,
      user: { name: user.name, company: user.company },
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
      maxAge: SESSION_MAX_AGE_SECONDS,
    });

    return response;
  } catch (error) {
    logError({ route: "POST /api/portal/login" }, error);
    return NextResponse.json(
      { error: "We could not sign you in. Please try again." },
      { status: 500 },
    );
  }
}
