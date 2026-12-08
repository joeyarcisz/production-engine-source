import { Suspense } from "react";
import PortalSetupClient from "./PortalSetupClient";

export default function PortalSetupPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-black flex items-center justify-center"><div className="text-muted text-sm">Loading...</div></div>}>
      <PortalSetupClient />
    </Suspense>
  );
}
