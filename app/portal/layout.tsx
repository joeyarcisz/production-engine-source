import type { Metadata } from "next";

// Shared across every portal route, including the pre-session ones (login,
// access, setup), so it stays workspace-neutral. Pages that know their tenant
// override it with generateMetadata + brandPageMetadata.
export const metadata: Metadata = {
  title: "Client Portal",
  robots: "noindex, nofollow",
};

export default function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-black text-white">
      {children}
    </div>
  );
}
