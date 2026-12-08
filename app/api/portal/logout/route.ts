import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { deleteClientSession } from "@/lib/client-auth";
import { logError } from "@/lib/logger";
import { secureCookies } from "@/lib/cookie-security";

export async function POST() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get("pe_client_token")?.value;

    if (token) {
      await deleteClientSession(token);
    }

    const response = NextResponse.json({ success: true });
    // Clear at BOTH paths to cover any legacy cookies. PR #400 briefly
    // narrowed portal/login + portal/access to path "/portal" while
    // portal/setup kept "/", so existing sessions in the wild may have
    // cookies at either path. Browsers treat cookies as distinct per
    // (name, domain, path) so a single delete cannot clear both. New
    // cookies are uniformly set at path "/" (matches /api/portal/* too).
    response.cookies.set("pe_client_token", "", {
      httpOnly: true,
      secure: secureCookies(),
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
    response.cookies.set("pe_client_token", "", {
      httpOnly: true,
      secure: secureCookies(),
      sameSite: "lax",
      path: "/portal",
      maxAge: 0,
    });
    return response;
  } catch (error) {
    logError({ route: "POST /api/portal/logout" }, error);
    return NextResponse.json({ error: "Something went wrong on our end. Please try again." }, { status: 500 });
  }
}
