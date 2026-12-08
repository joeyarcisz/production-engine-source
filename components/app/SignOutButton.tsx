"use client";

import { useState } from "react";
import { toast } from "sonner";
import { resetBrowserAnalytics } from "@/lib/analytics-client";
import { useRouter } from "next/navigation";

/** Posts to /api/auth/logout (POST-only so a prefetch can never log out). */
export function SignOutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function onClick() {
    setPending(true);
    try {
      resetBrowserAnalytics();
      const res = await fetch("/api/auth/logout", { method: "POST" });
      if (!res.ok) throw new Error("logout refused");
      router.push("/sign-in");
    } catch {
      // The redirect used to live in a `finally`, so it ran whether or not the
      // session was actually ended. The session cookie is HttpOnly and only
      // the server can clear it, so a refused or unreachable logout left the
      // producer looking at the sign-in page while still signed in. On a
      // shared edit bay the next person picks up their workspace.
      toast.error("You are still signed in. The sign out did not go through, so try again.");
      setPending(false);
    }
  }

  return (
    <button
      type="button"
      className="-my-2 rounded-sm px-2 py-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-white focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 disabled:cursor-wait disabled:opacity-60"
      onClick={onClick}
      disabled={pending}
    >
      {pending ? "Signing out" : "Logout"}
    </button>
  );
}
