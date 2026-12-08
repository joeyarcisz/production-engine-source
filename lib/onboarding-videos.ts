import type { OnboardingStageId, OnboardingStepId } from "./onboarding-contract";

/**
 * The walkthrough video registry, one row per part of the workspace a new
 * producer needs to see once.
 *
 * `videoUrl` points at an MP4 in the public production-engine-walkthroughs
 * Blob store, recorded from the demo workspace by scripts/walkthroughs. A
 * Loom, Vimeo, YouTube or Mux link works too. A row left null shows a
 * "coming soon" state instead of a broken player.
 *
 * `stepId` and `stageId` are optional links back to the onboarding contract
 * (lib/onboarding-contract.ts) so a walkthrough can be marked done from real
 * workspace signals rather than only from local "watched" state. A row links
 * at most one of the two, matching how the contract itself separates errands
 * (steps) from pipeline stages.
 */
export interface OnboardingWalkthrough {
  id: string;
  title: string;
  /** One sentence: what the video shows. */
  summary: string;
  /** Where the feature lives, so "Open" always goes somewhere real. */
  href: string;
  /** Marks the walkthrough done once this onboarding step is complete. */
  stepId?: OnboardingStepId;
  /** Marks the walkthrough done once this pipeline stage has been reached. */
  stageId?: OnboardingStageId;
  /** A direct .mp4/.webm file, or a Loom, Vimeo, YouTube or Mux link. */
  videoUrl: string | null;
  /** Running time as m:ss, rounded to five seconds, like "0:45". */
  duration: string;
}

export const ONBOARDING_WALKTHROUGHS: OnboardingWalkthrough[] = [
  {
    id: "workspace-tour",
    title: "Workspace tour",
    summary: "The sidebar, the map of how a job moves, and jumping to any page inside a job.",
    href: "/app/system/workspace",
    stepId: "workspace",
    videoUrl: "https://i51dgfqulyvsyafl.public.blob.vercel-storage.com/walkthroughs/workspace-tour-v3.mp4",
    duration: "0:50",
  },
  {
    id: "bring-in-a-brief",
    title: "Bring in a brief",
    summary: "Paste the client's email and get a drafted scope and priced estimate back.",
    href: "/app/project-engine/new",
    stepId: "first_brief",
    videoUrl: "https://i51dgfqulyvsyafl.public.blob.vercel-storage.com/walkthroughs/bring-in-a-brief-v3.mp4",
    duration: "0:45",
  },
  {
    id: "first-estimate",
    title: "Generate the first estimate",
    summary: "Describe a job in plain words and get three priced options from your rates.",
    href: "/app/estimator",
    stepId: "first_estimate",
    videoUrl: "https://i51dgfqulyvsyafl.public.blob.vercel-storage.com/walkthroughs/first-estimate-v3.mp4",
    duration: "1:00",
  },
  {
    id: "rate-catalog",
    title: "Verify the rate catalog",
    summary: "Check what you charge, then price the lines that have no rate yet.",
    href: "/app/estimates/catalog",
    stepId: "rate_catalog",
    videoUrl: "https://i51dgfqulyvsyafl.public.blob.vercel-storage.com/walkthroughs/rate-catalog-v3.mp4",
    duration: "0:45",
  },
  {
    id: "client-contact",
    title: "File a client contact",
    summary: "Add a client with their email and phone, then find them under Contacts.",
    href: "/app/people",
    stepId: "contact",
    videoUrl: "https://i51dgfqulyvsyafl.public.blob.vercel-storage.com/walkthroughs/client-contact-v3.mp4",
    duration: "0:45",
  },
  {
    id: "add-your-team",
    title: "Add your team",
    summary: "Invite a teammate by email and choose which sections they can open.",
    href: "/app/system/users",
    stepId: "team",
    videoUrl: "https://i51dgfqulyvsyafl.public.blob.vercel-storage.com/walkthroughs/add-your-team-v3.mp4",
    duration: "0:45",
  },
  {
    id: "connect-integrations",
    title: "Connect integrations",
    summary: "See what connects, and create a token so an AI assistant can work in your workspace.",
    href: "/app/system/integrations",
    stepId: "integrations",
    videoUrl: "https://i51dgfqulyvsyafl.public.blob.vercel-storage.com/walkthroughs/connect-integrations-v3.mp4",
    duration: "0:50",
  },
  {
    id: "estimate-to-project",
    title: "Estimate to project",
    summary: "Build an estimate from your rates, accept it, and open the budget it creates.",
    href: "/app/production/projects",
    stageId: "project",
    videoUrl: "https://i51dgfqulyvsyafl.public.blob.vercel-storage.com/walkthroughs/estimate-to-project-v3.mp4",
    duration: "1:25",
  },
  {
    id: "pre-pro",
    title: "Pre-pro: crew and call sheets",
    summary: "Book crew for the shoot, add the shoot day and build the call sheet.",
    href: "/app/pre-pro",
    stageId: "pre_pro",
    videoUrl: "https://i51dgfqulyvsyafl.public.blob.vercel-storage.com/walkthroughs/pre-pro-v3.mp4",
    duration: "1:20",
  },
  {
    id: "shoot-day",
    title: "Shoot day",
    summary: "Start the day's report, then log setups and hot costs as they happen.",
    href: "/app/production/projects",
    stageId: "shoot",
    videoUrl: "https://i51dgfqulyvsyafl.public.blob.vercel-storage.com/walkthroughs/shoot-day-v3.mp4",
    duration: "1:10",
  },
  {
    id: "wrap",
    title: "Wrap",
    summary: "Run the billing check, close out payroll and compile the wrap packet.",
    href: "/app/wrap",
    stageId: "wrap",
    videoUrl: "https://i51dgfqulyvsyafl.public.blob.vercel-storage.com/walkthroughs/wrap-v3.mp4",
    duration: "1:00",
  },
  {
    id: "money",
    title: "Money: invoices and payments",
    summary: "Invoice the client from the budget, record the payment and see it under Money.",
    href: "/app/financials",
    stageId: "money",
    videoUrl: "https://i51dgfqulyvsyafl.public.blob.vercel-storage.com/walkthroughs/money-v3.mp4",
    duration: "1:00",
  },
];

