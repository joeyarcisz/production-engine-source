"use client";
import { useEffect, useState } from "react";
export default function PreProEmbed({
  projectId,
  studioOrigin,
}: {
  projectId: string;
  studioOrigin: string;
}) {
  const [height, setHeight] = useState(720);
  useEffect(() => {
    function message(event: MessageEvent) {
      if (event.origin !== studioOrigin) return;
      const data = event.data as { type?: string; height?: number } | null;
      if (
        data?.type === "glm-pre-pro:height" &&
        typeof data.height === "number"
      )
        setHeight(Math.max(480, Math.ceil(data.height) + 2));
    }
    window.addEventListener("message", message);
    return () => window.removeEventListener("message", message);
  }, [studioOrigin]);
  return (
    <iframe
      src={`${studioOrigin}/embed?project=${encodeURIComponent(projectId)}`}
      title="Pre-Pro Studio"
      className="block w-full rounded-md border border-card-border bg-black"
      style={{ height }}
    />
  );
}
