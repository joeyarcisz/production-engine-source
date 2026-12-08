"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { BrandMark } from "@/components/shared/BrandMark";
import { EmptyState } from "@/components/app/EmptyState";
import { CLIENT_STAGES } from "@/lib/portal-types";
import type { WorkspaceBrand } from "@/lib/tenant-branding";

interface PortalProject {
  id: string;
  title: string;
  clientName: string | null;
  stage?: string;
}

const NEUTRAL_BRAND: WorkspaceBrand = {
  companyName: "Client Portal",
  legalName: null,
  logoUrl: null,
  accentColor: null,
  email: null,
  showPoweredByOnPublicPages: true,
};

export default function PortalHomePage() {
  const router = useRouter();
  const [projects, setProjects] = useState<PortalProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  /** Bumped by Try again, so the effect re-runs the load it already knows. */
  const [reloadKey, setReloadKey] = useState(0);
  const [userName, setUserName] = useState("");
  const [brand, setBrand] = useState<WorkspaceBrand>(NEUTRAL_BRAND);

  /*
   * Same hole as the project page: `!res.ok` sends a refused session to the
   * login screen, but a thrown fetch or a 200 whose body is not JSON rejected
   * this function, `setLoading(false)` never ran, and the client sat on
   * "Loading..." indefinitely. A gateway error page is exactly that shape.
   */
  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const res = await fetch("/api/portal/me");
        if (cancelled) return;
        if (!res.ok) {
          router.push("/portal/login");
          return;
        }
        const data = await res.json();
        if (cancelled) return;
        if (data.user?.name) setUserName(data.user.name);

        if (data.projects?.length === 1) {
          router.push(`/portal/${data.projects[0].id}`);
          return;
        }

        setProjects(data.projects || []);
        setLoading(false);
      } catch {
        if (cancelled) return;
        setLoadFailed(true);
        setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [router, reloadKey]);

  // The workspace's own brand for the top bar. Kept out of load() above: a
  // failed brand fetch must never be able to take the project list down with
  // it, so this is a separate best-effort request with its own silent catch.
  useEffect(() => {
    let cancelled = false;
    fetch("/portal/brand")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.brand) setBrand(data.brand);
      })
      .catch(() => {
        // failure-honesty: silent because the neutral brand is a complete top bar and nothing is lost
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (loadFailed) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center px-6">
        <div className="max-w-sm text-center">
          <p className="text-white text-sm">Your projects could not be loaded.</p>
          <p className="text-muted text-xs mt-2">
            The connection to the production team was interrupted. Nothing you
            have sent has been lost.
          </p>
          <button
            type="button"
            onClick={() => {
              setLoadFailed(false);
              setLoading(true);
              setReloadKey((n) => n + 1);
            }}
            className="mt-5 border border-[#1a1a1a] bg-[#111] hover:border-steel/30 transition-colors px-4 py-2 rounded text-xs uppercase tracking-widest text-white"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <div className="text-muted text-sm">Loading...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black">
      {/* Top bar */}
      <div className="flex justify-between items-center px-6 py-4 border-b border-[#1a1a1a]">
        <BrandMark
          companyName={brand.companyName}
          logoUrl={brand.logoUrl}
          accentColor={brand.accentColor}
          size={24}
        />
        <span className="text-xs text-muted">{userName}</span>
      </div>

      <div className="max-w-2xl mx-auto px-6 py-12">
        <h1 className="text-xs uppercase tracking-widest text-muted mb-8 font-[family-name:var(--font-heading)]">
          Your Projects
        </h1>

        {projects.length === 0 ? (
          /*
           * The first thing a client ever reads in this product, and it used to
           * be "No projects assigned yet." A client cannot assign themselves a
           * project, so that sentence reported a fact they could not act on and
           * left them wondering whether they had logged into the wrong place.
           *
           * No `action` here on purpose. EmptyState's own rule is that a link to
           * a screen which cannot create the missing thing is worse than no
           * link, and there is no screen in the portal where a client grants
           * themselves access. The detail names who does it instead.
           */
          <EmptyState
            title="Nothing has been shared with you yet."
            detail="A project appears here once the production team gives you access to it. There is nothing for you to do in the meantime."
          />
        ) : (
          <div className="space-y-3">
            {projects.map((p) => {
              const stageLabel = CLIENT_STAGES.find((s) => s.key === p.stage)?.label || "Discovery";
              return (
                <Link
                  key={p.id}
                  href={`/portal/${p.id}`}
                  className="block border border-[#1a1a1a] bg-[#111] hover:border-steel/30 transition-colors p-5 rounded-lg"
                >
                  <div className="text-white font-medium">{p.title}</div>
                  {p.clientName && (
                    <div className="text-xs text-muted mt-1">{p.clientName}</div>
                  )}
                  <div className="text-[10px] uppercase tracking-widest text-[#4488ff] mt-2 font-[family-name:var(--font-heading)]">
                    {stageLabel}
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
