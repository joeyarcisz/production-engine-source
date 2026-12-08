import { NextResponse } from "next/server";
import { handleMcpPost } from "./handler";

export const dynamic = "force-dynamic";
// Starting an estimate retains the existing background-run budget.
export const maxDuration = 800;

export function POST(request: Request) {
  return handleMcpPost(request);
}

/** No server-to-client stream in the stateless form; the spec's answer is 405. */
export function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}

/** Stateless: there is no session to end. */
export function DELETE() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
