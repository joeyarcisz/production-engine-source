import { redirect } from "next/navigation";

/**
 * Legacy route. Self-serve signup shipped at /signup (owner decision
 * 2026-07-31); this catch-all stays so old links, bookmarks, and the Clerk-era
 * path land on the real form instead of a dead end.
 */
export default function LegacySignUpPage() {
  redirect("/signup");
}
