import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Production Engine",
    short_name: "Production Engine",
    description: "End-to-end production management software.",
    start_url: "/",
    display: "browser",
    background_color: "#dcd6c8",
    theme_color: "#dcd6c8",
    icons: [
      {
        src: "/icons/production-engine-pe-1024.png",
        sizes: "1024x1024",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/production-engine-pe-1024.png",
        sizes: "1024x1024",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