/**
 * True for a direct video file (an https .mp4 or .webm), which plays in a
 * plain <video> element rather than a host's iframe player.
 */
export function isVideoFileUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && /\.(mp4|webm)$/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

/**
 * Converts a share URL from Loom, Vimeo, YouTube or Mux into the iframe embed
 * URL that actually plays inline. Pure and network-free: it only rewrites the
 * URL shape, it never fetches anything. Returns null for anything it does not
 * recognize, so a caller can fall back to "Open" instead of an empty frame.
 */
export function toEmbedUrl(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }

  const host = parsed.hostname.replace(/^www\./, "");
  const path = parsed.pathname;

  // Loom: https://www.loom.com/share/<id> -> https://www.loom.com/embed/<id>
  if (host === "loom.com") {
    const match = path.match(/^\/share\/([a-zA-Z0-9]+)/);
    if (match) return `https://www.loom.com/embed/${match[1]}`;
    return null;
  }

  // Vimeo: https://vimeo.com/<id> -> https://player.vimeo.com/video/<id>
  if (host === "vimeo.com") {
    const match = path.match(/^\/(\d+)/);
    if (match) return `https://player.vimeo.com/video/${match[1]}`;
    return null;
  }

  // YouTube watch URLs: https://www.youtube.com/watch?v=<id>
  if (host === "youtube.com") {
    if (path === "/watch") {
      const id = parsed.searchParams.get("v");
      if (id) return `https://www.youtube.com/embed/${id}`;
      return null;
    }
    const shortsMatch = path.match(/^\/shorts\/([a-zA-Z0-9_-]+)/);
    if (shortsMatch) return `https://www.youtube.com/embed/${shortsMatch[1]}`;
    return null;
  }

  // YouTube short links: https://youtu.be/<id>
  if (host === "youtu.be") {
    const match = path.match(/^\/([a-zA-Z0-9_-]+)/);
    if (match) return `https://www.youtube.com/embed/${match[1]}`;
    return null;
  }

  // Mux stream: https://stream.mux.com/<playbackId>(.m3u8) -> the player embed.
  if (host === "stream.mux.com") {
    const match = path.match(/^\/([a-zA-Z0-9]+)/);
    if (match) return `https://player.mux.com/${match[1]}`;
    return null;
  }

  return null;
}
