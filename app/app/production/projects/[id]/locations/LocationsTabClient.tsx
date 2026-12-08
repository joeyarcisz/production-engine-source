"use client";

import { useRouter } from "next/navigation";
import LocationsTab from "../tabs/LocationsTab";

export default function LocationsTabClient({ projectId }: { projectId: string }) {
  const router = useRouter();
  return <LocationsTab projectId={projectId} onUpdate={() => router.refresh()} />;
}
