import { NextResponse } from "next/server";
import { setupClientAccount } from "@/lib/client-auth";
import { logError } from "@/lib/logger";
import { portalSetupSchema, formatZodError } from "@/lib/validations";
import { secureCookies } from "@/lib/cookie-security";

const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = portalSetupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: formatZodError(parsed.error) }, { status: 400 });
    }

    const { token, password } = parsed.data;

    const setup = await setupClientAccount(token, password);
    if (!setup.ok && setup.reason === "invalid") {
      return NextResponse.json({ error: "Invalid setup link" }, { status: 400 });
    }
    if (!setup.ok) {
      return NextResponse.json(
        { error: "Setup link has expired. Contact your producer for a new one." },
        { status: 400 }
      );
    }

    const response = NextResponse.json({
      success: true,
      user: setup.user,
    });
    // Path "/" so the cookie is sent on both /portal/* page requests AND
    // /api/portal/* API requests (browsers only send a cookie when its path
    // is a prefix of the request path, so path "/portal" would NOT cover
    // /api/portal/me etc). All three portal cookie setters (login, access,
    // setup) plus portal/logout use path "/" so a setup-then-logout sequence
    // can clear the cookie with a single Set-Cookie header.
    response.cookies.set("pe_client_token", setup.sessionToken, {
      httpOnly: true,
      secure: secureCookies(),
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_MAX_AGE_SECONDS,
    });

    return response;
  } catch (error) {
    logError({ route: "POST /api/portal/setup" }, error);
    return NextResponse.json(
      {
        error:
          "We could not finish setting up your account. Please try again.",
      },
      { status: 500 },
    );
  }
}
