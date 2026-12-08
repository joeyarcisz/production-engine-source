"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import {
  ONBOARDING_WALKTHROUGHS,
  isVideoFileUrl,
  toEmbedUrl,
  type OnboardingWalkthrough,
} from "@/lib/onboarding-videos";

const WATCHED_KEY = "pe.onboarding.watched";
const WELCOME_KEY = "pe.onboarding.welcomeDismissed";

// One change signal for both keys, so the bubble and Getting Started stay in
// step within a tab; the storage event covers other tabs.
const CHANGE_EVENT = "pe-onboarding-change";

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function readRaw(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

// Storage can throw in a private window or with blocked site data. The bubble
// still works without it; it just forgets between visits.
function parseWatched(raw: string | null): string[] {
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((v) => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function writeWatched(ids: string[]) {
  try {
    window.localStorage.setItem(WATCHED_KEY, JSON.stringify(ids));
  } catch {}
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function writeWelcomeDismissed() {
  try {
    window.localStorage.setItem(WELCOME_KEY, "1");
  } catch {}
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/**
 * The walkthrough player. Shared by the corner bubble and Getting Started so a
 * clip plays the same way wherever it is opened. With no clip recorded yet it
 * says so plainly and still offers the way into the feature.
 */
export function WalkthroughPlayer({
  walkthrough,
  onClose,
}: {
  walkthrough: OnboardingWalkthrough;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const file =
    walkthrough.videoUrl && isVideoFileUrl(walkthrough.videoUrl)
      ? walkthrough.videoUrl
      : null;
  const embed =
    walkthrough.videoUrl && !file ? toEmbedUrl(walkthrough.videoUrl) : null;

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${walkthrough.title} walkthrough`}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        // As wide as the screen allows (up to 72rem) while the 16:9 video
        // still fits the viewport height, so the app text in it stays legible.
        className="w-full max-w-[min(72rem,calc((100dvh_-_9rem)*16/9))] border border-black/25 bg-[#f4efe3] text-[#2a2722] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-black/15 px-4 py-3">
          <p className="font-[family-name:var(--font-heading)] text-sm font-semibold uppercase tracking-widest">
            {walkthrough.title}
          </p>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close the video"
            className="px-2 text-lg leading-none opacity-70 hover:opacity-100"
          >
            ×
          </button>
        </div>
        {file ? (
          <video
            src={file}
            controls
            autoPlay
            playsInline
            preload="auto"
            aria-label={`${walkthrough.title} walkthrough video`}
            className="block aspect-video w-full bg-black"
          />
        ) : embed ? (
          <div className="relative aspect-video w-full bg-black">
            <iframe
              src={embed}
              title={walkthrough.title}
              allow="autoplay; fullscreen; picture-in-picture"
              allowFullScreen
              className="absolute inset-0 h-full w-full"
            />
          </div>
        ) : (
          <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 bg-[#1f1d1a] px-6 text-center text-[#eae3d2]">
            <p className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest opacity-70">
              Video coming soon
            </p>
            <p className="max-w-md text-sm">{walkthrough.summary}</p>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
          <p className="opacity-70">{walkthrough.duration}</p>
          <Link
            href={walkthrough.href}
            onClick={onClose}
            className="font-bold underline underline-offset-2"
          >
            Open {walkthrough.title.toLowerCase()}
          </Link>
        </div>
      </div>
    </div>
  );
}

/**
 * The walkthrough list, used inside the bubble panel and on Getting Started.
 */
export function WalkthroughList({
  walkthroughs,
  watched,
  onPlay,
}: {
  walkthroughs: OnboardingWalkthrough[];
  watched: string[];
  onPlay: (w: OnboardingWalkthrough) => void;
}) {
  return (
    <ul className="divide-y divide-black/10">
      {walkthroughs.map((w) => {
        const done = watched.includes(w.id);
        return (
          <li key={w.id} className="flex items-center gap-3 py-2.5">
            <span
              aria-hidden
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] ${
                done ? "border-[#2a2722] bg-[#2a2722] text-[#eae3d2]" : "border-black/30"
              }`}
            >
              {done ? "✓" : ""}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold">{w.title}</p>
              <p className="truncate text-[11px] opacity-70">{w.summary}</p>
            </div>
            <button
              type="button"
              onClick={() => onPlay(w)}
              aria-label={`Play ${w.title}${done ? ", watched" : ""}`}
              className="shrink-0 border border-black/25 px-2 py-1 text-[11px] font-bold uppercase tracking-wide hover:bg-black/5"
            >
              ▶ {w.duration}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Watched state shared by every surface that shows the walkthroughs. */
export function useWatchedWalkthroughs() {
  // The raw string is the snapshot, so it compares stable between renders;
  // the server snapshot is null, so hydration starts from "nothing watched".
  const raw = useSyncExternalStore(
    subscribe,
    () => readRaw(WATCHED_KEY),
    () => null,
  );
  const watched = parseWatched(raw);
  const markWatched = useCallback((id: string) => {
    const current = parseWatched(readRaw(WATCHED_KEY));
    if (!current.includes(id)) writeWatched([...current, id]);
  }, []);
  return { watched, markWatched };
}

/**
 * The corner launcher on every signed-in /app page. First visit shows a short
 * welcome card; the launcher opens the walkthrough panel with progress.
 *
 * `allowedIds` is decided on the server with the same path gate the pages
 * use, so a member is never offered a walkthrough for a screen that 404s.
 */
export function OnboardingBubble({ allowedIds }: { allowedIds: string[] }) {
  const walkthroughs = ONBOARDING_WALKTHROUGHS.filter((w) =>
    allowedIds.includes(w.id),
  );
  const { watched, markWatched } = useWatchedWalkthroughs();
  const [open, setOpen] = useState(false);
  // Server snapshot says "dismissed" so the card never flashes before storage
  // has been read.
  const welcome = useSyncExternalStore(
    subscribe,
    () => readRaw(WELCOME_KEY) !== "1",
    () => false,
  );
  const [playing, setPlaying] = useState<OnboardingWalkthrough | null>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);

  const dismissWelcome = () => {
    if (welcome) writeWelcomeDismissed();
  };

  const play = (w: OnboardingWalkthrough) => {
    dismissWelcome();
    markWatched(w.id);
    setPlaying(w);
  };

  const closePlayer = useCallback(() => {
    setPlaying(null);
    launcherRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open || playing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        launcherRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, playing]);

  if (walkthroughs.length === 0) return null;

  const doneCount = walkthroughs.filter((w) => watched.includes(w.id)).length;
  const tour = walkthroughs[0];

  return (
    <>
      {/* Hidden on phones, where it would sit on the sticky action bars; the same
          videos are on Getting Started. The wrapper passes clicks through so
          only the card and button themselves catch the pointer. On project
          pages globals.css moves the dock clear of the binder tabs. */}
      <div data-walkthrough-dock className="pointer-events-none fixed bottom-4 right-4 z-[60] hidden max-w-[calc(100vw-2rem)] flex-col items-end gap-3 text-[#2a2722] sm:flex [&>*]:pointer-events-auto">
        {open ? (
          <div className="w-[22rem] max-w-full border border-black/25 bg-[#f4efe3] shadow-2xl">
            <div className="flex items-center justify-between border-b border-black/15 px-4 py-3">
              <div>
                <p className="font-[family-name:var(--font-heading)] text-xs font-semibold uppercase tracking-widest">
                  Walkthroughs
                </p>
                <p className="text-[11px] opacity-70">
                  {doneCount} of {walkthroughs.length} watched
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close walkthroughs"
                className="px-2 text-lg leading-none opacity-70 hover:opacity-100"
              >
                ×
              </button>
            </div>
            <div className="max-h-[55vh] overflow-y-auto px-4">
              <WalkthroughList
                walkthroughs={walkthroughs}
                watched={watched}
                onPlay={play}
              />
            </div>
            <div className="border-t border-black/15 px-4 py-2.5 text-xs">
              <Link
                href="/app/getting-started"
                onClick={() => setOpen(false)}
                className="font-bold underline underline-offset-2"
              >
                Getting Started checklist
              </Link>
            </div>
          </div>
        ) : welcome ? (
          <div className="relative w-[20rem] max-w-full border border-black/25 bg-[#f4efe3] p-4 pr-8 text-[13px] leading-relaxed shadow-2xl">
            <button
              type="button"
              onClick={dismissWelcome}
              aria-label="Dismiss the welcome message"
              className="absolute right-2 top-2 px-1 text-base leading-none opacity-60 hover:opacity-100"
            >
              ×
            </button>
            <p>
              Welcome to Production Engine. Each part of the workspace has a
              short walkthrough video, from the first brief to the final
              invoice.
            </p>
            <button
              type="button"
              onClick={() => play(tour)}
              className="mt-3 block font-bold underline underline-offset-2"
            >
              Watch the {tour.title.toLowerCase()}
            </button>
          </div>
        ) : null}
        <button
          ref={launcherRef}
          type="button"
          onClick={() => {
            setOpen((v) => !v);
            dismissWelcome();
          }}
          aria-expanded={open}
          aria-label={`Walkthrough videos, ${doneCount} of ${walkthroughs.length} watched`}
          className="flex items-center gap-2 rounded-full border border-black/25 bg-[#1f1d1a] py-2 pl-3 pr-2 text-[#eae3d2] shadow-xl hover:bg-black"
        >
          <span aria-hidden className="text-sm">▶</span>
          <span className="text-xs font-bold uppercase tracking-wide">Walkthroughs</span>
          <span className="rounded-full bg-[#eae3d2] px-2 py-0.5 text-[11px] font-bold text-[#1f1d1a]">
            {doneCount}/{walkthroughs.length}
          </span>
        </button>
      </div>
      {playing ? (
        <WalkthroughPlayer walkthrough={playing} onClose={closePlayer} />
      ) : null}
    </>
  );
}
